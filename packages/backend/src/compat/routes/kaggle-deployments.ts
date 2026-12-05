import type { ProviderOAuthClient, OAuthAuthorization } from '../../provider-oauth.js';
import { expiringAuthorization, refreshOAuthAuthorization } from '../../provider-oauth-refresh.js';
import { providerAuthorizationConfig } from '../../provider-oauth-store.js';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { timingSafeEqual } from '@frontbase/edge-infra';
import { z } from 'zod';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { Phase2Store } from '../../db/phase2-store.js';
import { checkedExternalUrl, guardedExternalFetch, type CompatFetch } from '../external-http.js';
import { kaggleNotebook } from './kaggle-notebook.js';
import { notebookCredential, runtimeId } from './kaggle-inference.js';
import type { Context } from 'hono';

type App = Hono<{ Variables: ConsoleAuthVars }>;
type Stores = (tenant: string) => Phase2Store;
const kind = 'kaggle-deployment';
const gguf = /^[a-z0-9_-]+\/[a-z0-9_.-]+\/gguf\/[a-z0-9_.-]+\/[1-9]\d*$/i;
const fileName = z.string().min(1).max(400).regex(/^[\w. /+-]+\.gguf$/i)
    .refine(s => !s.split('/').some(p => !p || p === '.' || p === '..') && !/(?:mmproj|\d{5}-of-\d{5})/i.test(s));
const deploy = z.object({ id: z.string().uuid(), ref: z.string().max(360).regex(gguf), file: fileName, minutes: z.number().int().min(15).max(180) });
const heartbeat = z.discriminatedUnion('phase', [
    z.object({ phase: z.literal('starting') }),
    z.object({ phase: z.literal('stopped') }),
    z.object({ phase: z.literal('failed') }),
    z.object({ phase: z.literal('ready'), transport: z.literal('jobs-v1').optional(), key: z.string().regex(/^[\w-]{40,80}$/), endpoint: z.string().regex(/^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/v1$/) }),
]);
// Only protocol-defined diagnostics are accepted. Raw model output, URLs and prompts never enter the log store.
const notebookEvents = z.array(z.object({at:z.number().int().positive().max(8640000000000000),event:z.enum([
    'Starting notebook','Installing runtime','CUDA device detected','Loading model','Model loaded','Inference completed',
    'Inference error','Waiting for tunnel','Endpoint ready','Notebook failed','Notebook stopped'
])})).max(80);
const encoder = new TextEncoder();

export function registerKaggleHeartbeat(app: App, stores: Stores, now: () => string) {
    app.post('/api/kaggle-session/:tenant/:id', async c => {
        const { tenant, id } = c.req.param();
        const presented = c.req.header('authorization') ?? '';
        if (!/^Bearer [a-f0-9-]{72}$/.test(presented) || !z.string().uuid().safeParse(id).success) return c.json({ detail: 'Forbidden' }, 403);
        const store = stores(tenant);
        const row = await store.getEdgeResource(id);
        const cfg = row?.kind === kind ? await store.decodeEdgeResourceConfig(row.config) : null;
        if (!cfg || !timingSafeEqual(encoder.encode(presented), encoder.encode('Bearer ' + cfg.capability))) return c.json({ detail: 'Forbidden' }, 403);
        const input = await c.req.json().catch(() => null);
        const data = heartbeat.safeParse(input);
        const events = notebookEvents.optional().safeParse(input?.events);
        if (!events.success) return c.json({detail:'Invalid log batch'},400);
        if (!data.success) return c.json({ detail: 'Invalid session update' }, 400);
        const terminal = data.data.phase === 'stopped' || data.data.phase === 'failed';
        if (Date.parse(now()) > Number(cfg.expires) || (!terminal && row?.status === 'stopping')) return c.json({ stop: true });
        if (!terminal) {
            const account = await store.getEdgeResource(String(row?.provider));
            if (account?.kind !== 'provider' || account.provider !== 'kaggle') return c.json({ stop: true });
        }
        const rtId = runtimeId(id, cfg);
        const previous = await store.getEdgeResource(rtId);
        if (previous?.status === 'stopped' || previous?.status === 'failed') return c.json({ stop: true });
        // Separate row: an in-flight heartbeat can never undo a concurrent stop request.
        await store.upsertEdgeResource({ id: rtId, kind: 'kaggle-runtime', provider: id, name: 'Runtime', status: data.data.phase, config: JSON.stringify({...data.data, events:events.data}) }, now());
        return c.json({ stop: false });
    });
}

