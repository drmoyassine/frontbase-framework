import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { Phase2Store } from '../../db/phase2-store.js';
import { checkedExternalUrl, guardedExternalFetch, type CompatFetch } from '../external-http.js';

import { configureStudioEndpoint, provisionStudio, refreshStudio, startStudio, studioClouds } from './lightning-studio.js';

const origin = 'https://platform.lightning.ai';
export const lightningModel = 'Qwen/Qwen3-1.7B';
export const lightningKind = 'lightning-deployment';
// Lightning identifiers are opaque path segments.
const lightningId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const credentials = z.object({
    api_key: z.string().min(1),
    project_id: lightningId,
    cluster_id: lightningId,
});
const deployInput = z.object({ id: z.string().uuid(), studioCloud:lightningId.optional() });
const remoteSchema = z.object({
    id: z.string().uuid(),
    name: z.string(),
    status: z
        .object({
            urls: z.array(z.string()).nullish(),
            readyReplicas: z.number().nullish(),
            failingReplicas: z.number().nullish(),
        })
        .nullish(),
});
type Stores = (tenant: string) => Phase2Store;
type Config = Record<string, unknown>;

async function lightningToken(api_key: string, request: CompatFetch) {
    const auth = await guardedExternalFetch(request, origin + '/oidc/token', {
        method: 'POST',
        headers: { 'content-type':'application/x-www-form-urlencoded', accept:'application/json' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_secret: api_key.trim() }).toString(),
    });
    if (!auth.ok) throw new HTTPException(403, {message:'Lightning key exchange returned HTTP '+auth.status});
    const grant = await auth.json().catch(()=>null) as { access_token?: string } | null;
    if (!grant || typeof grant.access_token !== 'string')
        throw new HTTPException(403, { message: 'Lightning rejected the service account key.' });
    return grant.access_token;
}

export async function discoverLightning(config: Config, request: CompatFetch) {
    let stage='service account key exchange';
    try {
        const key = z.string().min(1).parse(config.api_key);
        const project = lightningId.optional().parse(config.project_id);
        const token = await lightningToken(key, request);
        stage = project ? 'cloud account list' : 'teamspace list';
        const get = async (path: string) => {
            const response = await guardedExternalFetch(request, origin + path, {
                headers: { Authorization: 'Bearer ' + token, Accept:'application/json' },
            });
            if (!response.ok)
                throw new HTTPException(502, {
                    message:
                        'Lightning discovery returned HTTP ' +
                        response.status +
                        '. Check the service account permissions.',
                });
            return response.json();
        };
        const uuid = lightningId;
        if (project) {
            const data = z
                .object({
                    clusters: z
                        .array(
                            z.object({
                                clusterId: uuid,
                                clusterName: z.string().nullish(),
                                clusterRegion: z.string().nullish(),
                            }),
                        )
                        .default([]),
                })
                .parse(await get('/v1/projects/' + project + '/projectclustersbindings'));
            return {
                success: true,
                resources: data.clusters.map((c) => ({
                    id: c.clusterId,
                    name: [c.clusterName || c.clusterId, c.clusterRegion].filter(Boolean).join(' · '),
                    type: 'cloud_account',
                })),
            };
        }
        // The memberships API returns all rows when page is omitted, as in the Lightning SDK.
        const { memberships } = z
            .object({
                memberships: z
                    .array(
                        z.object({
                            projectId: uuid,
                            name: z.string().nullish(),
                            displayName: z.string().nullish(),
                        }),
                    )
                    .default([]),
            })
            .parse(await get('/v1/memberships?filterByUserId=true'));
        return {
            success: true,
            resources: memberships.map((m) => ({
                id: m.projectId,
                name: m.displayName || m.name || m.projectId,
                type: 'teamspace',
            })),
        };
    } catch (e) {
        return {
            success: false,
            detail:
                e instanceof HTTPException
                    ? e.message
                    : e instanceof z.ZodError ? 'Unexpected Lightning '+stage+' format ('+e.issues[0]?.path.join('.')+').' :
                    'Lightning '+stage+' failed ('+(e instanceof SyntaxError?'non-JSON response':e instanceof Error && ['provider_redirect_rejected','TimeoutError','AbortError'].includes(e.message)?e.message:'transport error')+').',
        };
    }
}

