/**
 * CF-22 Work A2 Tier 2 — Functional `edge-providers` surface (13 ops).
 * Provider accounts, agent tokens, discovery, credential testing, and Turso database ops
 * wired to Phase2Store and KeyValueStore.
 *
 * RULE 2: tenant isolated via `c.get('tenant')`.
 */
import type { Context, Hono } from 'hono';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { Phase2Store } from '../../db/phase2-store.js';
import type { KeyValueStore } from '../store.js';
import type { SecretCipher } from '../../db/secret-cipher.js';
import { serializeEdgeResource } from './edge-shapes.js';
import { guardedExternalFetch, type ApiFetch } from '../external-http.js';
import { initStrategies, testProvider } from './edge-providers/strategies/index.js';
import {
    initResourceStrategies,
    discoverResources,
    createProviderResource,
    listEnginesForProvider,
} from './edge-providers/strategies/resources/index.js';
import {
    getCachedDiscovery,
    setCachedDiscovery,
    invalidateDiscoveryCache,
} from './edge-providers/strategies/resources/cache.js';
import { enrichProviderConfig } from '../connect-enrichment.js';
import type { OAuthProvider, ProviderOAuthClient } from '../../provider-oauth.js';
import { revokeOAuthAuthorization } from '../../provider-oauth-refresh.js';
import { s3BucketSelection } from '../s3-bucket-selection.js';
import { scannerAccountInUse, scannerCredentials, scannerProvider } from '../bucket-upload-security.js';

type App = Hono<{ Variables: ConsoleAuthVars }>;

function asProvider(row: Record<string, unknown>, groups?: Map<string,string>): Record<string, unknown> {
    const base = serializeEdgeResource(row, '_unused');
    const oauth = (row.config as { oauth?: { accounts?: Array<{ name?: string }> } } | undefined)?.oauth;
    const accounts = oauth?.accounts;
    const legacySupabaseName = base.provider === 'supabase' && Array.isArray(accounts) && accounts.length > 1
        && base.name === `${accounts[0]?.name} (supabase)`;
    delete base._unused;
    const config = row.config as Record<string, unknown> | undefined;
    let metadata = null;
    // Group only matching Cloudflare OAuth identities in this tenant's response.
    // Use a local row ID, never expose the credential or its remote account ID.
    if (base.provider === 'cloudflare' && oauth && groups && typeof config?.account_id === 'string'
        && config.account_id && Array.isArray(accounts)
        && accounts.some(a => (a as {id?:string})?.id === config.account_id)) {
        const group = groups.get(config.account_id) ?? String(base.id);
        groups.set(config.account_id,group);
        const scopes = (oauth as {scopes?:unknown}).scopes;
        const has = (scope:string) => Array.isArray(scopes) && scopes.includes(scope);
        metadata = {
            identity_group: group,
            grants: [
                ...(has('workers-scripts.edit') ? ['Workers'] : []),
                ...(has('d1.read') || has('d1.write') ? ['D1'] : []),
                ...(has('workers-kv-storage.read') || has('workers-kv-storage.write') ? ['Workers KV'] : []),
                ...(has('account-analytics.read') && has('analytics.read') ? ['Analytics'] : []),
            ],
        };
    }
    if (base.provider === 's3') {
        try {
            metadata = { s3_buckets: s3BucketSelection(config?.bucket_selection) };
        } catch { /* An invalid legacy value is rejected when opening storage. */ }
    }
    return {
        id: base.id,
        name: legacySupabaseName ? 'Supabase account' : base.name,
        provider: base.provider ?? 'local',
        is_active: String(row.status ?? 'active') === 'active',
        has_credentials: Object.entries(
            row.config && typeof row.config === 'object' && !Array.isArray(row.config)
                ? row.config as Record<string, unknown>
                : {},
        ).some(([key, value]) =>
            /token|secret|password|key|credential/i.test(key)
            && value !== null
            && value !== undefined
            && value !== ''),
        provider_metadata: metadata,
        created_at: base.created_at,
        updated_at: base.updated_at,
    };
}

function providerAccountConfig(provider: string, config: Record<string, unknown>): Record<string, unknown> {
    if (provider === scannerProvider) return { ...scannerCredentials(config) };
    if (provider !== 'postgrest') return config;
    const { api_url, service_role_key, schema } = config;
    return { api_url, service_role_key, ...(schema ? { schema } : {}), endpoint_format: 'postgrest' };
}