export function registerKaggleDeployments(app: App, stores: Stores, request: CompatFetch, now: () => string, client?: ProviderOAuthClient) {
    const api = new Hono<{ Variables: ConsoleAuthVars }>();
    api.onError((error, c) => error instanceof HTTPException
        ? c.json({ detail: error.message }, error.status)
        : c.json({ detail: 'Kaggle deployment service unavailable' }, 500));
    async function tokenFor(store: Phase2Store, account: string) {
        const row = await store.getEdgeResource(account);
        if (row?.kind !== 'provider' || row.provider !== 'kaggle') throw new HTTPException(404, { message: 'Kaggle account not found' });
        const cfg = await store.decodeEdgeResourceConfig(row.config);
        if (typeof cfg?.api_token !== 'string') throw new HTTPException(409, { message: 'Reconnect the Kaggle account' });
        const meta = cfg.oauth as ReturnType<typeof providerAuthorizationConfig>['oauth'] | undefined;
        if (!meta) return cfg.api_token;
        const grant: OAuthAuthorization = {provider:'kaggle',accessToken:cfg.api_token,accounts:meta.accounts,scopes:meta.scopes,
            refreshToken:meta.refresh_token ?? undefined,expiresAt:meta.expires_at ?? undefined};
        const clock = () => Date.parse(now());
        if (!expiringAuthorization(grant, clock())) return grant.accessToken;
        if (client && meta.provider === 'kaggle') {
            const renewed = await refreshOAuthAuthorization(client, grant, {fetch:request, now:clock}).catch(() => null);
            if (renewed && await store.transitionEdgeResource(account,String(row.config),String(row.status),now(),
                {...cfg,...providerAuthorizationConfig(renewed)})) return renewed.accessToken;
            const latest = await store.getEdgeResource(account);
            if (latest?.kind === 'provider' && latest.provider === 'kaggle' && latest.config !== row.config) {
                const current = await store.decodeEdgeResourceConfig(latest.config);
                const oauth = current?.oauth as typeof meta | undefined;
                if (typeof current?.api_token === 'string' && (!oauth || Number(oauth.expires_at) > clock())) return current.api_token;
            }
        }
        throw new HTTPException(409, {message:'Reconnect the Kaggle account'});
    }
    async function rpc(token: string, method: string, body: object) {
        const res = await guardedExternalFetch(request, 'https://api.kaggle.com/v1/' + method, {
            method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        if (!res.ok) throw new HTTPException(502, { message: 'Kaggle rejected the request (HTTP ' + res.status + ')' });
        return res.json() as Promise<Record<string, any>>;
    }
    async function username(token: string) {
        const res = await guardedExternalFetch(request, 'https://www.kaggle.com/api/v1/oauth2/introspect', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
        });
        const user = res.ok ? await res.json() as { username?: string; active?: boolean } : null;
        if (!user?.active || !user.username || !/^[\w-]+$/.test(user.username)) throw new HTTPException(409, { message: 'Reconnect the Kaggle account' });
        return user.username;
    }
    const models = 'models.ModelApiService/';
    const kernels = 'kernels.KernelsApiService/';
    api.get('/:account/models', async c => {
        const token = await tokenFor(stores(c.get('tenant')), c.req.param('account'));
        const data = await rpc(token, models + 'ListModels', { owner: c.req.query('mine') === '1' ? await username(token) : undefined,
            search: c.req.query('q')?.slice(0, 180), pageSize: 50, pageToken: c.req.query('page') });
        const refs: string[] = [];
        for (const m of data.models ?? []) for (const i of m.instances ?? []) {
            const ref = [m.ref, 'gguf', i.slug, i.versionNumber].join('/');
            if ([21, 'MODEL_FRAMEWORK_GGUF', 'gguf', 'GGUF'].includes(i.framework) && gguf.test(ref)) refs.push(ref);
        }
        return c.json({ items: refs, next: data.nextPageToken || null });
    });
    async function files(token: string, ref: string, page?: string) {
        const [ownerSlug, modelSlug, , instanceSlug, version] = ref.split('/');
        const data = await rpc(token, models + 'ListModelInstanceVersionFiles', { ownerSlug, modelSlug, instanceSlug, versionNumber: Number(version),
            framework: 'MODEL_FRAMEWORK_GGUF', pageSize: 100, pageToken: page });
        return { items: (data.files ?? []).map((f: {name: string}) => f.name).filter((s: string) => fileName.safeParse(s).success) as string[], next: data.nextPageToken || null };
    }
    api.get('/:account/files', async c => {
        const ref = c.req.query('ref') ?? '';
        if (!gguf.test(ref)) return c.json({ detail: 'Invalid model version' }, 400);
        return c.json(await files(await tokenFor(stores(c.get('tenant')), c.req.param('account')), ref, c.req.query('page')));
    });
    api.post('/:account/deployments', async c => {
        const input = deploy.safeParse(await c.req.json().catch(() => null));
        if (!input.success) return c.json({ detail: 'Choose a versioned GGUF file and a 15–180 minute session' }, 400);
        const { id, ref, file, minutes } = input.data;
        const tenant = c.get('tenant'), account = c.req.param('account'), store = stores(tenant);
        const token = await tokenFor(store, account), owner = await username(token);
        const origin = new URL(c.req.url);
        origin.protocol = 'https:';
        try { checkedExternalUrl(origin.origin); } catch { return c.json({ detail: 'Kaggle requires a publicly reachable HTTPS Frontbase address' }, 400); }
        const capability = crypto.randomUUID() + crypto.randomUUID();
        const title = 'frontbase-' + crypto.randomUUID(), slug = owner + '/' + title;
        const expires = Date.parse(now()) + (minutes + 60) * 60000;
        await store.upsertEdgeResource({ id, kind, provider: account, name: ref, status: 'submitted', config: JSON.stringify({ slug, file, minutes, expires, capability }) }, now(), true);
        const existing = await owned(store, account, id);
        const config = await store.getEdgeResourceConfig(id);
        if (config?.capability !== capability) {
            if (existing.name !== ref || config?.file !== file || config.minutes !== minutes) return c.json({ detail: 'Submission ID already in use' }, 409);
            return c.json({ id }, 200);
        }
        return submit(c, store, token, origin.origin, tenant, id, capability, file, minutes, ref, slug, title, runtimeId(id, config));
    });
    async function submit(c: Context, store: Phase2Store, token: string, origin: string, tenant: string, id: string,
        capability: string, file: string, minutes: number, ref: string, slug: string, title: string, rtId: string) {
        const text = kaggleNotebook(origin + '/api/kaggle-session/' + encodeURIComponent(tenant) + '/' + id, capability, file, minutes);
        try {
            const result = await rpc(token, kernels + 'SaveKernel', { slug, newTitle: title, text, language: 'python', kernelType: 'script',
                isPrivate: true, enableGpu: true, enableInternet: true, machineShape: 'NvidiaTeslaT4', sessionTimeoutSeconds: minutes * 60, modelDataSources: [ref] });
            if (result.error || result.invalidModelSources?.length) {
                await store.upsertEdgeResource({ id: rtId, kind: 'kaggle-runtime', provider: id, name: 'Runtime', status: 'failed' }, now());
                return c.json({ id, detail: 'Kaggle rejected the notebook or its model attachment' }, 422);
            }
        } catch {
            return c.json({ id, detail: 'Submission unconfirmed. Refresh this session before submitting another.' }, 502);
        }
        return c.json({ id }, 201);
    }
    api.get('/:account/deployments', async c => {
        const account = c.req.param('account'), store = stores(c.get('tenant'));
        const [inventory, runtimeRows] = await Promise.all([store.listEdgeResources(kind), store.listEdgeResources('kaggle-runtime')]);
        const rows = inventory.filter(row => row.provider === account);
        const runtimes = new Map(runtimeRows.map(row => [row.id, row]));
        return c.json(await Promise.all(rows.map(async r => {
            const config = await store.decodeEdgeResourceConfig(r.config);
            const runtime = runtimes.get(runtimeId(String(r.id), config));
            const fresh = runtime && Date.parse(now()) - Date.parse(String(runtime.updated_at)) < 90000;
            const ended = runtime?.status === 'stopped' || runtime?.status === 'failed';
            const status = ended ? String(runtime.status) : r.status === 'stopping' ? 'stop requested' : fresh ? String(runtime.status) : runtime ? 'heartbeat lost' : 'submitted';
            return { id: r.id, base_url: inferenceBaseUrl(c, String(r.id)), model: r.name, file: typeof config.file === 'string' ? config.file : undefined, status, generation: config.generation ?? 'initial', expired: Date.parse(now()) >= Number(config.expires), notebook: 'https://www.kaggle.com/code/' + config.slug };
        })));
    });
    function inferenceBaseUrl(c: Context, id: string) {
        const origin = new URL(c.req.url);
        origin.protocol = 'https:';
        return origin.origin + '/api/kaggle-inference/' + encodeURIComponent(c.get('tenant')) + '/' + encodeURIComponent(id) + '/v1';
    }
    async function owned(store: Phase2Store, account: string, id: string) {
        const row = await store.getEdgeResource(id);
        if (row?.kind !== kind || row.provider !== account) throw new HTTPException(404, { message: 'Deployment not found' });
        return row;
    }
    api.get('/:account/deployments/:id/logs', async c=>{
        const {account,id}=c.req.param(), store=stores(c.get('tenant'));
        const deployment=await owned(store,account,id);
        const cfg=await store.getEdgeResourceConfig(id);
        const rt=await store.getEdgeResource(runtimeId(id,cfg ?? {}));
        const current=rt ? await store.decodeEdgeResourceConfig(rt.config) : {};
        const parsed=notebookEvents.safeParse(current.events);
        const entries:{time:string;message:string}[]=parsed.success ? parsed.data.map(e=>({time:new Date(e.at).toISOString(),message:e.event})) : [];
        if(!entries.length)entries.push({time:String(rt?.updated_at ?? deployment.updated_at),message:'Last recorded session state: '+(rt?.status ?? deployment.status)});
        c.header('Cache-Control','no-store');
        return c.json({entries,source:parsed.success?'Notebook runtime':'Session history (runtime capture begins on the next notebook run)'});
    });
    api.get('/:account/deployments/:id/source', async c => {
        const {account, id} = c.req.param();
        const store = stores(c.get('tenant'));
        await owned(store, account, id);
        const cfg = await store.getEdgeResourceConfig(id);
        const callback = new URL(c.req.url).origin + '/api/kaggle-session/' + encodeURIComponent(c.get('tenant')) + '/' + id;
        const source = kaggleNotebook(callback, '<redacted>', String(cfg?.file), Number(cfg?.minutes));
        return c.json({files: {'notebook.py': source}, description: 'Generated notebook preview using the current Frontbase template'});
    });
    api.get('/:account/deployments/:id/status', async c => {
        const { account, id } = c.req.param(), store = stores(c.get('tenant'));
        await owned(store, account, id);
        const cfg = await store.getEdgeResourceConfig(id);
        const [userName, kernelSlug] = String(cfg?.slug).split('/');
        const data = await rpc(await tokenFor(store, account), kernels + 'GetKernelSessionStatus', { userName, kernelSlug });
        const states = ['QUEUED','RUNNING','COMPLETE','ERROR','CANCEL_REQUESTED','CANCEL_ACKNOWLEDGED','NEW_SCRIPT'];
        return c.json({ status: states[Number(data.status ?? 0)] ?? String(data.status) });
    });
    api.post('/:account/deployments/:id/credentials', async c => {
        c.header('Cache-Control', 'no-store');
        const { account, id } = c.req.param(), store = stores(c.get('tenant'));
        await owned(store, account, id);
        const key = await notebookCredential(store, id, now());
        return c.json({ base_url: inferenceBaseUrl(c, id), api_key: key, model: 'model' });
    });
    api.post('/:account/deployments/:id/test', async c => {
        const { account, id } = c.req.param();
        const store = stores(c.get('tenant'));
        await owned(store, account, id);
        const key = await notebookCredential(store, id, now());
        const started = Date.now();
        // Dispatch through the notebook's normal authenticated route inside this app.
        const result = await app.fetch(new Request(inferenceBaseUrl(c, id) + '/chat/completions', {
            method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
            signal: AbortSignal.timeout(60000),
            body: JSON.stringify({ model: 'model', messages: [{role:'user',content:'Say hi. /no_think'}], max_tokens:16, stream:false }),
        }));
        if (!result.ok) {
            await result.body?.cancel();
            return c.json({detail: result.status === 503 ? 'Notebook offline or busy' : 'Notebook inference failed'}, result.status === 503 ? 503 : 502);
        }
        const data = await result.json() as {choices?: unknown[]};
        if (!Array.isArray(data.choices) || !data.choices.length) return c.json({detail:'Notebook returned no completion'}, 502);
        return c.json({success:true, latency_ms: Date.now() - started});
    });
    api.post('/:account/deployments/:id/rotate', async c => {
        const { account, id } = c.req.param(), store = stores(c.get('tenant'));
        await owned(store, account, id);
        await notebookCredential(store, id, now(), true);
        return c.body(null, 204);
    });
    api.post('/:account/deployments/:id/restart', async c => {
        const { account, id } = c.req.param(), tenant = c.get('tenant'), store = stores(tenant);
        const row = await owned(store, account, id);
        const old = await store.decodeEdgeResourceConfig(row.config);
        const token = await tokenFor(store, account);
        const rt = await store.getEdgeResource(runtimeId(id, old));
        const [owner, title] = String(old.slug).split('/');
        if (!title || !owner || await username(token) !== owner) return c.json({ detail: 'Reconnect the original notebook owner' }, 409);
        if (rt?.status !== 'stopped' && rt?.status !== 'failed' && Date.parse(now()) < Number(old.expires)) {
            // A newly submitted version can briefly report the preceding version's terminal
            // state. Require a heartbeat from this generation before consulting remote status.
            // The initial generation owns a fresh random slug and has no preceding version.
            if (!rt && old.generation) return c.json({ detail: 'Notebook submission is still pending' }, 409);
            const remote = await rpc(token, kernels + 'GetKernelSessionStatus', { userName: owner, kernelSlug: title });
            if (!['2','3','5','COMPLETE','ERROR','CANCEL_ACKNOWLEDGED'].includes(String(remote.status))) return c.json({ detail: 'Notebook session is still active' }, 409);
        }
        const origin = new URL(c.req.url); origin.protocol = 'https:';
        checkedExternalUrl(origin.origin);
        const capability = crypto.randomUUID() + crypto.randomUUID();
        const minutes = Number(old.minutes), file = String(old.file);
        const next = { ...old, generation: crypto.randomUUID(), capability, expires: Date.parse(now()) + (minutes + 60) * 60000 };
        if (!await store.transitionEdgeResource(id, String(row.config), 'submitted', now(), next)) return c.json({ detail: 'Notebook already restarted' }, 409);
        return submit(c, store, token, origin.origin, tenant, id, capability, file, minutes, String(row.name), String(old.slug), title, runtimeId(id, next));
    });
    api.post('/:account/deployments/:id/stop', async c => {
        const { account, id } = c.req.param(), store = stores(c.get('tenant'));
        const row = await owned(store, account, id);
        if (!await store.transitionEdgeResource(id, String(row.config), 'stopping', now())) return c.json({ detail: 'Session changed. Refresh and try again.' }, 409);
        return c.json({ status: 'stop requested' }, 202);
    });
    app.route('/api/edge-kaggle', api);
}