async function lightningClient(config: Config, request: CompatFetch) {
    const parsed = credentials.safeParse(config);
    if (!parsed.success)
        throw new HTTPException(400, {
            message: 'Enter the Lightning service account key, teamspace UUID and cloud account UUID.',
        });
    const { api_key, project_id, cluster_id } = parsed.data;
    const token = await lightningToken(api_key, request);
    const projectCall = (path:string, method='GET', body?:object) => guardedExternalFetch(request, origin+'/v1/projects/'+project_id+path,{
        method, headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'},body:body && JSON.stringify(body),
    });
    return {
        projectCall, request,
        cluster_id,
        project_id,
        call: (suffix: string, method = 'GET', body?: object) =>
            guardedExternalFetch(request, origin + '/v1/projects/' + project_id + '/deployments' + suffix, {
                method,
                headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: body && JSON.stringify(body),
            }),
    };
}

export async function verifyLightning(config: Config, request: CompatFetch) {
    const selected = credentials.safeParse(config);
    if (!selected.success) return {success:false,detail:'Select a Lightning teamspace and cloud account.'};
    const result = await discoverLightning(selected.data,request);
    if(!result.success)return {success:false,detail:result.detail || 'Could not verify the Lightning cloud account.'};
    return result.resources?.some(resource=>resource.id===selected.data.cluster_id)
        ? {success:true,detail:'Lightning teamspace and cloud account verified'}
        : {success:false,detail:'The selected cloud account is unavailable in this teamspace.'};
}

async function accountConfig(store: Phase2Store, id: string) {
    const row = await store.getEdgeResource(id);
    if (row?.kind !== 'provider' || row.provider !== 'lightning' || row.status !== 'active')
        throw new HTTPException(404, { message: 'Lightning account unavailable' });
    return store.decodeEdgeResourceConfig(row.config);
}

// Resolve by the server-generated name even when the create acknowledgement was lost.
async function reconcileLightning(
    store: Phase2Store,
    row: NonNullable<Awaited<ReturnType<Phase2Store['getEdgeResource']>>>,
    remote: Awaited<ReturnType<typeof lightningClient>>,
    now: () => string,
    stop = false,
) {
    const cfg = await store.decodeEdgeResourceConfig(row.config);
    const state = String(row.status);
    const previous = JSON.stringify(cfg);
    if (state === 'stopped' || state === 'rejected') return state;
    if (cfg.project_id !== remote.project_id)
        throw new HTTPException(409, {
            message: 'Restore the original Lightning teamspace to manage this deployment.',
        });
    if(cfg.mode==='studio') return refreshStudio(store,row,remote.projectCall,remote.request,now,stop);
    const lookup = await remote.call(
        cfg.remoteId
            ? '/' + encodeURIComponent(String(cfg.remoteId))
            : '/' + encodeURIComponent(String(cfg.name)) + '/getbyname',
    );
    let status = state;
    let base = '';
    if (lookup.status === 404) {
        if (cfg.remoteId) status = 'stopped';
        else if (stop)
            throw new HTTPException(409, {
                message: 'Lightning has not acknowledged the submission. Refresh and retry stop.',
            });
    } else {
        if (!lookup.ok)
            throw new HTTPException(502, { message: 'Lightning status unavailable (HTTP ' + lookup.status + ')' });
        const deployment = remoteSchema.parse(await lookup.json());
        if (cfg.remoteId ? cfg.remoteId !== deployment.id : deployment.name !== cfg.name)
            throw new HTTPException(409, { message: 'Lightning deployment identity changed' });
        cfg.remoteId = deployment.id;
        if (stop || (state === 'stopping' && !cfg.stopAccepted)) {
            const result = await remote.call('/' + deployment.id, 'DELETE');
            if (!result.ok && result.status !== 404)
                throw new HTTPException(502, { message: 'Lightning stop returned HTTP ' + result.status });
            await result.body?.cancel();
            cfg.stopAccepted = true;
            status = result.status === 404 ? 'stopped' : 'stopping';
        } else if (state !== 'stopping') {
            const url = deployment.status?.urls?.[0];
            if (url) base = checkedExternalUrl(url).href.replace(/\/+$/, '') + '/v1';
            status =
                base && deployment.status?.readyReplicas
                    ? 'ready'
                    : deployment.status?.failingReplicas
                      ? 'failed'
                      : 'starting';
        }
    }
    if (status !== state || base !== String(cfg.base || '') || JSON.stringify(cfg) !== previous) {
        if (!(await store.transitionEdgeResource(String(row.id), String(row.config), status, now(), { ...cfg, base })))
            return String((await store.getEdgeResource(String(row.id)))?.status);
    }
    return status;
}

