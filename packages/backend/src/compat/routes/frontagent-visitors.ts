import type { Hono } from 'hono';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import { rateLimitGuard, type DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { KeyValueStore } from '../store.js';
import { createD1RateLimitCache } from '../rate-limit-store.js';
import type { WorkspaceAI } from './workspace-models.js';

const input = z.object({
    messages: z.array(z.object({ role: z.enum(['assistant', 'user']), content: z.string().min(1).max(3000) }))
        .min(1).max(30),
    timezone: z.string().max(100).optional(),
}).strict();
const profileId = z.string().uuid();

export function registerFrontAgentVisitors(
    app: Hono<{ Variables: ConsoleAuthVars }>, binding: WorkspaceAI, store: KeyValueStore, runner: DbRunner, publicOrigin?: string,
) {
    const model = binding.model;
    if (!binding.hosted || !model) return;
    const cache = createD1RateLimitCache(runner, 60);
    let busy = false;
    app.post('/api/frontagent/visitor/:id', bodyLimit({ maxSize: 24000 }), async c => {
        c.header('Cache-Control', 'no-store');
        const id = profileId.safeParse(c.req.param('id'));
        const fetchSite = c.req.header('Sec-Fetch-Site');
        if (!id.success || fetchSite === 'cross-site') return c.json({ detail: 'Visitor agent unavailable' }, 404);
        const origin = c.req.header('Origin');
        const url = new URL(c.req.url);
        // The Node adapter sees HTTP behind a TLS-terminating reverse proxy.
        // A browser's same-origin signal and the request Host must both agree.
        if (origin && origin !== (publicOrigin ?? url.origin)
            && (publicOrigin || fetchSite !== 'same-origin' || origin !== 'https://' + url.host || url.protocol !== 'http:')) {
            return c.json({ detail: 'Visitor agent unavailable' }, 403);
        }
        if (!c.req.header('Content-Type')?.startsWith('application/json')) return c.json({ detail: 'Expected JSON' }, 415);
        const body = await c.req.json().catch(() => null);
        const parsed = input.safeParse(body);
        if (!parsed.success || parsed.data.messages.at(-1)?.role !== 'user') return c.json({ detail: 'Invalid conversation' }, 400);

        const profiles = await store.getJson<{ id: string; visitor_runtime?: string; visitor_instructions?: string; visitor_clock?: boolean }[]>('agent_profiles', []);
        const profile = profiles.find(item => item.id === id.data && item.visitor_runtime === 'docker');
        if (!profile) return c.json({ detail: 'Visitor agent unavailable' }, 404);
        if (busy) return c.json({ detail: 'Visitor agent is busy' }, 429);
        busy = true;
        const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(90_000)]);
        try {
            const denial = await rateLimitGuard({ limit: 20, windowSeconds: 60, cache }, {
                tenant: 'frontagent-visitor', user: { id: 'shared', email: '', name: '', firstName: '', lastName: '', role: 'visitor' },
            });
            if (denial) { busy = false; return c.json(denial.body, denial.status); }
            const messages = parsed.data.messages;
            if (profile.visitor_clock) {
                let time = new Date().toISOString();
                if (parsed.data.timezone) {
                    try {
                        time = new Intl.DateTimeFormat('en', { dateStyle: 'full', timeStyle: 'long', timeZone: parsed.data.timezone })
                            .format(new Date());
                    } catch { /* Use UTC for an unknown visitor timezone. */ }
                }
                messages.at(-1)!.content = '[Current time: ' + time + ']\n' + messages.at(-1)!.content;
            }
            const stream = await binding.run(model, { stream: true, max_tokens: 384, messages: [
                { role: 'system', content: profile.visitor_instructions || 'Help the visitor. Answer briefly.' }, ...messages,
            ] }, signal);
            const reader = stream.getReader();
            const reply = new ReadableStream<Uint8Array>({
                async pull(controller) {
                    try {
                        const { done, value } = await reader.read();
                        if (done) { busy = false; controller.close(); }
                        else controller.enqueue(value);
                    } catch (error) { busy = false; controller.error(error); }
                },
                async cancel(reason) {
                    try { await reader.cancel(reason); } finally { busy = false; }
                },
            });
            return c.body(reply, 200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
        } catch {
            busy = false;
            return c.json({ detail: 'Visitor agent is unavailable' }, 503);
        }
    });
}