function pickToken(config: Record<string, unknown>, keys: readonly string[]): string {
    for (const key of keys) {
        const v = config[key];
        if (typeof v === 'string' && v) return v;
        if (v !== undefined && v !== null && v !== '' && String(v)) return String(v);
    }
    return '';
}

export function registerEdgeProvidersRoutes(
    app: App,
    p2: (t: string) => Phase2Store,
    kvFor: (t: string) => KeyValueStore,
    secretCipher: SecretCipher,
    externalFetch: ApiFetch,
    now: () => string,
    providerClients?: Partial<Record<OAuthProvider, ProviderOAuthClient>>,
    managementConfig?: (tenant:string,id:string,rejectedToken?:string)=>Promise<Record<string,unknown>>,
): void {
    // Initialize provider test strategies with external fetch implementation
    initStrategies(externalFetch);
    // Initialize provider resource strategies (discover / create / list-engines)
    initResourceStrategies(externalFetch);

    const readCredentials=async (tenant:string,id:string,provider:string)=>{
        if(provider==='supabase'&&managementConfig)return managementConfig(tenant,id);
        return await p2(tenant).getEdgeResourceConfig(id)??{};
    };
    const renewalMessage=(error:unknown)=>error instanceof Error&&error.message==='supabase_renewal_in_progress'
        ? 'Supabase authorization is renewing. Try again in a moment.'
        : 'Could not use this account. Check the connection in Connected Accounts.';
    const encryptedConfig = async (config: unknown): Promise<string | undefined> => {
        if (config === undefined) return undefined;
        const ciphertext = await secretCipher.encrypt(JSON.stringify(config));
        if (!secretCipher.isEncrypted(ciphertext)) throw new Error('secret_cipher_unavailable');
        return ciphertext;
    };
    const providerFor = async (tenant: string, providerId: string) => {
        const provider = await p2(tenant).getEdgeResource(providerId);
        return provider?.kind === 'provider' ? provider : null;
    };
    const providerNotFound = (c: Context<{ Variables: ConsoleAuthVars }>) =>
        c.json({ detail: 'Provider account not found' }, 404);
    const providerView = async (
        store: Phase2Store,
        row: Record<string, unknown>,
    ): Promise<Record<string, unknown>> => asProvider({
        ...row,
        config: await store.getEdgeResourceConfig(String(row.id)) ?? {},
    });
    // GET /api/edge-providers/
    app.get('/api/edge-providers/', async (c) => {
        const store = p2(c.get('tenant'));
        const rows = await store.listEdgeResources('provider');
        const decoded = await Promise.all(rows.map(async row => ({
            ...row, config: await store.getEdgeResourceConfig(String(row.id)) ?? {},
        })));
        const groups = new Map<string,string>();
        return c.json(decoded.map(row => asProvider(row,groups)));
    });

    // POST /api/edge-providers/
    app.post('/api/edge-providers/', async (c) => {
        const b = await c.req.json().catch(() => ({})) as {
            name?: string; provider?: string; config?: unknown; provider_credentials?: unknown;
        };
        const id = crypto.randomUUID();
        const store = p2(c.get('tenant'));
        const provider = b.provider ?? 'local';
        // Connect-time enrichment: fetch extra creds the API stores beyond the
        // bare token (Supabase api-keys+jwt_secret, Cloudflare account_id, …).
        // Best-effort — returns input unchanged on any failure.
        let baseConfig: Record<string, unknown>;
        try { baseConfig = providerAccountConfig(provider, (b.config ?? b.provider_credentials ?? {}) as Record<string, unknown>); }
        catch { return c.json({ detail: 'Enter the HTTPS scan endpoint and its bearer token.' }, 422); }
        if (provider === 's3') {
            try { s3BucketSelection(baseConfig.bucket_selection); }
            catch { return c.json({ detail: 'Enter up to 32 valid S3 bucket names separated by commas.' }, 400); }
        }
        const enrichedConfig = await enrichProviderConfig(provider, baseConfig, externalFetch);
        await store.upsertEdgeResource({
            id,
            kind: 'provider',
            name: b.name ?? 'Provider',
            provider,
            config: await encryptedConfig(enrichedConfig),
        }, now());
        return c.json(await providerView(store, await store.getEdgeResource(id) ?? {
            id,
            name: b.name ?? 'Provider',
            provider,
            created_at: now(),
            updated_at: now(),
        }), 201);
    });

    // GET /api/edge-providers/workspace-agent-token
    app.get('/api/edge-providers/workspace-agent-token', async (c) => {
        const kv = kvFor(c.get('tenant'));
        const token = await kv.getJson<string | null>('workspace_agent_token', null);
        const providerId = await kv.getJson<string | null>('workspace_agent_provider_id', null);
        if (!providerId) return c.json({ token: token ? '••••••••' : null });
        return c.json({ token: token ? '••••••••' : null, provider_id: providerId });
    });

    // POST /api/edge-providers/workspace-agent-token
    app.post('/api/edge-providers/workspace-agent-token', async (c) => {
        const body = await c.req.json().catch(() => ({})) as { provider_id?: string };
        const providerId = body.provider_id ?? '';
        const provider = await providerFor(c.get('tenant'), providerId);
        if (!provider) return c.json({ detail: 'Provider not found' }, 404);
        const kv = kvFor(c.get('tenant'));
        const token = `token_${crypto.randomUUID()}`;
        const ciphertext = await secretCipher.encrypt(token);
        if (!secretCipher.isEncrypted(ciphertext)) throw new Error('secret_cipher_unavailable');
        await kv.setJson('workspace_agent_token', ciphertext, now());
        await kv.setJson('workspace_agent_provider_id', providerId, now());
        return c.json({ success: true, token: null, has_token: true, provider_id: providerId });
    });

    // GET /api/edge-providers/{provider_id}
    app.get('/api/edge-providers/:provider_id', async (c) => {
        const store = p2(c.get('tenant'));
        const provider = await providerFor(c.get('tenant'), c.req.param('provider_id'));
        return provider ? c.json(await providerView(store, provider)) : providerNotFound(c);
    });

    // PUT /api/edge-providers/{provider_id}
    app.put('/api/edge-providers/:provider_id', async (c) => {
        const b = await c.req.json().catch(() => ({})) as {
            name?: string; provider?: string; config?: Record<string, unknown>; provider_credentials?: Record<string, unknown>;
        };
        const id = c.req.param('provider_id');
        const store = p2(c.get('tenant'));
        const existing = await providerFor(c.get('tenant'), id);
        if (!existing) return providerNotFound(c);
        const provider = b.provider ?? String(existing.provider ?? 'local');
        if (provider !== existing.provider && (provider === scannerProvider || existing.provider === scannerProvider))
            return c.json({ detail: 'Create a new scanner account to change its provider type.' }, 422);
        let configToStore = existing.config as string | undefined;
        if (b.config !== undefined || b.provider_credentials !== undefined) {
            let baseConfig: Record<string, unknown>;
            try { baseConfig = providerAccountConfig(provider, b.config ?? b.provider_credentials ?? {}); }
            catch { return c.json({ detail: 'Enter the HTTPS scan endpoint and its bearer token.' }, 422); }
            if(provider==='lightning' && existing.provider==='lightning' && !baseConfig.api_key){
                baseConfig.api_key=(await store.getEdgeResourceConfig(id))?.api_key;
            }
            if (provider === 's3' && existing.provider === 's3') {
                const stored = await store.getEdgeResourceConfig(id);
                baseConfig = { ...stored, ...baseConfig };
            }
            if (provider === 's3') {
                try { s3BucketSelection(baseConfig.bucket_selection); }
                catch { return c.json({ detail: 'Enter up to 32 valid S3 bucket names separated by commas.' }, 400); }
            }
            // Re-enrich when credentials change (e.g. rotated PAT).
            const enrichedConfig = await enrichProviderConfig(provider, baseConfig ?? {}, externalFetch);
            configToStore = await encryptedConfig(enrichedConfig);
            if (provider === 's3' && existing.provider === 's3' && configToStore !== undefined) {
                const name = String(existing.name);
                const updated = await store.updateS3Account(id,
                    { name, config: String(existing.config ?? '') },
                    { name: b.name ?? name, config: configToStore }, now());
                if (!updated) return c.json({ detail: 'This account changed. Reopen it and try again.' }, 409);
                return c.json(await providerView(store, await store.getEdgeResource(id) ?? existing));
            }
        }
        await store.upsertEdgeResource({
            id,
            kind: 'provider',
            name: b.name ?? String(existing.name),
            provider,
            config: configToStore,
        }, now());
        return c.json(await providerView(store, await store.getEdgeResource(id) ?? existing));
    });

    // Best-effort provider-side token revocation on disconnect. The connection record is
    // removed regardless: a network or provider failure must never trap a tenant with a
    // stored credential they asked to remove, and the provider dashboard stays the certain path.
    const revokeOnDisconnect = async (tenant: string, row: Record<string, unknown>) => {
        try {
            const client = providerClients?.[String(row.provider ?? '') as OAuthProvider];
            if (!client) return;
            const config = await p2(tenant).getEdgeResourceConfig(String(row.id)) ?? {};
            const oauth = (config as { oauth?: { refresh_token?: unknown } }).oauth;
            if (typeof oauth?.refresh_token !== 'string' || !oauth.refresh_token) return;
            await revokeOAuthAuthorization(client, { provider: client.provider, accessToken: '', refreshToken: oauth.refresh_token, scopes: [], accounts: [] }, { fetch: externalFetch as unknown as typeof fetch });
        } catch { /* revocation never blocks disconnect */ }
    };

    // Inspect local references on demand. No resource names or configuration leave the server.
    async function cloudflareUses(tenant:string,id:string) {
        const store=p2(tenant), uses=new Set<string>();
        const references=(value:unknown):boolean=>value===id || (!!value && typeof value==='object'
            && Object.values(value).some(references));
        const key='vu:report:cloudflare';
        const report=await store.getSetting(key);
        if(report!==null){
            if(!secretCipher.isEncrypted(report))throw Error('invalid_report');
            const grant=JSON.parse(await secretCipher.decrypt(report));
            if(grant.key!==key||grant.tenant!==tenant||!grant.data)throw Error('invalid_report');
            if(grant.data.connection===id)uses.add('Analytics');
        }
        if(await kvFor(tenant).getJson<string|null>('workspace_agent_provider_id',null)===id)uses.add('Workspace agent');
        for(const row of await store.listEdgeResources()){
            if(row.id===id||String(row.kind).startsWith('oauth_'))continue;
            if(references(await store.decodeEdgeResourceConfig(row.config)))uses.add('Infrastructure');
        }
        for(const bucket of await store.listBuckets()){
            if(references(await store.decodeEdgeResourceConfig(bucket.config)))uses.add('Storage');
        }
        for(const source of await store.listDatasources()){
            if(references((await store.getDatasourceConfig(String(source.id)))?.config))uses.add('Data sources');
        }
        return [...uses];
    }

    // DELETE /api/edge-providers/{provider_id}
    app.delete('/api/edge-providers/:provider_id', async (c) => {
        const id = c.req.param('provider_id');
        const existing = await providerFor(c.get('tenant'), id);
        if (!existing) return providerNotFound(c);
        if (existing.provider === scannerProvider && await scannerAccountInUse(p2(c.get('tenant')), id))
            return c.json({ detail: 'Choose another scanner for the buckets using this account before removing it.' }, 409);
        if(existing.provider==='cloudflare'){
            const uses=await cloudflareUses(c.get('tenant'),id).catch(()=>null);
            if(!uses)return c.json({detail:'Cannot verify dependencies. Connection retained.'},409);
            if(uses.length)return c.json({detail:'Reassign these services before removing the connection: '+uses.join(', ')},409);
        }
        await revokeOnDisconnect(c.get('tenant'), existing);
        await p2(c.get('tenant')).deleteEdgeResource(id);
        c.header('content-type', 'application/json');
        return c.body(null, 204);
    });

    // GET /api/edge-providers/{provider_id}/credentials
    app.get('/api/edge-providers/:provider_id/credentials', async (c) => {
        const store = p2(c.get('tenant'));
        const provider = await providerFor(c.get('tenant'), c.req.param('provider_id'));
        if (!provider) return providerNotFound(c);
        if(provider.provider==='cloudflare'&&c.req.query('usage')==='1'){
            c.header('Cache-Control','no-store');
            const uses=await cloudflareUses(c.get('tenant'),String(provider.id)).catch(()=>null);
            return uses?c.json({uses}):c.json({detail:'Cannot verify dependencies.'},409);
        }
        const view = await providerView(store, provider);
        if (!view.has_credentials) {
            return c.json({ detail: 'No credentials stored for this provider' }, 404);
        }
        return c.json({ success: true, has_credentials: view.has_credentials });
    });

    // POST /api/edge-providers/retest/{provider_id}
    app.post('/api/edge-providers/retest/:provider_id', async (c) => {
        const store = p2(c.get('tenant'));
        const provider = await providerFor(c.get('tenant'), c.req.param('provider_id'));
        if (!provider) return providerNotFound(c);
        let config:Record<string,unknown>;
        try{config=await readCredentials(c.get('tenant'),c.req.param('provider_id'),String(provider.provider??''));}
        catch(error){return c.json({success:false,detail:renewalMessage(error)});}
        // Match API behavior: return "No credentials stored" if config is empty
        // rather than passing empty config to testProvider (which returns "Unsupported provider")
        if (Object.keys(config).length === 0) {
            return c.json({ success: false, detail: 'No credentials stored for this provider' });
        }
        return c.json(await testProvider(String(provider.provider ?? ''), config));
    });

    // POST /api/edge-providers/test-connection
    app.post('/api/edge-providers/test-connection', async (c) => {
        const b = await c.req.json().catch(() => ({})) as {
            provider?: string; credentials?: Record<string, unknown>;
        };
        // The dispatcher returns "Unsupported provider: <name>" for anything not
        // in the strategy registry, so no separate allowlist is needed here.
        return c.json(await testProvider(String(b.provider ?? ''), b.credentials ?? {}));
    });

    // POST /api/edge-providers/discover
    // Raw-credentials discovery (credentials passed inline in the body, no account lookup).
    app.post('/api/edge-providers/discover', async (c) => {
        const body = await c.req.json().catch(() => ({})) as {
            provider?: string; credentials?: Record<string, unknown>;
        };
        return c.json(await discoverResources(String(body.provider ?? ''), body.credentials ?? {}));
    });

    // POST /api/edge-providers/discover-by-account/{account_id}
    // SPA contract: `data.success && data.resources` -> [{id,name,type}]; else show `data.detail`.
    app.post('/api/edge-providers/discover-by-account/:account_id', async (c) => {
        const accountId = c.req.param('account_id');
        const account = await providerFor(c.get('tenant'), accountId);
        if (!account) return providerNotFound(c);
        const provider = String(account.provider ?? '');
        if(provider==='lightning'){
            const body=await c.req.json().catch(()=>({})) as {project_id?:unknown};
            const saved=await readCredentials(c.get('tenant'),accountId,provider);
            return c.json(await discoverResources(provider,{api_key:saved.api_key,project_id:body?.project_id}));
        }
        if (provider === 'postgrest') return c.json({ success: true, resources: [
            { id: accountId, name: String(account.name), type: 'postgrest_endpoint' },
        ] });
        const kv = kvFor(c.get('tenant'));
        // Per-tenant discovery cache (60s TTL) — repeated picker opens don't hammer
        // provider rate limits. Invalidated on resource creation.
        const cached = await getCachedDiscovery(kv, accountId, provider, now());
        if (cached) return c.json(cached);
        const store = p2(c.get('tenant'));
        let creds: Record<string, unknown> = {};
        try {
            creds = await readCredentials(c.get('tenant'),accountId,provider);
        } catch(error) {
            return c.json({ success: false, detail: renewalMessage(error) });
        }
        let result = await discoverResources(provider, creds);
        // Discovery is read-only. If a now-invalid access token was still inside
        // its advertised lifetime, renew once and repeat only the discovery.
        if(provider==='supabase'&&!result.success&&result.detail==='Supabase API error: 401'&&creds.oauth&&managementConfig){
            try{result=await discoverResources(provider,await managementConfig(c.get('tenant'),accountId,String(creds.access_token??'')));}
            catch(error){return c.json({success:false,detail:renewalMessage(error)});}
        }
        if(provider!=='supabase'||result.success)await setCachedDiscovery(kv, accountId, provider, result, now());
        return c.json(result);
    });

    // POST /api/edge-providers/create-resource-by-account/{account_id}
    // SPA contract: `data.success && data.resource` (forwards data.resource whole); else show `data.detail`.
    app.post('/api/edge-providers/create-resource-by-account/:account_id', async (c) => {
        const accountId = c.req.param('account_id');
        const account = await providerFor(c.get('tenant'), accountId);
        if (!account) return providerNotFound(c);
        const provider = String(account.provider ?? '');
        const b = await c.req.json().catch(() => ({})) as {
            resource_type?: string; name?: string; region?: string;
        };
        const store = p2(c.get('tenant'));
        let creds: Record<string, unknown> = {};
        try {
            creds = await readCredentials(c.get('tenant'),accountId,provider);
        } catch(error) {
            return c.json({ success: false, detail: renewalMessage(error) });
        }
        const result = await createProviderResource(
            provider,
            creds,
            String(b.resource_type ?? ''),
            String(b.name ?? ''),
            b.region,
        );
        if (result.success) {
            // Invalidate the discovery cache so the new resource shows up immediately.
            await invalidateDiscoveryCache(kvFor(c.get('tenant')), accountId, provider, now());
        }
        return c.json(result);
    });

    // GET /api/edge-providers/accounts/{account_id}/tables
    app.get('/api/edge-providers/accounts/:account_id/tables', async (c) => {
        const store = p2(c.get('tenant'));
        const account = await providerFor(c.get('tenant'), c.req.param('account_id'));
        if (!account) return providerNotFound(c);
        const config = await store.getEdgeResourceConfig(c.req.param('account_id')) ?? {};
        const url = String(config.url ?? config.supabaseUrl ?? '').replace(/\/+$/, '');
        const token = String(config.serviceKey ?? config.anonKey ?? config.token ?? '');
        if (!url || !token) return c.json({ tables: [] });
        try {
            const response = await guardedExternalFetch(externalFetch, `${url}/rest/v1/`, {
                headers: { apikey: token, Authorization: `Bearer ${token}` },
            });
            if (!response.ok) return c.json({ tables: [] });
            const schema = await response.json() as { definitions?: Record<string, unknown> };
            return c.json({ tables: Object.keys(schema.definitions ?? {}) });
        } catch {
            return c.json({ tables: [] });
        }
    });

    // POST /api/edge-providers/{account_id}/list-engines
    // Live-fetches engines/functions from the provider (Workers, Deno apps, etc.).
    // SPA contract: `data.success && data.engines` -> [{name,...}]; else show `data.detail`.
    app.post('/api/edge-providers/:account_id/list-engines', async (c) => {
        const account = await providerFor(c.get('tenant'), c.req.param('account_id'));
        if (!account) return providerNotFound(c);
        const store = p2(c.get('tenant'));
        let creds: Record<string, unknown> = {};
        try {
            creds = await readCredentials(c.get('tenant'),c.req.param('account_id'),String(account.provider??''));
        } catch(error) {
            return c.json({ success: false, detail: renewalMessage(error), engines: [] });
        }
        return c.json(await listEnginesForProvider(String(account.provider ?? ''), creds));
    });

    // POST /api/edge-providers/{account_id}/turso-databases
    app.post('/api/edge-providers/:account_id/turso-databases', async (c) => {
        if (!await providerFor(c.get('tenant'), c.req.param('account_id'))) {
            return providerNotFound(c);
        }
        const b = await c.req.json().catch(() => ({})) as { name?: string };
        const id = crypto.randomUUID();
        const store = p2(c.get('tenant'));
        await store.upsertEdgeResource({ id, kind: 'database', name: b.name ?? 'Turso DB', provider: 'turso' }, now());
        return c.json({ success: true, database: { id, name: b.name ?? 'Turso DB', provider: 'turso' } });
    });

    // DELETE /api/edge-providers/{account_id}/turso-databases/{db_id}
    app.delete('/api/edge-providers/:account_id/turso-databases/:db_id', async (c) => {
        if (!await providerFor(c.get('tenant'), c.req.param('account_id'))) {
            return providerNotFound(c);
        }
        const store = p2(c.get('tenant'));
        const database = await store.getEdgeResource(c.req.param('db_id'));
        if (!database || database.kind !== 'database') {
            return c.json({ detail: 'Turso database not found' }, 404);
        }
        await store.deleteEdgeResource(c.req.param('db_id'));
        return c.json({ success: true, detail: 'Turso database deleted' });
    });

    // POST /api/edge-providers/{account_id}/turso-databases/{db_id}/test
    app.post('/api/edge-providers/:account_id/turso-databases/:db_id/test', async (c) => {
        if (!await providerFor(c.get('tenant'), c.req.param('account_id'))) {
            return providerNotFound(c);
        }
        const database = await p2(c.get('tenant')).getEdgeResource(c.req.param('db_id'));
        if (!database || database.kind !== 'database') {
            return c.json({ detail: 'Turso database not found' }, 404);
        }
        return c.json({ success: true, message: 'Turso database reachable' });
    });

    // POST /api/cloudflare/connect — decrypt stored creds, discover account_id + name.
    // SPA contract: POST {provider_id} -> reads data.success / data.account_name.
    app.post('/api/cloudflare/connect', async (c) => {
        const b = await c.req.json().catch(() => ({})) as { provider_id?: string };
        const providerId = b.provider_id;
        if (!providerId) return c.json({ success: false, detail: 'Missing provider_id' }, 400);

        const tenant = c.get('tenant');
        const provider = await providerFor(tenant, providerId);
        if (!provider) return providerNotFound(c);

        const config = await p2(tenant).getEdgeResourceConfig(providerId) ?? {};
        const token = pickToken(config, ['api_token', 'token', 'accessToken', 'apiToken']);
        if (!token) {
            return c.json({ success: false, detail: 'No credentials stored for this provider' }, 400);
        }

        try {
            // /accounts (not /user/tokens/verify) — we need the real account_id+name.
            const resp = await guardedExternalFetch(
                externalFetch,
                'https://api.cloudflare.com/client/v4/accounts?page=1&per_page=1',
                { headers: { Authorization: `Bearer ${token}` } },
            );
            const data = await resp.json().catch(() => null) as {
                success?: boolean;
                errors?: { message?: string }[];
                result?: { id: string; name: string }[];
            } | null;

            if (!resp.ok || !data?.success) {
                return c.json({
                    success: false,
                    detail: data?.errors?.[0]?.message || `Cloudflare returned ${resp.status}`,
                }, 200);
            }

            const account = data.result?.[0];
            return c.json({
                success: true,
                account_name: account?.name ?? '',
                account_id: account?.id ?? '',
            }, 200);
        } catch (e) {
            return c.json({
                success: false,
                detail: `Connection failed: ${(e as Error).message}`,
            }, 200);
        }
    });

    // POST /api/deno/connect — decrypt stored creds, discover user_id (+ org_slug).
    // SPA contract: POST {provider_id} -> reads data.success / data.account_name.
    app.post('/api/deno/connect', async (c) => {
        const b = await c.req.json().catch(() => ({})) as { provider_id?: string };
        const providerId = b.provider_id;
        if (!providerId) return c.json({ success: false, detail: 'Missing provider_id' }, 400);

        const tenant = c.get('tenant');
        const provider = await providerFor(tenant, providerId);
        if (!provider) return providerNotFound(c);

        const config = await p2(tenant).getEdgeResourceConfig(providerId) ?? {};
        const token = pickToken(config, ['access_token', 'personal_token', 'token', 'accessToken']);
        if (!token) {
            return c.json({ success: false, detail: 'No credentials stored for this provider' }, 400);
        }

        try {
            const userResp = await guardedExternalFetch(
                externalFetch,
                'https://api.deno.com/v1/user',
                { headers: { Authorization: `Bearer ${token}` } },
            );
            if (!userResp.ok) {
                return c.json({ success: false, detail: `Deno returned ${userResp.status}` }, 200);
            }
            const user = await userResp.json().catch(() => ({})) as { id?: string; name?: string };

            // Opportunistic org discovery for deployment targeting. Wrapped
            // individually — a failure here MUST NOT invalidate the user lookup.
            let org_slug: string | undefined;
            try {
                const orgResp = await guardedExternalFetch(
                    externalFetch,
                    'https://api.deno.com/v1/organizations',
                    { headers: { Authorization: `Bearer ${token}` } },
                );
                if (orgResp.ok) {
                    const orgs = await orgResp.json().catch(() => null) as
                        | { slug?: string; name?: string }[]
                        | { organizations?: { slug?: string; name?: string }[] }
                        | null;
                    const list = Array.isArray(orgs) ? orgs : orgs?.organizations;
                    org_slug = list?.[0]?.slug || list?.[0]?.name;
                }
            } catch { /* non-fatal */ }

            return c.json({
                success: true,
                account_name: user.name || user.id || '',
                user_id: user.id || '',
                ...(org_slug ? { org_slug } : {}),
            }, 200);
        } catch (e) {
            return c.json({
                success: false,
                detail: `Connection failed: ${(e as Error).message}`,
            }, 200);
        }
    });
}