function studioFlags(config:Config,status:string) {
    return config.mode==='studio'?{studio:true, retryEndpoint:!!config.remoteId && !config.base && ['endpoint blocked','rejected'].includes(status)}:{};
}

export async function listLightning(
    store: Phase2Store,
    account: Record<string, unknown>,
    rows: Record<string, unknown>[],
    request: CompatFetch,
    now: () => string,
    fresh: boolean,
) {
    const owned = rows.filter((row) => row.provider === account.id);
    const refresh = (row: Record<string, unknown>) =>
        !['rejected', 'stopped','endpoint blocked'].includes(String(row.status)) &&
        (fresh || Date.parse(now()) - Date.parse(String(row.updated_at)) > 10000);
    const remote = owned.some(refresh)
        ? await lightningClient(await store.decodeEdgeResourceConfig(account.config), request).catch(() => null)
        : null;
    return Promise.all(
        owned.map(async (row) => ({
            id: String(row.id),
            model: lightningModel,
            ...studioFlags(await store.decodeEdgeResourceConfig(row.config),String(row.status)),
            status: refresh(row)
                ? remote
                    ? await reconcileLightning(store, row, remote, now).catch(() => 'unavailable')
                    : 'unavailable'
                : String(row.status),
        })),
    );
}

export function registerLightning(
    app: Hono<{ Variables: ConsoleAuthVars }>,
    stores: Stores,
    request: CompatFetch,
    now: () => string,
) {
    const api = new Hono<{ Variables: ConsoleAuthVars }>();
    api.onError((e, c) =>
        e instanceof HTTPException
            ? c.json({ detail: e.message }, e.status)
            : c.json({ detail: 'Lightning deployment service unavailable' }, 502),
    );
    const path = '/:account/deployments';
    async function owned(store: Phase2Store, account: string, id: string) {
        const row = await store.getEdgeResource(id);
        if (row?.kind !== lightningKind || row.provider !== account)
            throw new HTTPException(404, { message: 'Deployment unavailable' });
        return row;
    }
    api.get('/:account/studio-clouds', async c=>{
        const remote=await lightningClient(await accountConfig(stores(c.get('tenant')),c.req.param('account')),request);
        return c.json(await studioClouds(remote.projectCall));
    });
    api.post(path, async (c) => {
        const input = deployInput.safeParse(await c.req.json().catch(() => null));
        if (!input.success) return c.json({ detail: 'Invalid deployment ID' }, 400);
        const account = c.req.param('account'),
            store = stores(c.get('tenant')),
            id = input.data.id;
        const remote = await lightningClient(await accountConfig(store, account), request);
        const name = 'fb-' + crypto.randomUUID(),
            key = 'fb_llm_' + crypto.randomUUID() + crypto.randomUUID();
        const cluster=input.data.studioCloud;
        if(cluster && !(await studioClouds(remote.projectCall)).some(c=>c.id===cluster)) return c.json({detail:'Choose an available Studio cloud.'},400);
        const cfg = { name, key, project_id: remote.project_id, ...(cluster && {mode:'studio',cluster}) };
        await store.upsertEdgeResource(
            {
                id,
                provider: account,
                kind: lightningKind,
                name: lightningModel,
                status: 'submitting',
                config: JSON.stringify(cfg),
            },
            now(),
            true,
        );
        const row = await owned(store, account, id);
        if ((await store.decodeEdgeResourceConfig(row.config)).name !== name) {
            if (row.status === 'rejected')
                return c.json(
                    { detail: 'Lightning rejected this deployment. Close and reopen the wizard to submit a new one.' },
                    409,
                );
            return c.json({ id, status: row.status }, 200);
        }
        if(cluster){
            try {return c.json({id,status:await provisionStudio(store,row,remote.projectCall,now)},202);}
            catch(e){
                const current=await owned(store,account,id);
                if(['submitting','configuring'].includes(String(current.status))) {
                    const blocked=e instanceof HTTPException && e.message.startsWith('Lightning Studio endpoint creation returned HTTP 403');
                    await store.transitionEdgeResource(id,String(current.config),blocked?'endpoint blocked':'rejected',now(),await store.decodeEdgeResourceConfig(current.config));
                }
                throw e;
            }
        }
        const response = await remote.call('', 'POST', {
            name,
            clusterId: remote.cluster_id,
            replicas: 1,
            autoscaling: {
                enabled: true,
                minReplicas: '1',
                maxReplicas: '1',
                targetMetric: [{ name: 'GPU', target: '90' }],
            },
            endpoint: { ports: ['8000'], auth: { enabled: true, token: key } },
            spec: {
                clusterId: remote.cluster_id,
                instanceName: 'lit-l4-1',
                quantity: 1,
                includeCredentials: false,
                image: 'vllm/vllm-openai:v0.10.2',
                entrypoint: 'vllm',
                command: 'serve ' + lightningModel + ' --host 0.0.0.0 --port 8000 --max-model-len 4096',
                readinessProbe: {
                    httpGet: { path: '/health', port: 8000 },
                    intervalSeconds: 10,
                    timeoutSeconds: 5,
                    failureThreshold: 180,
                },
            },
        });
        if (!response.ok) {
            await response.body?.cancel();
            if (response.status >= 400 && response.status < 500 && response.status !== 408)
                await store.transitionEdgeResource(id, String(row.config), 'rejected', now(), cfg);
            throw new HTTPException(502, {
                message: 'Lightning deployment submission returned HTTP ' + response.status,
            });
        }
        const accepted = remoteSchema.safeParse(await response.json().catch(() => null));
        const saved = accepted.success && accepted.data.name === name ? { ...cfg, remoteId: accepted.data.id } : cfg;
        await store.transitionEdgeResource(id, String(row.config), 'starting', now(), saved);
        return c.json({ id, status: 'starting' }, 202);
    });
    api.get(path, async (c) => {
        const store = stores(c.get('tenant')),
            account = c.req.param('account');
        const provider = await store.getEdgeResource(account);
        if (provider?.kind !== 'provider' || provider.provider !== 'lightning')
            return c.json({ detail: 'Lightning account unavailable' }, 404);
        return c.json(
            await listLightning(store, provider, await store.listEdgeResources(lightningKind), request, now, true),
        );
    });
    api.post('/:account/deployments/:id/start', async c=>{
        const {account,id}=c.req.param(),store=stores(c.get('tenant')),row=await owned(store,account,id);
        const cfg=await store.decodeEdgeResourceConfig(row.config);
        const remote=await lightningClient(await accountConfig(store,account),request);
        if(cfg.mode!=='studio'||cfg.project_id!==remote.project_id) throw new HTTPException(409);
        // Older Studio attempts stored a definitive endpoint refusal as rejected.
        if(['endpoint blocked','rejected'].includes(String(row.status)) && cfg.remoteId && !cfg.base) {
            if(!await store.transitionEdgeResource(id,String(row.config),'configuring',now(),cfg)) throw new HTTPException(409);
            const current=await owned(store,account,id);
            try {return c.json({status:await configureStudioEndpoint(store,current,remote.projectCall,now)},202);}
            catch(e){await store.transitionEdgeResource(id,String(current.config),'endpoint blocked',now(),cfg);throw e;}
        }
        return c.json({status:await startStudio(store,row,remote.projectCall,now)},202);
    });
    api.get('/:account/deployments/:id/connection',async c=>{
        const {account,id}=c.req.param(),store=stores(c.get('tenant')),row=await owned(store,account,id);
        const cfg=await store.decodeEdgeResourceConfig(row.config);
        if(cfg.mode!=='studio'||!cfg.base) throw new HTTPException(409);
        c.header('Cache-Control','no-store');
        return c.json({base_url:cfg.base,api_key:cfg.key});
    });
    api.post('/:account/deployments/:id/stop', async (c) => {
        const store = stores(c.get('tenant')),
            { account, id } = c.req.param();
        const row = await owned(store, account, id);
        if (['stopped', 'rejected'].includes(String(row.status))) return c.json({ status: row.status });
        const remote = await lightningClient(await accountConfig(store, account), request);
        if (
            !(await store.transitionEdgeResource(
                id,
                String(row.config),
                'stopping',
                now(),
                await store.decodeEdgeResourceConfig(row.config),
            ))
        )
            return c.json({ detail: 'Deployment changed. Retry stop.' }, 409);
        return c.json({ status: await reconcileLightning(store, await owned(store, account, id), remote, now, true) });
    });
    app.route('/api/edge-lightning', api);
}
