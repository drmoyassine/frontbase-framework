import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { timingSafeEqual } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { Phase2Store } from '../../db/phase2-store.js';
import { guardedExternalFetch, type CompatFetch } from '../external-http.js';

const encoder = new TextEncoder();
const upstreamPattern = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/v1$/;
export const runtimeId = (id: string, cfg: Record<string, unknown>) => id + '-runtime' + (cfg.generation ? '-' + cfg.generation : '');

export async function notebookCredential(store: Phase2Store, id: string, now: string, rotate = false) {
    const access = id + '-access';
    if (rotate || !await store.getEdgeResource(access)) {
        const key = 'fb_llm_' + crypto.randomUUID() + crypto.randomUUID();
        await store.upsertEdgeResource({ id: access, kind: 'kaggle-access', provider: id, name: 'Inference credential',
            config: JSON.stringify({ key }) }, now, !rotate);
    }
    return String((await store.getEdgeResourceConfig(access))?.key);
}

type Part = { status?: number; sse?: boolean; data?: string; done?: boolean; error?: boolean };
async function relay(request: CompatFetch, endpoint: string, key: string, body: string, signal: AbortSignal) {
    async function post(path: string, payload: string, abort?: AbortSignal) {
        return guardedExternalFetch(request, new Request(endpoint + '/jobs' + path, {
            method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: payload, signal: abort,
        }));
    }
    const created = await post('', body, signal);
    if (!created.ok) return Response.json({ error: { message: 'Notebook unavailable or busy' } }, { status: created.status === 429 ? 429 : 503 });
    const { id } = await created.json() as { id: string };
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid job');
    const path = '/' + id;
    const abort = new AbortController();
    let done = false;
    async function cancel() {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', onAbort);
        abort.abort();
        await post(path + '/cancel', '{}').catch(() => undefined);
    }
    const onAbort = () => { void cancel(); };
    signal.addEventListener('abort', onAbort, { once: true });
    async function poll() {
        if (signal.aborted || done) throw Error('Client disconnected');
        const res = await post(path + '/poll', '{}', abort.signal);
        if (!res.ok) throw Error('Inference interrupted');
        const { parts } = await res.json() as { parts: Part[] };
        if (!Array.isArray(parts) || parts.length > 16 || parts.some(p => p.error)) throw Error('Inference interrupted');
        return parts;
    }
    try {
        let parts: Part[] = [];
        while (!parts.length) parts = await poll();
        const meta = parts.shift()!;
        if (!Number.isInteger(meta.status) || meta.status! < 200 || meta.status! > 599) throw Error('Invalid notebook response');
        const stream = new ReadableStream<Uint8Array>({
            async pull(controller) {
                try {
                    while (!parts.length) parts = await poll();
                    for (const part of parts) {
                        if (part.done) {
                            done = true;
                            signal.removeEventListener('abort', onAbort);
                            controller.close();
                            break;
                        }
                        if (typeof part.data !== 'string' || part.data.length > 12000) throw Error('Invalid notebook chunk');
                        controller.enqueue(Uint8Array.from(atob(part.data), s => s.charCodeAt(0)));
                    }
                    parts = [];
                } catch {
                    controller.error(Error('Inference interrupted'));
                    await cancel();
                }
            },
            cancel,
        });
        return new Response(stream, { status: meta.status, headers: {
            'Content-Type': meta.sse ? 'text/event-stream' : 'application/json',
            'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no',
        } });
    } catch (error) { await cancel(); throw error; }
}

export function registerKaggleInference(app: Hono<{ Variables: ConsoleAuthVars }>, stores: (tenant: string) => Phase2Store, request: CompatFetch, now: () => string) {
    const api = new Hono();
    api.onError((_error, c) => c.json({ error: { message: 'Notebook connection unavailable' } }, 502));
    api.use('*', bodyLimit({ maxSize: 1048576 }));
    api.on(['POST', 'GET'], '/:tenant/:id/v1/:operation{chat/completions|models}', async c => {
        const { tenant, id, operation } = c.req.param();
        if ((operation === 'models') !== (c.req.method === 'GET')) return c.notFound();
        const bearer = c.req.header('authorization') ?? '';
        if (!/^Bearer fb_llm_[a-f0-9-]{72}$/.test(bearer) || !/^[a-f0-9-]{36}$/.test(id)) return c.json({ error: { message: 'Invalid inference key' } }, 401);
        const store = stores(tenant);
        const access = await store.getEdgeResourceConfig(id + '-access');
        if (!access?.key || !timingSafeEqual(encoder.encode(bearer), encoder.encode('Bearer ' + access.key))) return c.json({ error: { message: 'Invalid inference key' } }, 401);
        const row = await store.getEdgeResource(id);
        const cfg = await store.decodeEdgeResourceConfig(row?.config);
        const rt = await store.getEdgeResource(runtimeId(id, cfg));
        const account = await store.getEdgeResource(String(row?.provider));
        if (row?.kind !== 'kaggle-deployment' || row.status === 'stopping' || account?.kind !== 'provider' || account.provider !== 'kaggle' ||
            rt?.status !== 'ready' || Date.parse(now()) >= Number(cfg.expires) || Date.parse(now()) - Date.parse(String(rt.updated_at)) >= 90000)
            return c.json({ error: { message: 'Notebook offline' } }, 503);
        if (operation === 'models') return c.json({ object: 'list', data: [{ id: 'model', object: 'model', owned_by: 'notebook' }] });
        const body = await c.req.json().catch(() => null);
        if (!body || !Array.isArray(body.messages) || body.model !== 'model') return c.json({ error: { message: 'Expected model "model" and chat messages' } }, 400);
        const runtime = await store.decodeEdgeResourceConfig(rt.config);
        const endpoint = String(runtime.endpoint);
        if (!upstreamPattern.test(endpoint)) return c.json({ error: { message: 'Invalid notebook endpoint' } }, 502);
        if (runtime.transport === 'jobs-v1') return relay(request, endpoint, String(runtime.key), JSON.stringify(body), c.req.raw.signal);
        if (body.stream) return c.json({ error: { message: 'Restart this legacy notebook to enable streaming' } }, 409);
        const result = await guardedExternalFetch(request, endpoint + '/chat/completions', { method: 'POST', headers: {
            Authorization: 'Bearer ' + runtime.key, 'Content-Type': 'application/json',
        }, body: JSON.stringify(body), signal: c.req.raw.signal });
        return new Response(result.body, { status: result.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    });
    app.route('/api/kaggle-inference', api);
}
