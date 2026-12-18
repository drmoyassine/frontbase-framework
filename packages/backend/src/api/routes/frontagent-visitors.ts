import { browserModels, miniLMAssets, visitorMediaPath } from '@frontbase/agent/browser-models';
import type { ApiFetch } from '../external-http.js';
import type { Hono } from 'hono';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import { rateLimitGuard, type DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { KeyValueStore } from '../store.js';
import { createD1RateLimitCache } from '../rate-limit-store.js';
import type { WorkspaceAI } from './workspace-models.js';
import { publicVisitorProfile } from '../agent-revisions.js';
import type { RemoteAgentPersonas } from '../remote-agent-personas.js';

const input = z.object({
    messages: z.array(z.object({ role: z.enum(['assistant', 'user']), content: z.string().min(1).max(3000) }))
        .min(1).max(30),
    timezone: z.string().max(100).optional(),
}).strict();
const profileId = z.string().uuid();

export function registerFrontAgentVisitors(
    app: Hono<{ Variables: ConsoleAuthVars }>, binding: WorkspaceAI | undefined, storeFor: (tenant: string) => KeyValueStore, runner: DbRunner, publicOrigin?: string, personas?: RemoteAgentPersonas,
    siteFor?: (request:Request)=>Promise<string|undefined>,
    visitorMedia?: ApiFetch,
) {
    async function visitorProfile(tenant: string, id: string) {
        const store = storeFor(tenant);
        const profile = await publicVisitorProfile(store, id, tenant);
        if (!profile || !personas || (profile.runtime === 'docker' && (tenant !== '_root' || !binding?.hosted))) return profile;
        const instructions = await personas.visitor(tenant, id, store);
        return instructions === null ? profile : { ...profile, instructions };
    }
    app.get('/api/frontagent/visitor/:id', async c => {
        c.header('Cache-Control', 'no-store');
        const id = profileId.safeParse(c.req.param('id'));
        if (!id.success) return c.json({ detail: 'Visitor agent unavailable' }, 404);
        const requested=c.req.query('tenant');
        const tenant=siteFor ? await siteFor(c.req.raw) : requested ?? '_root';
        // Published Cloud profiles belong to the host's default site. A query
        // parameter cannot select another site or a secondary draft.
        if (!tenant || (siteFor && ((requested!==undefined && requested!==tenant) ||
            (c.req.header('X-Project-Id') ?? 'default')!=='default'))) {
            return c.json({detail:'Visitor agent unavailable'},404);
        }
        if (!/^[a-zA-Z0-9_-]{1,100}$/.test(tenant)) return c.json({ detail: 'Visitor agent unavailable' }, 404);
        const profile = await visitorProfile(tenant, id.data);
        if (!profile || (profile.runtime === 'docker' && (tenant !== '_root' || !binding?.hosted))) return c.json({ detail: 'Visitor agent unavailable' }, 404);
        return c.json(visitorMedia && !siteFor && tenant === '_root' && profile.runtime === 'browser'
            ? { ...profile, localMedia: true } : profile);
    });

    // Single-site only. Recheck the published grant for each read, including
    // range resumes. Never take a URL, bucket, path or tenant from the caller.
    if (visitorMedia && !siteFor) app.get('/api/frontagent/visitor/:id/media/:file', async c => {
        const id = profileId.safeParse(c.req.param('id'));
        const site = c.req.header('Sec-Fetch-Site');
        const missing = () => c.body(null, 404, {'Cache-Control':'no-store'});
        if (!id.success || (site && site !== 'same-origin' && site !== 'none') ||
            new URL(c.req.url).search || c.req.header('X-Project-Id') !== undefined) return missing();
        const profile = await publicVisitorProfile(storeFor('_root'), id.data, '_root');
        if (profile?.runtime !== 'browser') return missing();
        const model = browserModels.find(m=>m.id === (profile.browserModel ?? 'qwen'));
        if (!model) return missing();
        const granted = [model, ...(profile.clock ? Object.values(miniLMAssets) : [])];
        const asset = granted.find(item=>visitorMediaPath(id.data, item) === c.req.path);
        if (!asset) return missing();
        const range = c.req.header('Range');
        const result = await visitorMedia(asset.upstreamUrl, {
            method:c.req.raw.method, signal:c.req.raw.signal, redirect:'error',
            headers:range === undefined ? {} : {Range:range},
        });
        const headers = new Headers({
            'Cache-Control':'no-store', 'Content-Type':'application/octet-stream',
            'Cross-Origin-Resource-Policy':'same-origin', 'X-Content-Type-Options':'nosniff',
        });
        for (const key of ['Accept-Ranges','Content-Length','Content-Range','ETag']) {
            const value = result.headers.get(key);
            if (value) headers.set(key,value);
        }
        return new Response(result.body,{status:result.status,headers});
    });
    const model = binding?.model;
    if (!binding?.hosted || !model) return;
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

        const profile = await visitorProfile('_root', id.data);
        if (profile?.runtime !== 'docker') return c.json({ detail: 'Visitor agent unavailable' }, 404);
        if (busy) return c.json({ detail: 'Visitor agent is busy' }, 429);
        busy = true;
        const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(90_000)]);
        try {
            const denial = await rateLimitGuard({ limit: 20, windowSeconds: 60, cache }, {
                tenant: 'frontagent-visitor', user: { id: 'shared', email: '', name: '', firstName: '', lastName: '', role: 'visitor' },
            });
            if (denial) { busy = false; return c.json(denial.body, denial.status); }
            const messages = parsed.data.messages;
            if (profile.clock) {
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
                { role: 'system', content: profile.instructions || 'Help the visitor. Answer briefly.' }, ...messages,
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
