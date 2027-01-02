import {parsePendingAdministrator,installPendingAdministrator} from '../../../packages/backend/src/pending-administrator.js';
let receiptCompleted = false;
let nextReceiptCheck = 0;
import {providerOAuthClients,providerOAuthRelay,importProviderOAuth} from '@frontbase/backend';
import {createCloudBootstrap,bootstrapRuntimeProof,completeCloudBootstrap,closedBootstrapResponse} from './hosted-cloud.js';
import {formSecurityFromEnv} from './form-security-env.js';
import {createNativeCloudBootstrap} from './native-cloud.js';
import {audienceConditionUser} from '@frontbase/edge-core';
/**
 * Cloudflare Worker entry — the FULL CMS as ONE worker: the eSSR engine
 * (@frontbase/edge-core) + the login-gated admin console (@frontbase/backend),
 * over a pluggable state database (@frontbase/edge-infra runners, chosen by
 * ./state-db — D1 binding by default; APP_DB_* selects Turso/SQLite/D1-REST).
 *
 * CF-22: the community console SPA is served from console-dist/ (built and
 * staged from the in-repo @frontbase/console package by `pnpm console:build`).
 * The framework SPA is setup-only at
 * /setup, /console redirects to the console, and the legacy
 * /api/console surface is retired except for health and first-run setup.
 * The vendored GET / operation remains owned by the eSSR engine.
 *
 * Deploy secrets (wrangler secret put — never in wrangler.toml, never in git):
 *   SESSION_SECRET  (optional) HS256 key for the frontbase_session JWT cookie;
 *                   when absent a strong secret is generated on first boot and
 *                   persisted in the state DB (resolveSessionSecret) — set it
 *                   explicitly to override (rotation caveat applies)
 *   SETUP_TOKEN     (optional) enables the first-run /setup wizard
 *   SETUP_EXPIRES_AT (optional) ISO expiry for the deploy-generated setup link
 *   ADMIN_EMAIL     (optional) seed the first owner on first boot …
 *   ADMIN_PASSWORD  (optional) … idempotent — never reseeds, never resets
 *   ADMIN_ROLE      (optional) role for the seeded admin (default 'master_admin')
 */
import { Hono } from 'hono';
import { createEngine, directProvider, configureEngine } from '@frontbase/edge-core';
import type { PageEntry } from '@frontbase/edge-core';
import { cloudWorkspacePilot, teamAllows, createConsole, resolveCloudProject, createApiApp, createSupabaseCloudAuth, assertStripeKeyMode, migrateUp, seedOwner, UserStore, PagesStore, Phase2Store, SyncStore, enrichLayoutBindings, stripLayoutEnrichment, createSecretCipher, inspectTable, datasourceRunner, dialectOf, resolveDatasourceConfig, mergeAccountConfig, KeyValueStore, readProjectAsset, readProjectSettings, parseEnvServices, createSystemServiceResolver, envServiceDescriptor, ENV_CARD_LABELS, resolvePublishedPageForTenant, tenantHostState, scopePrincipalToHost, seedPlanCatalog, PLAN_CATALOG_TENANT, createTransactionalMail, createTeamMail, createAdminMfa, isLocalAdmin, type TransactionalEmailEnv, type CloudIdentityProvider, type EnrichableDatasource, type SchemaColumnSnapshot, type StoredProjectAsset, type EnvServices } from '@frontbase/backend';
import { createBuilderEngine } from '@frontbase/builder';
import { registerComponents } from '@frontbase/builder/registry';
import { s3StorageProvider, kvCache, createNativeR2Storage, NATIVE_R2_ACCESS_PATH, LEGACY_NATIVE_R2_ACCESS_PATH, type R2BucketBinding, type KVNamespaceBinding, type CacheProvider, type DbRunner, type StorageProvider, type StorageProviderFactory } from '@frontbase/edge-infra';
import { resolveStateDb, StateDbConfigError, type ResolvedStateDb } from './state-db.js';
import {currentLiveSchema,isInitializedLiveRequest} from './live-serving-startup.js';
import { resolveSessionSecret } from './session-secret.js';
import { tenantMiddleware, hostTenantOf, hostKindOf } from './tenancy.js';
import { manifest } from './manifest.js';
import { hideFrontbaseBranding, publishedLiveQuery,renderLiveLayoutPublication,datasourceAccountConfigFor,type SecretCipher } from '@frontbase/backend';
import {configuredMenuAudienceResolver} from '@frontbase/backend';
import {resolveAppMenuLayout,readPublicSiteName,teamPreview} from '@frontbase/backend';
import {projectSourceFrontendCopy,withFrontendEditor} from '@frontbase/backend';
import SW_BUNDLE from 'virtual:sw-bundle';
import CLIENT_BUNDLE from 'virtual:builder-client-bundle';
import CONSOLE_INDEX from './console-shell.js';

const SETUP_SPA_HTML = '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Frontbase Setup</title></head><body><div id="root"></div><script src="/frontbase-setup/spa.js"></script></body></html>';

import { inquiryTickets, purgeExpiredInquiries } from '@frontbase/backend';

/** Both host paths share the same owner-scoped adapters, audience checks and renderer. */
function liveServingOptions(runner:DbRunner,cipher:SecretCipher,externalFetch:typeof fetch,phase2For:(owner:string)=>Phase2Store){
    return {
        swBundle:SW_BUNDLE,frontendEditing:true,inquiry:inquiryTickets(cipher),
        host:{syncFor:(owner:string)=>new SyncStore(runner,owner,cipher),
            accountConfigFor:datasourceAccountConfigFor(phase2For,()=>new Date().toISOString()),externalFetch},
        resolveAudience:configuredMenuAudienceResolver(runner,cipher,externalFetch,Date.now,true),
    };
}

// Host config: there is no process.env on Workers — supply edition/env explicitly.
configureEngine({ edition: 'community', nodeEnv: 'production' });

type WorkspaceAI = NonNullable<Parameters<typeof createApiApp>[0]['workspaceAI']>;
export interface CmsEnv extends TransactionalEmailEnv {
    AI?: WorkspaceAI;
    FRONTBASE_WORKSPACE_PILOT?:string;
    FRONTBASE_SUPPORT_RECEIPT_KEY?:string;
    FRONTBASE_WORKSPACE_BROWSER?:string;
    FRONTBASE_WORKSPACE_DOCKER?:{fetch:(request:Request)=>Promise<Response>};
    DB: D1Database;
    FRONTBASE_KV?: KVNamespaceBinding;
    FRONTBASE_R2?: R2BucketBinding;
    FRONTBASE_NATIVE_QUEUE?: {send(body:unknown,options?:{contentType:'json'}):Promise<void>};
    FRONTBASE_DEPLOYMENT_MANIFEST?: string;
    /** Frontbase Cloud application-state PostgreSQL through Cloudflare Hyperdrive. */
    HYPERDRIVE?: { connectionString: string };
    ASSETS: { fetch(request: Request): Promise<Response> };
    FRONTBASE_OFFLINE_LISTS?: string;
    SESSION_SECRET?: string;
    SETUP_TOKEN?: string;
    SETUP_EXPIRES_AT?: string;
    FRONTBASE_OPEN_SETUP?: string;
    ADMIN_EMAIL?: string;
    ADMIN_PASSWORD?: string;
    ADMIN_ROLE?: string;
    STORAGE_ACCESS_KEY_ID?: string;
    STORAGE_SECRET_ACCESS_KEY?: string;
    STORAGE_ENDPOINT?: string;
    STORAGE_REGION?: string;
    // System services (dual wiring): parsed host-side via parseEnvServices and
    // injected as data — never read from process.env in library code. Adopted
    // is_default registry rows take precedence over these.
    FRONTBASE_CACHE?: string;
    FRONTBASE_QUEUE?: string;
    FRONTBASE_VECTOR?: string;
    FRONTBASE_EMBEDDING?: string;
    QSTASH_TOKEN?: string;
    BULLMQ_REDIS_URL?: string;
    FRONTBASE_CACHE_URL?: string;
    FRONTBASE_CACHE_TOKEN?: string;
    PUBLIC_URL?: string;
    FRONTBASE_QUEUE_CALLBACK_SECRET?: string;
    /** Exact operator opt-in for reviewed translation batches; absent means disabled. */
    FRONTBASE_TRANSLATION_EXECUTION_ENABLED?: string;
    // A-25 Phase 4 cloud mode (set via `wrangler deploy --var`, NEVER in the
    // committed wrangler.toml — a self-host reusing that file must not boot
    // cloud). Absent ⇒ self-host, byte-identical behavior.
    FRONTBASE_DEPLOYMENT_MODE?: string;
    /** Required when mode === 'cloud': the tenant zone (e.g. frontbase.dev). */
    FRONTBASE_BASE_DOMAIN?: string;
    /** Optional app-host label (default: app). Enables isolated staging app hosts. */
    FRONTBASE_APP_LABEL?: string;
    /**
     * Live-billing acknowledgment (`1`). A live STRIPE_SECRET_KEY refuses to
     * boot billing without it — real customers, real charges must be a
     * deliberate operator act, not a leftover key.
     */
    FRONTBASE_STRIPE_LIVE_MODE?: string;
    SUPABASE_URL?: string;
    SUPABASE_ANON_KEY?: string;
    SUPABASE_SERVICE_ROLE_KEY?: string;
    STRIPE_SECRET_KEY?: string;
    STRIPE_WEBHOOK_SECRET?: string;
    STRIPE_BASIC_PRICE_ID?: string;
    STRIPE_PRO_PRICE_ID?: string;
    /** Optional: enables email delivery of password-reset links (Resend). */
    FRONTBASE_PUBLIC_ORIGIN?: string;
    FRONTBASE_AGENT_CONTROL_PLANE?: string;
    FRONTBASE_AGENT_CONTROL_PLANE_KEY?: string;
    FRONTBASE_FORM_SCANNER_URL?: string;
    FRONTBASE_FORM_SCANNER_TOKEN?: string;
    FRONTBASE_FORM_TURNSTILE_SITE_KEY?: string;
    FRONTBASE_FORM_TURNSTILE_SECRET?: string;
}

/** Only an explicit operator value enables reviewed translation dispatch. */
export const readTranslationExecutionEnabled=(value:unknown):boolean=>value==='1';

export interface CmsEngineOptions {
    offlineLists?: string;
    translationExecutionEnabled?: boolean;
    runner: DbRunner;
    /** SESSION_SECRET from the environment. Optional since the one-click
     * deploys: when unset the engine generates a strong secret on first boot
     * and persists it in the state DB (resolveSessionSecret), so every
     * isolate agrees. An explicit env value always wins. */
    sessionSecret?: string;
    formSecurity?: Parameters<typeof createApiApp>[0]['formSecurity'];
    setupToken?: string;
    setupExpiresAt?: string;
    openSetup?: boolean;
    admin?: { email?: string; password?: string; role?: string };
    now?: () => string;
    /** F3b: background dispatcher. */
    dispatcher?: (work: () => Promise<void>) => void;
    /** Wrangler Static Assets binding. Omitted by the in-process smoke. */
    assets?: { fetch(request: Request): Promise<Response> };
    storageProvider?: StorageProvider;
    storageProviderFor?: StorageProviderFactory;
    r2Binding?: R2BucketBinding;
    deploymentManifest?: unknown;
    /** Identity of the host this engine runs on (edge-engines system card).
     *  Defaults to the Cloudflare worker; the Node entry passes its own. */
    workspaceAI?: WorkspaceAI;
    supportReceiptKey?:string;
    cloudWorkspace?:Parameters<typeof createApiApp>[0]['cloudWorkspace'];
    workspaceModelFetch?: Parameters<typeof createApiApp>[0]['workspaceModelFetch'];
    visitorModelFetch?: Parameters<typeof createApiApp>[0]['visitorModelFetch'];
    agentControlPlane?: Parameters<typeof createApiApp>[0]['agentControlPlane'];
    hostedFrontAgentModel?: string;
    systemBindingNames?: string[];
    systemEdge?: { provider: string; name?: string; db?: string | null; cache?: string | null; queue?: string | null };
    /** Platform truth for the Edge Resources tabs (database/cache/queue/vector
     *  system cards). Defaults to the Cloudflare worker's reality: only D1 is
     *  bound — async execution is waitUntil + the D1 executions ledger, so the
     *  cache/queue/vector tabs render their honest empty states. The Node entry
     *  overrides with its local SQLite truth. */
    systemResources?: {
        database?: { provider: string; name: string; url?: string | null } | null;
        cache?: { provider: string; name: string; url?: string | null } | null;
        queue?: { provider: string; name: string; url?: string | null } | null;
        vector?: { provider: string; name: string; url?: string | null } | null;
    };
    /** Host-parsed service env (FRONTBASE_* JSON + legacy vars → parseEnvServices).
     *  Drives the enrich-caches resolver and the env-derived system cards; a
     *  tenant's adopted is_default row still wins at resolve time. */
    envServices?: EnvServices;
    nativeCache?: CacheProvider;
    /** Provider HTTP seam for the API surface (guarded where tenant-controlled).
     *  Production hosts use the platform default (globalThis.fetch); the smoke
     *  injects a deterministic double — the documented escape hatch on
     *  guardedExternalFetch, which still validates every URL it wraps. */
    externalFetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    /** A-25 Phase 4 cloud mode. Absent ⇒ self-host (byte-identical behavior).
     *  When set, the worker resolves tenants from the Host header, confines
     *  admin surfaces to the app host, 404s unregistered slugs, seeds the
     *  global plan catalog, and skips the self-host `_root` homepage seed. */
    cloud?: { baseDomain: string; appLabel?: string };
    projectHosting?: Parameters<typeof createApiApp>[0]['projectHosting'];
    /** Cloud customer identity/password authority. */
    cloudAuth?: CloudIdentityProvider;
    billing?: { secretKey: string; webhookSecret: string; baseDomain: string; priceIds?: { basic?: string; pro?: string } };
    /** Resend credentials for password-reset email. Absent ⇒ reset delivery
     *  stays host-injected-capable but silent (non-enumerating response). */
    mailEnv?: TransactionalEmailEnv;
    resend?: { apiKey: string; from?: string };
    /** Explicit self-host origin for reset links; never inferred from an inbound header. */
    publicOrigin?: string;
    localTools?: (request:Request)=>Promise<Response>;
    providerOAuthEnv?: Record<string,unknown>;
}

/**
 * Assemble the full CMS engine. The routing order is:
 *   1. /api/auth/login, /api/auth/logout, /api/auth/signup, etc. (UNAUTHENTICATED compat)
 *   2. /api/* — the 334-operation community-compatible surface
 *      → behind defaultDenyAuth (except documented unauth auth/callback routes)
 *   3. /frontbase-admin assets + shell (Static Assets binding in production;
 *      validated inline fallback in the Node smoke)
 *   4. /console → 301 to /frontbase-admin (continuity redirect)
 *   5. /setup — first-run setup-only SPA
 *   6. Engine catch-all (published pages, /sw.js)
 */
export async function createCmsEngine(opts: CmsEngineOptions): Promise<Hono> {
    const now = opts.now ?? (() => new Date().toISOString());
    // Cloud mode is computed once at engine creation: every tenancy decision
    // below (homepage seed, enrichment order, principal scoping, host routing)
    // branches on this + the base domain. No per-request env reads.
    const cloud = opts.cloud
        ? { baseDomain: opts.cloud.baseDomain, appLabel: opts.cloud.appLabel ?? 'app' }
        : null;
    await migrateUp(opts.runner, now);
    // The session secret every consumer below shares (console sessions, the
    // at-rest cipher, JWT verify). env wins; one-click deploys without one
    // generate + persist on this first boot (see resolveSessionSecret).
    const sessionSecret = await resolveSessionSecret(opts.runner, opts.sessionSecret);
    if(typeof opts.providerOAuthEnv?.FRONTBASE_ADMINISTRATOR_HANDOFF==='string') {
        const cipher=await createSecretCipher(sessionSecret);
        const value=opts.providerOAuthEnv.FRONTBASE_ADMINISTRATOR_HANDOFF;
        if(!cipher.isEncrypted(value))throw Error('pending_administrator_invalid');
        const installationId=opts.providerOAuthEnv.FRONTBASE_INSTALLATION_ID;
        if(typeof installationId!=='string')throw Error('pending_administrator_invalid');
        const pending=parsePendingAdministrator(JSON.parse(await cipher.decrypt(value)),installationId);
        await installPendingAdministrator(opts.runner,pending,now());
    }
    if(typeof opts.providerOAuthEnv?.FRONTBASE_OAUTH_CONNECTIONS==='string')await importProviderOAuth(opts.runner,await createSecretCipher(sessionSecret),'_root',opts.providerOAuthEnv.FRONTBASE_OAUTH_CONNECTIONS);
    if (cloud) {
        // Cloud boot: seed the global plan catalog ('_global' rows, idempotent —
        // a re-boot never resets an operator-tuned plan). NEVER in MIGRATIONS:
        // a migration-seeded catalog would change self-host semantics (the
        // plan-limits contract is "no plan ⇒ unlimited").
        const seeded = await seedPlanCatalog(opts.runner, now());
        if (seeded.length) console.log(`[cf-full] cloud: seeded plan catalog: ${seeded.join(', ')}`);
    } else {
        // Fresh-deploy homepage template: a real, editable page that is live at
        // '/' (is_homepage=1, is_published=1). Idempotent — only seeds when no
        // homepage exists, so the user can edit/delete/replace it freely.
        // SKIPPED in cloud: tenants get their own homepage at signup; the
        // operator's `_root` marketing homepage is a self-host concept.
        await new PagesStore(opts.runner, '_root').ensureHomepage(now());
    }
    if (opts.admin?.email && opts.admin?.password) {
        const role = opts.admin.role ?? 'master_admin';
        const tenantSlug = role === 'master_admin' ? '_root' : '_default';
        await seedOwner(new UserStore(opts.runner, tenantSlug), {
            email: opts.admin.email,
            password: opts.admin.password,
            now: now(),
            role,
            tenantSlug,
        });
    }
    const nativeStorage=opts.r2Binding && !opts.storageProvider ? createNativeR2Storage(opts.r2Binding,sessionSecret) : undefined;
    const needsSetup = async () =>
        (await new UserStore(opts.runner, '_default').countUsers()) === 0
        && (await new UserStore(opts.runner, '_root').countUsers()) === 0;

    // CF-22 Work C: retain health + first-run setup, explicitly retire every
    // other /api/console/* route with 410 Gone.
    const consoleApp = await createConsole({
        externalFetch: opts.externalFetch,
        makeRunner: () => opts.runner,
        sessionSecret,
        setupToken: opts.setupToken,
        setupExpiresAt: opts.setupExpiresAt,
        openSetup: opts.openSetup,
        seedRole: opts.admin?.role ?? 'master_admin',
        now,
        dispatcher: opts.dispatcher,
        retireLegacyApi: true,
        storageProvider: opts.storageProvider,
    });

    // Binding enrichment — shared by
    // three surfaces: the eSSR published-page serve path (engine enrichLayout),
    // the /api/pages reads (admin SPA data preview), and the builder
    // canvas loadPage. Datasource lists are TTL-cached (5s per tenant): the
    // enrich path runs on every page view / canvas load, and the pages-list
    // route enriches N layouts per request — without the cache each call
    // re-queries the datasource table.
    const enrichCipher = await createSecretCipher(sessionSecret);
    // The worker's OWN system-service resolver for these caches (separate from
    // the API app's instance — the multi-store idiom this file already
    // uses). Resolves adopted is_default row > env > memory per tenant; memory
    // fallback keeps the 5s/30s caches working with zero configuration.
    const enrichPhase2Stores = new Map<string, Phase2Store>();
    const enrichPhase2For = (t: string): Phase2Store => {
        let s = enrichPhase2Stores.get(t);
        if (!s) { s = new Phase2Store(opts.runner, t, enrichCipher); enrichPhase2Stores.set(t, s); }
        return s;
    };
    const enrichResolver = createSystemServiceResolver({
        phase2For: enrichPhase2For,
        env: opts.envServices ?? {},
        nativeCache: opts.nativeCache,
        externalFetch: opts.externalFetch ?? ((input, init) => globalThis.fetch(input, init)),
        log: (msg) => console.warn(msg),
    });
    const datasourcesFor = async (tenant: string): Promise<EnrichableDatasource[]> => {
        const cache = await enrichResolver.cacheFor(tenant);
        const hit = await cache.get('enrich:datasources');
        if (Array.isArray(hit)) return hit;
        let list: EnrichableDatasource[] = [];
        // Caller's tenant first; community single-tenant fallbacks preserve
        // the original engine behavior ('_root' then '_default'). CLOUD: the
        // host tenant ONLY — falling back to `_root` would enrich a tenant
        // page with the operator's datasources (cross-tenant leak; the caches
        // are already tenant-keyed, the ORDER was the leak).
        const order = cloud
            ? [tenant]
            : tenant === '_root' ? [tenant, '_default'] : [tenant, '_root', '_default'];
        for (const t of order) {
            try {
                list = await new SyncStore(opts.runner, t, enrichCipher).listDatasources();
            } catch { list = []; }
            if (list.length > 0) break;
        }
        await cache.setex('enrich:datasources', 5, JSON.stringify(list));
        return list;
    };
    // Schema snapshots for the Form/InfoList `binding.columns` bake. Their edge
    // hooks have no schema endpoint to call — empty columns render "No schema
    // available for '<table>'. Try re-publishing" — so serve-time enrichment
    // bakes the column list alongside the dataRequest. Cached 30s per
    // datasource+table, wrapped `{ok:true, snapshot}` so a cached failed lookup
    // (null snapshot) is distinguishable from a miss (don't retry every request).
    const schemaSnapshotsFor = async (
        tenant: string,
        layout: unknown,
        datasources: EnrichableDatasource[],
    ): Promise<Map<string, SchemaColumnSnapshot[]> | undefined> => {
        // Collect (dataSourceId, tableName) pairs from Form/InfoList bindings
        // that don't already carry a columns snapshot.
        const needed = new Set<string>();
        const scan = (node: unknown): void => {
            if (Array.isArray(node)) { node.forEach(scan); return; }
            if (!node || typeof node !== 'object') return;
            const comp = node as Record<string, unknown>;
            if (comp.type === 'Form' || comp.type === 'InfoList') {
                const props = comp.props as Record<string, unknown> | undefined;
                const b = (comp.binding ?? props?.binding) as Record<string, unknown> | undefined;
                if (b && typeof b === 'object') {
                    const dsId = [b.dataSourceId, b.datasourceId, b.datasource_id].find((v) => typeof v === 'string' && v) as string | undefined;
                    const table = [b.tableName, b.table_name].find((v) => typeof v === 'string' && v) as string | undefined;
                    const hasColumns = Array.isArray(b.columns) && b.columns.length > 0;
                    if (dsId && table && !hasColumns) needed.add(`${dsId}::${table}`);
                }
            }
            for (const value of Object.values(comp)) {
                if (value && typeof value === 'object') scan(value);
            }
        };
        scan(layout);
        if (needed.size === 0) return undefined;
        const cache = await enrichResolver.cacheFor(tenant);
        const out = new Map<string, SchemaColumnSnapshot[]>();
        const byId = new Map(datasources.map((d) => [d.id, d]));
        for (const key of needed) {
            const cacheKey = `enrich:schema:${key}`;
            const wrapped = await cache.get(cacheKey) as { ok?: boolean; snapshot?: SchemaColumnSnapshot[] | null } | null | undefined;
            if (wrapped && wrapped.ok === true) {
                if (wrapped.snapshot) out.set(key, wrapped.snapshot);
                continue;
            }
            const [dsId, table] = key.split('::');
            const ds = byId.get(dsId);
            let snapshot: SchemaColumnSnapshot[] | null = null;
            if (ds) {
                try {
                    // Same credential hydration the API data routes use:
                    // account-backed datasources keep their secrets on the edge
                    // resource (connected account) row — merge them back via
                    // getEdgeResourceConfig, exactly like app.ts's
                    // accountConfigFor for registerDataExecuteRoute.
                    const merged = await mergeAccountConfig(
                        (t, accountId) => enrichPhase2For(t).getEdgeResourceConfig(accountId),
                        (input, init) => globalThis.fetch(input, init),
                        tenant, ds.kind, ds.config ?? {},
                    ).catch(() => ds.config ?? {});
                    const runner = datasourceRunner(ds.kind, resolveDatasourceConfig(ds.kind, merged));
                    snapshot = (await inspectTable(runner, dialectOf(ds.kind), table)).columns;
                } catch { snapshot = null; }
            }
            await cache.setex(cacheKey, 30, JSON.stringify({ ok: true, snapshot }));
            if (snapshot) out.set(key, snapshot);
        }
        return out;
    };
    const enrichWithDatasources = async (tenant: string, layout: unknown): Promise<unknown> => {
        try {
            const datasources = await datasourcesFor(tenant);
            return enrichLayoutBindings(layout, datasources, await schemaSnapshotsFor(tenant, layout, datasources));
        } catch {
            return layout; // best-effort — serve un-enriched
        }
    };
    // Canvas render path: normalize (strip any baked enrichment — the console's
    // client state may carry a dataRequest for a table the user has since
    // changed) then re-enrich from the CURRENT binding. This is what makes a
    // freshly dropped component on an unsaved page fetch data: its binding has
    // never been through storage, so enrichment happens here, at render time.
    // Keep each canvas request bound to the scope validated in builderAuthGate.
    const canvasScopes = new WeakMap<Request,string>();
    const canvasTenant = (request:Request) => {
        if (!cloud) return '_root';
        const tenant=canvasScopes.get(request);
        if (!tenant) throw Error('builder_scope_required');
        return tenant;
    };
    const enrichForCanvas = async (layout: any,request:Request): Promise<any> =>
        await enrichWithDatasources(canvasTenant(request), stripLayoutEnrichment(layout)) as any;

    // A-25: the tenancy fact for one request — the HOST TENANT label, or
    // undefined for every other host kind. Cloud-only: self-host passes
    // undefined everywhere and keeps today's behavior byte-identical. Defined
    // before the API app because the anonymous data plane consumes it too.
    const hostTenantFor = (req?: Request): string | undefined =>
        cloud && req ? hostTenantOf(req, cloud.baseDomain, cloud.appLabel) : undefined;

    // CF-22 P3: the /api/* surface (the host negotiates GET /).
    // Sits BEFORE the engine catch-all so /api/auth/login, /api/pages/, etc.
    // are served by the framework, not shadowed by the eSSR proxy.
    // The session resolver is created ONCE and shared: the API app, the
    // builder gate, and the engine overrides all resolve the SAME way.
    // CLOUD: every consumer wraps it with scopePrincipalToHost (correction 2)
    // — a session belonging to another tenant's member is anonymous here.
    // Self-host: the raw resolver, byte-identical.
    const baseUrl = cloud ? 'https://app.' + cloud.baseDomain : opts.publicOrigin;
    const teamOrigin = opts.mailEnv?.FRONTBASE_TEAM_ORIGIN ?? opts.publicOrigin;
    const accountMail = baseUrl ? createTransactionalMail(opts.mailEnv ?? {
        RESEND_API_KEY: opts.resend?.apiKey,
        RESEND_FROM: opts.resend?.from,
    }, {
        baseUrl,
        adminPath: cloud ? '/admin/reset-password' : '/frontbase-admin/reset-password',
    },opts.externalFetch) : {};
    const mfa = !cloud && opts.publicOrigin ? createAdminMfa(opts.runner,enrichCipher,now) : undefined;
    const requireMfa = !!mfa && (await opts.runner.query(
        "SELECT value FROM settings WHERE tenant_slug='_root' AND key='administrator_mfa_new_install'"
    ))[0]?.value === 'true';
    if (requireMfa && !mfa?.available) throw Error('administrator_mfa_requires_atomic_state');
    const resolveSession = (await import('@frontbase/edge-infra')).createResolvePrincipal({
        jwtSecret:sessionSecret,
        jwtCookie:'frontbase_session',
    });
    const recoveryPaths = new Set(['/api/auth/me','/api/auth/me/','/api/account/authenticator/']);
    const enrollPaths = new Set(['/api/account/authenticator/options/','/api/account/authenticator/confirm/',
        '/api/account/authenticator/mail/','/api/account/authenticator/mail/confirm/']);
    const rawResolvePrincipal: typeof resolveSession = async req => {
        const principal = await resolveSession(req);
        const identity = principal.user as {id?:string;sub?:string;role?:string;session_version?:number}|null;
        const id = identity?.id ?? identity?.sub;
        if (!id || !principal.tenant) return principal;
        if (await new UserStore(opts.runner,principal.tenant).currentSessionVersion(id, identity?.role) !== Number(identity?.session_version ?? 0)) return {user:null,tenant:undefined};
        if (!cloud && !teamAllows(identity?.role,req.method,new URL(req.url).pathname)) return {user:null,tenant:undefined};
        if (!requireMfa || !identity?.role || !isLocalAdmin(identity.role)) return principal;
        const path = new URL(req.url).pathname;
        if (!((req.method === 'GET' && recoveryPaths.has(path)) || (req.method === 'POST' && enrollPaths.has(path)))
            && !await mfa!.setupComplete(principal.tenant,id,Boolean(accountMail.accountMail?.verifyRecoveryAddress))) return {user:null,tenant:undefined};
        return principal;
    };
    const scopedResolvePrincipal = cloud
        ? async (req: Request) => scopePrincipalToHost(await rawResolvePrincipal(req),hostTenantFor(req))
        : rawResolvePrincipal;
    const apiApp = await createApiApp({
        offlineLists:cloud ? undefined : opts.offlineLists,
        marketplace: {
            local:cloud ? undefined : opts.localTools,
            registryKey:cloud && typeof opts.providerOAuthEnv?.FRONTBASE_MARKETPLACE_KEY==='string'
                ? opts.providerOAuthEnv.FRONTBASE_MARKETPLACE_KEY : undefined,
        },
        mcpEdgeCatalog: opts.providerOAuthEnv?.FRONTBASE_MCP_EDGE_CATALOG,
        adminPasskeyOrigin: opts.publicOrigin,
        teamOrigin,
        teamMail: cloud ? undefined : createTeamMail(opts.mailEnv ?? {}, teamOrigin, opts.externalFetch),
        adminMfa:mfa,
        requireAdminMfa:requireMfa,
        resolvePrincipalChecksSessionVersion:true,
        dashboardOrigins:typeof opts.providerOAuthEnv?.FRONTBASE_OAUTH_DASHBOARD_ORIGINS==='string'
            ?opts.providerOAuthEnv.FRONTBASE_OAUTH_DASHBOARD_ORIGINS.split(',').map(x=>x.trim()).filter(Boolean):[],
        googleReporting:{
            origin:typeof opts.providerOAuthEnv?.FRONTBASE_GOOGLE_REPORT_ORIGIN==='string'
                ? opts.providerOAuthEnv.FRONTBASE_GOOGLE_REPORT_ORIGIN : (opts.publicOrigin??''),
            relayOrigin:opts.providerOAuthEnv?.FRONTBASE_GOOGLE_REPORT_RELAY_URL,
            receiverSecret:opts.providerOAuthEnv?.FRONTBASE_GOOGLE_REPORT_RECEIVER_SECRET,
            client:opts.providerOAuthEnv?.FRONTBASE_GOOGLE_REPORT_CLIENT_ID,
            secret:opts.providerOAuthEnv?.FRONTBASE_GOOGLE_REPORT_CLIENT_SECRET,
        },
        ...(opts.publicOrigin?{providerOAuth:{
            origin:opts.publicOrigin, clients:providerOAuthClients(opts.providerOAuthEnv??{},opts.publicOrigin),
            relay:providerOAuthRelay(opts.providerOAuthEnv??{},opts.publicOrigin),
        }}:{}),
        makeRunner: () => opts.runner,
        translationExecutionEnabled: opts.translationExecutionEnabled===true,
        resolvePrincipal: scopedResolvePrincipal as (req: Request) => Promise<any>,
        sessionSecret,
        formSecurity:opts.formSecurity,
        userStoreFor: (t: string) => new UserStore(opts.runner, t),
        now,
        storageProvider: opts.storageProvider,
        storageProviderFor: opts.storageProviderFor ?? nativeStorage?.providerFor,
        // CLOUD: anonymous public-data calls resolve to the request's host
        // tenant (a published Form/InfoList reads ITS tenant's datasources).
        // Self-host: omitted ⇒ the `_root` fallback, byte-identical.
        ...(cloud ? { requestTenant: async (req: Request) => hostTenantFor(req) } : {}),
        // CLOUD: the app-host PlansManager edits the `_global` catalog — the
        // rows `tenants.plan` enforcement resolves against (A-25 WA5) — not
        // the operator tenant's own plan rows. Self-host: omitted ⇒ identity.
        ...(cloud ? { adminPlansTenant: () => PLAN_CATALOG_TENANT } : {}),
        // The system edge is THIS process. The default describes the Cloudflare
        // worker (bound D1); the Node/Docker entry overrides via opts.systemEdge
        // so self-hosts don't report "Cloudflare D1" they don't have.
        workspaceAI: opts.workspaceAI,
        supportReceiptKey: opts.supportReceiptKey,
        cloudWorkspace: opts.cloudWorkspace,
        workspaceModelFetch: opts.workspaceModelFetch,
        visitorModelFetch: opts.visitorModelFetch,
        agentControlPlane: opts.agentControlPlane,
        hostedFrontAgentModel: opts.hostedFrontAgentModel,
        systemEdge: { ...(opts.systemEdge ?? {provider:'cloudflare',name:'Local Edge',db:'Cloudflare D1'}), bindingNames:opts.systemBindingNames },
        // Resource-tab truth for the same reason: this worker binds only D1 —
        // no KV/Queues/Vectorize — so the database tab gets a system card and
        // the other three render env-derived cards when FRONTBASE_* wiring
        // declares them (absent → null → honest empty state).
        systemResources: opts.systemResources ?? {
            database: { provider: 'cloudflare', name: 'Cloudflare D1', url: 'd1://system-d1' },
            cache: envServiceDescriptor(opts.envServices?.cache, ENV_CARD_LABELS.cache),
            queue: envServiceDescriptor(opts.envServices?.queue, ENV_CARD_LABELS.queue),
            vector: envServiceDescriptor(opts.envServices?.vector, ENV_CARD_LABELS.vector),
        },
        // Dual wiring: the parsed service env. Adopted is_default registry rows
        // still take precedence at resolve time; this is the deploy-time floor.
        envServices: opts.envServices,
        nativeCache: opts.nativeCache,
        deploymentManifest: opts.deploymentManifest,
        // Email intake secret (DEC-105): the kernel's /channels/email/inbound
        // webhook presents it as x-internal-secret. Unset → the endpoint 401s.
        emailInboundSecret: opts.envServices?.emailInboundSecret,
        // Host fetch seam — the smoke routes its local embedding mock through
        // here; production omits it and gets globalThis.fetch.
        externalFetch: opts.externalFetch,
        // Enrich console page reads so the admin SPA / builder surfaces hold a
        // dataRequest the hydration runtime can execute (canvas data preview).
        // Save paths strip it in PagesStore before persisting.
        enrichPageLayout: (tenant, layout) => enrichWithDatasources(tenant, layout),
        // The binding and schema walkers handle arrays. Resolve shared
        // datasource metadata once per Cloud page list, within the caller's scope.
        enrichPageLayouts: cloud ? async (tenant, layouts) =>
            await enrichWithDatasources(tenant, layouts) as unknown[] : undefined,
        // A-25 cloud: self-serve signup + slug checks live on the app host only,
        // and password-reset mail flows through Resend when the operator set a
        // key (absent ⇒ delivery stays silent; the response is non-enumerating
        // either way). Failures are swallowed inside the route.
        ...(cloud ? { cloudMode: true, projectHosting: opts.projectHosting, publishingDomain:cloud.baseDomain==='frontbase.dev'?'frontbase.app':undefined } : {}),
        ...(cloud && opts.cloudAuth ? { cloudAuth: opts.cloudAuth } : {}),
        ...(cloud && opts.billing ? { billing: opts.billing } : {}),
        ...accountMail,
    });

    // Phase 1: Wire the framework eSSR BuilderEngine as the real builder canvas.
    // The builder uses PagesStore for persistence and is mounted behind auth.
    const canvasPages = (request:Request) => new PagesStore(opts.runner, canvasTenant(request));
    await registerComponents(); // Populate the component registry
    const resolvePrincipal = rawResolvePrincipal;
    // Wire the visitor session resolver into the eSSR engine so private-page
    // gating decides the SAME way the /api surface and the builder gate
    // do: a valid frontbase_session JWT → authenticated user; otherwise anonymous (and
    // a private page is served behind the auth overlay). configureEngine RESETS
    // to defaults on each call (its documented contract), so the edition/env
    // values are re-stated here alongside resolvePrincipal in ONE call — this
    // replaces the module-load `configureEngine({ edition, nodeEnv })`.
    // Branding seam: resolveFaviconUrl feeds the published-page <link rel=icon>
    // and the Navbar project-logo injection (navbarFavicon.ts). It reads the
    // console's project settings — faviconUrl set via POST /api/project/assets/upload/
    // — falling back to the framework icon. Same single-tenant fallback order as
    // datasource enrichment: the API serves branding globally (disk), so
    // '_root' then '_default' approximates one namespace across the KV's rows.
    const engineOverrides = {
        edition: 'community' as const,
        nodeEnv: 'production',
        // CLOUD (correction 2): a principal whose tenant ≠ the host tenant is
        // stripped of its user identity. Login is a cross-tenant email scan, so
        // tenant A's member authenticates fine on tenant B's host — without the
        // scoping their cookie would satisfy B's private-page gate (edge-core
        // gates on principal.user truthiness) and thread A's tenant into data
        // queries. Self-host: the raw resolver, unchanged.
        resolvePrincipal: scopedResolvePrincipal,
        resolveFaviconUrl: async (req?: Request): Promise<string> => {
            // CLOUD: the host tenant's own branding first; the operator's
            // `_root`/`_default` only for non-tenant hosts (app/foreign).
            // Self-host: unchanged `_root`-then-`_default` order.
            const tenants = cloud
                ? [hostTenantFor(req) ?? '_root', '_default']
                : ['_root', '_default'];
            let settings: Record<string, unknown> = {};
            for (const tenant of tenants) {
                settings = await readProjectSettings(opts.runner, tenant);
                if (Object.keys(settings).length) break;
            }
            const url = settings.faviconUrl;
            return typeof url === 'string' && url ? url : '/static/icon.png';
        },
    };
    configureEngine(engineOverrides);
    // Auth gate for every builder route: no session → 302 to /frontbase-admin
    // (with a return URL). Passed INTO createBuilderEngine via `authMiddleware` so
    // it is registered as the FIRST handler — Hono dispatches in registration
    // order, so a gate added after the routes (or via a parent app.use that
    // doesn't cascade onto mounted sub-apps) never runs before them.
    const builderAuthGate = async (c: any, next: any) => {
        const principal = await scopedResolvePrincipal(c.req.raw);
        // resolvePrincipal returns { user: null } (a truthy OBJECT) when there is
        // no credential — NOT null. Checking `!principal` therefore never redirects
        // (the builder was unprotected from d78b292 until this fix; the routing 404
        // masked it). Check the USER: no authenticated user → 302 to login.
        if (!principal?.user) {
            const returnUrl = encodeURIComponent(c.req.url);
            return c.redirect(`/frontbase-admin?returnUrl=${returnUrl}`, 302);
        }
        if (cloud) {
            const scope=await resolveCloudProject(opts.runner,principal,c.req.header('X-Project-Id'));
            if (!scope) return c.json({detail:'Resource not found'},404);
            if (scope.role==='viewer' && c.req.path.endsWith('/api/components')) return c.json({detail:'Read-only project access'},403);
            canvasScopes.set(c.req.raw,scope.namespace);
            c.header('Cache-Control','private, no-store');
        }
        return next();
    };
    const builderApp = createBuilderEngine({
        loadPage: async (pageId: string, request) => {
            const row = await canvasPages(request).get(pageId);
            if (!row) return null;
            let layout: unknown;
            try { layout = JSON.parse(row.layout_data); } catch { layout = { content: [], root: {} }; }
            // Raw authored layout — the render sites enrich via enrichLayout
            // below (covers freshly dropped, never-saved components too).
            return { id: row.id, layout: layout as any };
        },
        savePage: async (pageId: string, layoutData, request) => {
            await canvasPages(request).update(pageId, { layoutData }, now());
        },
        autoSave: false, // No auto-save for now
        authMiddleware: builderAuthGate,
        // Show live data in the canvas. Applied at every render site, including
        // reRender — the console's live-edit path for UNSAVED layouts. Enriched
        // layouts saved through savePage are stripped by PagesStore first, so
        // nothing baked ever lands in storage.
        enrichLayout: enrichForCanvas,
        // Point the canvas template at the inlined editing client (built by
        // build.mjs as virtual:builder-client-bundle), served below at
        // /builder/client.js. Without this, the template's <script> 404s, the
        // editing client never runs, and the tree/property panels never build.
        clientBundle: '/builder/client.js',
    });
    // Serve the editing client IIFE. Same-origin <script src> from the authed
    // /builder/edit page carries the session cookie, so builderAuthGate passes.
    builderApp.get('/client.js', () =>
        new Response(CLIENT_BUNDLE, {
            status: 200,
            headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' },
        }),
    );

    // Only explicitly public CMS pages can be prepared for offline use.
    // Live publications, demo fallbacks and private previews never enter this set.
    const publicDocuments = new WeakSet<Request>();
    const engine = createEngine({
        hideBranding: cloud ? undefined : () => hideFrontbaseBranding(opts.runner, enrichCipher),
        manifest,
        data: directProvider(manifest),
        environment: 'edge',
        swBundle: SW_BUNDLE,
        console: consoleApp,
        resolveConditionUser: async req=>{
            const page=await resolvePublishedPageForTenant(opts.runner,hostTenantFor(req)??'_root',new URL(req.url).pathname,cloud?{}:{crossTenantFallback:true});
            return page?.owner?audienceConditionUser(await configuredMenuAudienceResolver(opts.runner,enrichCipher,opts.externalFetch??globalThis.fetch,Date.now,true)(page.owner,req)):null;
        },
        // Serve published Builder pages (dynamic-first — they override the baked
        // demo). '/' → the homepage (is_homepage=1); '/<slug>' → by slug. Only
        // published, non-deleted pages. The SELECT moved into the framework
        // (tenancy/serving.ts) so RULE 8 can mutate the tenant_slug predicate.
        // CLOUD: the HOST TENANT only — no cross-tenant read ever runs (a
        // tenant host serves that tenant; the app host serves no site; foreign
        // hosts serve the operator's `_root`). Self-host: `_root` +
        // crossTenantFallback = today's community single-tenant read.
        resolvePublishedPage: async (path, req) => {
            // CLOUD, non-tenant hosts: no site renders. The app host is the
            // console; apex/reserved never reach here (middleware 404/302);
            // FOREIGN hosts (canonical *.workers.dev origin) keep the
            // operator's `_root` site so the canonical origin stays useful.
            let tenant = hostTenantFor(req);
            if (cloud) {
                if (!tenant) {
                    const kind = req ? hostKindOf(req, cloud.baseDomain, cloud.appLabel) : 'foreign';
                    if (kind !== 'foreign') return null;
                }
                tenant = tenant ?? '_root';
            }
            const page = await resolvePublishedPageForTenant(
                opts.runner,
                tenant ?? '_root',
                path,
                cloud ? {publishedOnly:tenant!=='_root'} : { crossTenantFallback: true },
            );
            if (!page) return null;
            if (req && page.isPublic === true && page.owner === (tenant ?? '_root')
                && !page.primaryAuthForm && !(page.layout as {root?:{appMenus?:unknown}}).root?.appMenus) {
                publicDocuments.add(req);
            }
            let pageLayout=page.layout;
            if((pageLayout as {root?:{appMenus?:unknown}})?.root?.appMenus!==undefined){
                if(!req||!page.pageId||!page.owner)throw Error('menu_reference_invalid');
                const audience=await configuredMenuAudienceResolver(opts.runner,enrichCipher,opts.externalFetch??globalThis.fetch)(page.owner,req);
                const siteName=await readPublicSiteName(opts.runner,page.owner);
                pageLayout=await resolveAppMenuLayout(opts.runner,page.owner,pageLayout as import('@frontbase/edge-core').PageLayoutData,path,audience,String(siteName),page.pageId);
            }
            if(page.owner&&page.pageId)pageLayout=(await projectSourceFrontendCopy(opts.runner,page.owner,page.pageId,pageLayout as import('@frontbase/edge-core').PageLayoutData)).layout;
            return {
                title: page.title,
                slug: page.slug,
                description: page.description,
                layout: pageLayout as PageEntry['layout'],
                ...(page.isPublic !== undefined ? { isPublic: page.isPublic } : {}),
                ...(page.primaryAuthForm ? { _primaryAuthForm: page.primaryAuthForm as PageEntry['_primaryAuthForm'] } : {}),
            };
        },
        // Serve-time binding enrichment
        // sets binding.dataRequest so client hydration has a
        // request to execute). Attaches proxy-strategy dataRequests — only
        // datasourceId is baked into the page; credentials resolve server-side
        // at /api/data/execute. Shared helper (TTL-cached datasource list).
        // CLOUD: enriches from the HOST TENANT's datasources only.
        enrichLayout: (layout, req) => enrichWithDatasources(hostTenantFor(req) ?? '_root', layout),
    });

    const liveDocuments = new WeakSet<Request>();
    const app = new Hono();
    app.use('*', async (c, next) => {
        await next();
        const request = c.req.raw;
        // Only Cloud owns /admin. Keep its console and frames free of public editing scripts.
        if (cloud && /^\/admin(?:\/|$)/.test(c.req.path)) return;
        const eligible = publicDocuments.has(request) && !liveDocuments.has(request) && request.method === 'GET'
            && c.res.status === 200 && c.res.headers.get('Content-Type')?.startsWith('text/html')
            && !c.res.headers.has('Set-Cookie') && !new URL(request.url).search;
        if (!liveDocuments.has(request)) {
            // Only a normal visit can initiate automatic preparation. Anonymous snapshots
            // and previews never emit the hint, including during offline playback.
            const hint = eligible && !['X-Frontbase-Offline','Authorization','X-Frontbase-List','X-Project-Id','Range']
                .some(name => request.headers.has(name));
            c.res = await withFrontendEditor(c.res, request, hint);
        }
        if (!eligible) return;
        c.header('X-Frontbase-Published-Page', 'public');
        if (request.headers.get('X-Frontbase-Offline') === 'snapshot-v1' &&
            !['Cookie','Authorization','X-Frontbase-List','X-Project-Id','Range'].some(name => request.headers.has(name))) {
            c.header('X-Frontbase-Offline', 'public-v1');
            c.header('Cache-Control','no-cache, must-revalidate');
            c.header('Vary','X-Frontbase-Offline', { append: true });
        }
    });

    // engineConfig() state is MODULE-GLOBAL, and edge-core render paths read it
    // at request time. A process hosting more than one engine — production is
    // one engine per isolate, but the in-process smoke builds several — would
    // otherwise have the LAST-created engine's resolvers answer every earlier
    // engine's renders (a fresh engine's empty DB silently shadowing this one).
    // Re-asserting per request keeps each engine self-consistent. Registered
    // before any route, so it composes first for every handler below.
    app.use('*', async (_c, next) => {
        configureEngine(engineOverrides);
        await next();
    });

    // A-25 cloud serving plane: host-kind routing + the registered-tenant gate.
    // Registered immediately after the configureEngine re-assert so it composes
    // before every route below (admin surfaces, API, engine catch-all).
    // Self-host: never registered (cloud == null) → byte-identical behavior.
    if (cloud) {
        app.use('*', tenantMiddleware({
            baseDomain: cloud.baseDomain,
            appLabel: cloud.appLabel,
            tenantState: (slug) => tenantHostState(opts.runner, slug),
        }));
    }

    // Capability authentication is self-contained; no ambient session can bypass it.
    if (nativeStorage) {
        for (const path of [NATIVE_R2_ACCESS_PATH, LEGACY_NATIVE_R2_ACCESS_PATH]) {
            app.all(path, c => nativeStorage.fetchAccess(c.req.raw));
        }
    }

    const assetResponse = async (request: Request, cacheControl: string): Promise<Response | null> => {
        if (!opts.assets) return null;
        const url = new URL(request.url);
        const deviceFrame = url.pathname === '/frontbase-admin/device-inference.html' || url.pathname === '/admin/device-inference.html';
        const visitorFrame = /^\/(?:frontbase-admin|admin)\/frontagent\/(?:visitor|records)\.html$/.test(url.pathname);
        let response = await opts.assets.fetch(request);
        if ((deviceFrame || visitorFrame) && [301, 302, 307, 308].includes(response.status)) {
            // Cloudflare canonicalizes HTML files. The filesystem adapter uses the exact filename.
            url.pathname = url.pathname.slice(0, -'.html'.length);
            response = await opts.assets.fetch(new Request(url, request));
        }
        // 304 is a HIT, not a miss: both the Static Assets binding and the Node
        // disk shim answer a matching If-None-Match with 304. Treating it as a
        // miss (`!response.ok`) 404s the very revalidation the no-cache policy
        // on /static/react/hydrate.js asks browsers to make — the browser has
        // the bytes cached and gets a 404 instead of "still valid".
        if (response.status !== 200 && response.status !== 304) return null;
        const headers = new Headers(response.headers);
        if (/^\/(?:frontbase-admin|admin)\/assets\/deviceSharedWorker-[\w.-]+\.js$/.test(url.pathname)) {
            headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        }
        if (deviceFrame) {
            headers.set('Document-Isolation-Policy', 'isolate-and-credentialless');
            headers.set('Content-Security-Policy', "frame-ancestors 'self'");
            cacheControl = 'no-cache';
        }
        if (visitorFrame) {
            headers.set('Document-Isolation-Policy', 'isolate-and-credentialless');
            headers.set('Referrer-Policy', 'no-referrer');
            cacheControl = 'no-cache';
        }
        headers.set('Cache-Control', cacheControl);
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    };

    // ── Client hydration assets ──────────────────────────────────────────────
    // Built in-repo from packages/hydrate and staged to console-dist/react/ by
    // the cf-full build.
    // The ASSETS binding serves them from console-dist/react/*; without a
    // binding (dev), we return a clear 404 rather than serving a broken file.
    // The framework's htmlDocument.ts unconditionally loads these at
    // /static/react/hydrate.js?v=<version> and /static/icon.png — the bundle
    // MUST exist for DataTable/Form/etc. client hydration.
    app.get('/static/react/hydrate.js', async (c) => {
        const url = new URL(c.req.url);
        url.pathname = '/react/hydrate.js';
        // NOT immutable: the bundle is rebuilt on every deploy (packages/hydrate)
        // while the version query stays pinned by the staged console/SW html —
        // revalidate via ETag so new bytes reach browsers that already cached
        // the URL (a conditional GET 304s when unchanged, so the cost is one
        // round trip per canvas load).
        const asset = await assetResponse(new Request(url, c.req.raw), 'no-cache, must-revalidate');
        if (asset) {
            const headers = new Headers(asset.headers);
            headers.set('Content-Type', 'application/javascript; charset=utf-8');
            return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
        }
        return c.text('not_found', 404);
    });
    app.get('/static/react/:editorAsset{frontend-(?:rich-text|publication)\\.js}', async c => {
        const url = new URL(c.req.url);
        url.pathname = '/react/' + c.req.param('editorAsset');
        const asset = await assetResponse(new Request(url, c.req.raw), 'no-cache, must-revalidate');
        return asset ?? c.text('not_found', 404);
    });
    app.get('/static/react/:cssFile{entry-.+\\.css}', async (c) => {
        const cssFile = c.req.param('cssFile');
        const url = new URL(c.req.url);
        url.pathname = `/react/${cssFile}`;
        const asset = await assetResponse(new Request(url, c.req.raw), 'public, max-age=31536000, immutable');
        if (asset) {
            const headers = new Headers(asset.headers);
            headers.set('Content-Type', 'text/css; charset=utf-8');
            return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
        }
        return c.text('not_found', 404);
    });
    app.get('/static/icon.png', async (c) => {
        const url = new URL(c.req.url);
        url.pathname = '/icon.png';
        const asset = await assetResponse(new Request(url, c.req.raw), 'public, max-age=86400');
        if (asset) {
            const headers = new Headers(asset.headers);
            headers.set('Content-Type', 'image/png');
            return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
        }
        return c.text('not_found', 404);
    });
    // Branding assets uploaded from the console (POST /api/project/assets/upload/)
    // live in the settings KV — deliberately independent of any configured
    // storage provider (branding survives broken provider
    // credentials and works in both admin and SSR contexts). Served publicly and
    // immutably: filenames carry 8 hex of randomness, so an address never
    // changes bytes. The strict shape check IS the injection guard — the KV key
    // is derived from this path segment.
    app.get('/static/assets/:filename', async (c) => {
        const filename = c.req.param('filename');
        if (!/^(favicon|logo)-[0-9a-f]{8}\.(png|ico|svg|jpe?g)$/.test(filename)) return c.text('not_found', 404);
        // CLOUD: the HOST TENANT's own branding only — falling back to the
        // operator's `_root` assets would render operator branding on tenant
        // sites. Non-tenant hosts (app/foreign) use the operator order.
        // Self-host: unchanged `_root`, `_default` order.
        const hostTenant = hostTenantFor(c.req.raw);
        const order = cloud
            ? (hostTenant ? [hostTenant] : ['_root', '_default'])
            : ['_root', '_default'];
        let asset: StoredProjectAsset | null = null;
        for (const tenant of order) {
            asset = await readProjectAsset(new KeyValueStore(opts.runner, tenant), filename);
            if (asset) break;
        }
        if (!asset) return c.text('not_found', 404);
        const headers: Record<string, string> = {
            'Content-Type': asset.contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
        };
        // SVG is the one uploadable format that can embed scripts — neutralize
        // them when the file is navigated to directly. <img>/favicon embedding
        // is unaffected by the SVG document's own CSP.
        if (asset.contentType === 'image/svg+xml') {
            headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
        }
        return new Response(asset.bytes, { status: 200, headers });
    });
    const consoleShell = async (c: any) => {
        if (await needsSetup()) return c.redirect('/setup', 302);
        const url = new URL(c.req.url);
        const activation=!cloud && url.pathname==='/frontbase-admin/activate-team';
        url.pathname = '/frontbase-admin/index.html';
        if(activation){
            // Discard request validators and the query before looking up the static shell.
            url.search='';
            const asset=await assetResponse(new Request(url), 'no-store');
            const html=teamPreview(asset?await asset.text():CONSOLE_INDEX,teamOrigin,opts.mailEnv?.FRONTBASE_TEAM_NAME);
            return c.html(html,200,{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
                'X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff'});
        }
        const asset = await assetResponse(new Request(url, c.req.raw), 'no-cache');
        return asset ?? c.html(CONSOLE_INDEX, 200, { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    };

    // 1. /frontbase-admin exact files + shell fallback. Worker-first routing
    // preserves API/eSSR ownership while the binding serves real assets.
    app.get('/frontbase-admin', consoleShell);
    app.get('/frontbase-admin/*', async (c) => {
        const path = new URL(c.req.url).pathname;
        if (path.includes('/assets/') || /\.[a-z0-9]+$/i.test(path)) {
            const cache = path.includes('/assets/')
                ? 'public, max-age=31536000, immutable'
                : 'public, max-age=3600';
            const asset = await assetResponse(c.req.raw, cache);
            if (asset) return asset;
        }
        return consoleShell(c);
    });

    // 2. /console → 301 redirect to /frontbase-admin (continuity).
    app.get('/console', (c) => c.redirect('/frontbase-admin', 301));

    // 2b. Cloud console (A-25): the platform admin SPA served at /admin from
    //     console-dist/admin/ (staged by `pnpm console:build -- --cloud`).
    //     run_worker_first = true means the WORKER owns every /admin byte, so
    //     the routes mirror /frontbase-admin/* exactly: hashed bundles
    //     immutable, other real files hourly, SPA fallback → the shell.
    //     Cloud-mode only — self-host keeps answering /admin with the engine
    //     (a published page may legally live there). The tenancy middleware
    //     has already confined /admin to the app host; on this host it can
    //     only be the console.
    if (cloud) {
        const adminShell = async (c: any) => {
            const url = new URL(c.req.url);
            url.pathname = '/admin/';
            const asset = await assetResponse(new Request(url, c.req.raw), 'no-cache');
            if (asset) return asset;
            // No ASSETS binding (bare in-process smokes) or stage missing: fail
            // loudly rather than render a broken shell — the deploy path
            // requires the stage (validateStagedConsole requireCloud).
            return c.html(
                '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Frontbase Cloud</title></head>' +
                '<body style="font-family:ui-sans-serif,system-ui,sans-serif;padding:2rem">' +
                '<h1>Cloud console not staged</h1>' +
                '<p>This deployment serves its admin console from console-dist/admin/, which is missing here. ' +
                'Run <code>pnpm console:build -- --cloud</code> and redeploy.</p></body></html>',
                503, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        };
        app.get('/admin', adminShell);
        app.get('/admin/*', async (c) => {
            const path = new URL(c.req.url).pathname;
            if (path.includes('/assets/') || /\.[a-z0-9]+$/i.test(path)) {
                const cache = path.includes('/assets/')
                    ? 'public, max-age=31536000, immutable'
                    : 'public, max-age=3600';
                const asset = await assetResponse(c.req.raw, cache);
                if (asset) return asset;
            }
            return adminShell(c);
        });
    }

    // WordPress-style first-run setup surface. It is setup-only: after the first
    // admin exists the server leaves /setup before any retired SPA hash can load.
    app.get('/setup', async (c) => {
        if (!await needsSetup()) return c.redirect('/frontbase-admin/dashboard', 302);
        return c.html(SETUP_SPA_HTML, 200, { 'Cache-Control': 'no-store' });
    });
    app.get('/frontbase-setup/spa.js', async (c) =>
        (await assetResponse(c.req.raw, 'no-cache')) ?? c.text('not_found', 404));

    // Mount the builder sub-app at '/builder'. BuilderEngine's routes are RELATIVE
    // ('/edit/:pageId', '/api/components', …); the '/builder' mount prefix supplies
    // the namespace → '/builder/edit/:pageId' etc. Auth is enforced by the gate
    // mounted on builderApp itself (above), NOT a parent app.use — a parent
    // '/builder/*' gate does not cascade onto merged sub-app routes in this Hono
    // version, and routes that carried the '/builder' prefix doubled the path to
    // '/builder/builder/...' → 404. Mounted before API/engine so /builder/*
    // matches the builder first.
    app.route('/builder', builderApp);

    // Register specific API routes before the engine's catch-all.
    // The engine handles published pages, /sw.js and the remaining
    // /api/console endpoints for setup, health and retirement responses.
    // The contract also defines a JSON API status at GET /. Preserve the
    // eSSR homepage for normal browser navigation and serve the API form only to
    // clients that explicitly request JSON.
    app.get('/', async (c, next) => {
        const accepts = c.req.header('accept') ?? '';
        if (accepts.toLowerCase().includes('application/json')) {
            return c.json({ message: 'Frontbase API is operational', test_mode: false });
        }
        return next();
    });
    app.route('/', apiApp);

    const publicLiveOptions = {
        traffic: {secret:sessionSecret},
        offlineLists:cloud ? undefined : opts.offlineLists,
        ...liveServingOptions(opts.runner,enrichCipher,opts.externalFetch??globalThis.fetch,enrichPhase2For),
        hideBranding: cloud ? undefined : () => hideFrontbaseBranding(opts.runner,enrichCipher),
        liveQuery:publishedLiveQuery(request=>apiApp.fetch(request)),
    };
    // Published structure owns live routes. No record-capture or exported-HTML fallback.
    app.get('*', async (c, next) => {
        const path = new URL(c.req.url).pathname;
        if (/^\/(?:api|frontbase-admin|frontbase-setup|builder|static|console|admin|setup)(?:\/|$)/i.test(path)
            || path === '/sw.js') return next();
        const tenant = hostTenantFor(c.req.raw);
        if (cloud && !tenant && hostKindOf(c.req.raw, cloud.baseDomain, cloud.appLabel) !== 'foreign') return next();
        const live=await renderLiveLayoutPublication(opts.runner,tenant??'_root',c.req.raw,publicLiveOptions);
        if (live) {
            liveDocuments.add(c.req.raw);
            return live;
        }
        return next();
    });

    // 5. Engine.
    app.route('/', engine);

    return app;
}

import {isPrivateRenderPath} from './prerender-delivery.js';
let readyEngine: Hono | undefined;
let currentCtx: ExecutionContext | null = null;
let bootstrapHost:any;
let workerStateDb:ResolvedStateDb|undefined;
let directLive:ReturnType<typeof liveServingOptions>|undefined;

function stateFor(env:CmsEnv):ResolvedStateDb {
    return workerStateDb??=resolveStateDb({
        env:env as unknown as Record<string,string|undefined>,
        d1Binding:env.DB,hyperdriveBinding:env.HYPERDRIVE,host:'cloudflare',
    });
}

async function initializedLiveOptions(runner:DbRunner,secret:string){
    if(!await currentLiveSchema(runner))return null;
    const cipher=await createSecretCipher(secret);
    const rootResources=new Phase2Store(runner,'_root',cipher);
    const rootFor=(owner:string)=>{
        if(owner!=='_root')throw Error('live_owner_mismatch');
        return rootResources;
    };
    return { ...liveServingOptions(runner,cipher,globalThis.fetch,rootFor), hideBranding: () => hideFrontbaseBranding(runner,cipher) };
}

const worker = {
    async scheduled(_event:unknown, env:CmsEnv, ctx:ExecutionContext):Promise<void> {
        const stage=(env as CmsEnv & {FRONTBASE_BOOTSTRAP?:string}).FRONTBASE_BOOTSTRAP;
        if (stage === 'native' || stage === '1') return;
        ctx.waitUntil(purgeExpiredInquiries(stateFor(env).runner));
    },
    async fetch(req: Request, env: CmsEnv, ctx: ExecutionContext): Promise<Response> {
        try {
            // Internal asset proofs are never public URLs, including when this mode is off.
            const url=new URL(req.url);
            if(isPrivateRenderPath(url.pathname))return new Response('Not found',{status:404});
            if((env as any).FRONTBASE_BOOTSTRAP==='native'){bootstrapHost??=createNativeCloudBootstrap(env,'cloudflare');return bootstrapHost.fetch(req);}
            if((env as any).FRONTBASE_BOOTSTRAP==='1'){bootstrapHost??=createCloudBootstrap(env,'cloudflare');return bootstrapHost.fetch(req);}
            // Self-host uses the shared persisted resolver after migrations.
            // Managed cloud retains its explicit operator-secret requirement.
            if (env.FRONTBASE_DEPLOYMENT_MODE === 'cloud' && !env.SESSION_SECRET) {
                return new Response('SESSION_SECRET is not configured — run: wrangler secret put SESSION_SECRET', { status: 500 });
            }
            currentCtx = ctx;
            const boot = async ():Promise<Hono|Response> => {
                const isCloud = env.FRONTBASE_DEPLOYMENT_MODE === 'cloud';
                if (isCloud && !env.HYPERDRIVE?.connectionString) {
                    return new Response(
                        'FRONTBASE_DEPLOYMENT_MODE=cloud requires the HYPERDRIVE binding for Supabase application state.',
                        { status: 500 },
                    );
                }
                if (isCloud) {
                    const missing = [
                        ['SUPABASE_URL', env.SUPABASE_URL],
                        ['SUPABASE_ANON_KEY', env.SUPABASE_ANON_KEY],
                        ['SUPABASE_SERVICE_ROLE_KEY', env.SUPABASE_SERVICE_ROLE_KEY],
                        ['STRIPE_SECRET_KEY', env.STRIPE_SECRET_KEY],
                        ['STRIPE_WEBHOOK_SECRET', env.STRIPE_WEBHOOK_SECRET],
                    ].filter(([, value]) => !value).map(([name]) => name);
                    if (missing.length > 0) {
                        return new Response(`Frontbase Cloud Supabase Auth is incomplete — missing ${missing.join(', ')}.`, { status: 500 });
                    }
                    // A live Stripe key creates real customers and real charges —
                    // boot refuses one unless the operator acknowledged live mode.
                    try {
                        assertStripeKeyMode(env.STRIPE_SECRET_KEY as string, env.FRONTBASE_STRIPE_LIVE_MODE === '1');
                    } catch (e) {
                        return new Response((e as Error).message, { status: 500 });
                    }
                }
                // A-24: the state DB is the operator's choice (./state-db) — D1
                // binding by default; APP_DB_* selects Turso / SQLite / D1-REST.
                // A HALF-configured choice fails here, at boot, naming the
                // missing var — never at first write.
                let stateDb: ResolvedStateDb;
                try {
                    stateDb = stateFor(env);
                } catch (e) {
                    if (e instanceof StateDbConfigError) return new Response(e.message, { status: 500 });
                    throw e;
                }
                const configuredServices = {...parseEnvServices(env as unknown as Record<string, string | undefined>),...(env.FRONTBASE_NATIVE_QUEUE?{nativeQueue:env.FRONTBASE_NATIVE_QUEUE}:{})};
                // Explicit operator cache configuration retains precedence over native defaults.
                const envServices = env.FRONTBASE_KV && !env.FRONTBASE_CACHE && !env.FRONTBASE_CACHE_URL
                    ? {...configuredServices, cache: {provider:'cloudflare_kv', url:'kv://FRONTBASE_KV'}}
                    : configuredServices;
                if (stateDb.kind !== 'd1-binding') {
                    console.log(`[cf-full] state db override: ${stateDb.kind} (${stateDb.displayUrl})`);
                }
                // A-25 cloud mode: opt-in via `wrangler deploy --var FRONTBASE_DEPLOYMENT_MODE:cloud`
                // (NEVER the committed wrangler.toml — a self-host reusing that file must
                // not boot cloud). Cloud REQUIRES the tenant zone; a half-configured
                // boot fails here, naming the missing var — never at first request.
                if (isCloud && !env.FRONTBASE_BASE_DOMAIN) {
                    return new Response(
                        'FRONTBASE_DEPLOYMENT_MODE=cloud requires FRONTBASE_BASE_DOMAIN (the tenant zone, e.g. frontbase.dev) — set it via: wrangler deploy --var FRONTBASE_BASE_DOMAIN:…',
                        { status: 500 },
                    );
                }
                if (isCloud) {
                    console.log(`[cf-full] cloud mode: zone ${env.FRONTBASE_BASE_DOMAIN}`);
                }
                const engine = await createCmsEngine({
                    projectHosting: isCloud && (env as any).FRONTBASE_PROJECT_TARGETS ? {
                        manifest: (env as any).FRONTBASE_PROJECT_TARGETS,
                        binding: name => (env as any)[name],
                    } : undefined,
                    offlineLists:env.FRONTBASE_OFFLINE_LISTS,
                    runner: stateDb.runner,
                    translationExecutionEnabled: readTranslationExecutionEnabled(env.FRONTBASE_TRANSLATION_EXECUTION_ENABLED),
                    sessionSecret: env.SESSION_SECRET,
                    formSecurity:{
                        ...formSecurityFromEnv(env),
                        visitor:request=>{
                            const ip=request.headers.get('CF-Connecting-IP');
                            return ip && /^[0-9a-f:.]{3,45}$/i.test(ip)?ip.toLowerCase():undefined;
                        },
                    },
                    setupToken: env.SETUP_TOKEN,
                    setupExpiresAt: env.SETUP_EXPIRES_AT,
                    openSetup: env.FRONTBASE_OPEN_SETUP === '1',
                    admin: { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD, role: env.ADMIN_ROLE },
                    assets: env.ASSETS,
                    // A-25 cloud wiring (absent ⇒ self-host byte-identical).
                    ...(isCloud ? {
                        cloud: {
                            baseDomain: env.FRONTBASE_BASE_DOMAIN as string,
                            ...(env.FRONTBASE_APP_LABEL ? { appLabel: env.FRONTBASE_APP_LABEL } : {}),
                        },
                    } : {}),
                    ...(isCloud ? {
                        cloudAuth: createSupabaseCloudAuth({
                            url: env.SUPABASE_URL as string,
                            anonKey: env.SUPABASE_ANON_KEY as string,
                            serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY as string,
                        }),
                        billing: {
                            secretKey: env.STRIPE_SECRET_KEY as string,
                            webhookSecret: env.STRIPE_WEBHOOK_SECRET as string,
                            priceIds: { basic: env.STRIPE_BASIC_PRICE_ID, pro: env.STRIPE_PRO_PRICE_ID },
                            baseDomain: env.FRONTBASE_BASE_DOMAIN as string,
                        },
                    } : {}),
                    supportReceiptKey: env.FRONTBASE_SUPPORT_RECEIPT_KEY,
                    mailEnv: env,
                    publicOrigin:env.FRONTBASE_PUBLIC_ORIGIN,
                    providerOAuthEnv:env as unknown as Record<string,unknown>,
                    // Host-side env parse (Workers have no process.env). Memoized
                    // on the raw strings — only actual secret changes recompute.
                    envServices,
                    cloudWorkspace:isCloud?cloudWorkspacePilot(env.FRONTBASE_WORKSPACE_PILOT,env.AI,env.FRONTBASE_WORKSPACE_DOCKER,env.FRONTBASE_WORKSPACE_BROWSER==='1'):undefined,
                    workspaceAI:typeof env.AI?.run==='function' ? env.AI : undefined,
                    agentControlPlane: { source: env.FRONTBASE_AGENT_CONTROL_PLANE, key: env.FRONTBASE_AGENT_CONTROL_PLANE_KEY },
                    systemBindingNames:Object.keys(env).sort(),
                    nativeCache: env.FRONTBASE_KV ? kvCache(env.FRONTBASE_KV) : undefined,
                    dispatcher: (work) => { if (currentCtx) currentCtx.waitUntil(work()); else void work(); },
                    r2Binding: env.FRONTBASE_R2,
                    deploymentManifest: env.FRONTBASE_DEPLOYMENT_MANIFEST,
                    storageProvider: env.STORAGE_ACCESS_KEY_ID && env.STORAGE_SECRET_ACCESS_KEY
                        ? s3StorageProvider({
                            accessKeyId: env.STORAGE_ACCESS_KEY_ID,
                            secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
                            endpoint: env.STORAGE_ENDPOINT,
                            region: env.STORAGE_REGION,
                        })
                        : undefined,
                    // When the operator overrode the D1 binding via APP_DB_*, the
                    // engine's Cloudflare-D1 default cards would lie — restate the
                    // database card from the resolved truth (cache/queue/vector keep
                    // the engine default's env-derived derivation). With the plain
                    // d1-binding default these stay omitted → engine defaults.
                    ...(stateDb.kind !== 'd1-binding' ? {
                        systemEdge: { provider: 'cloudflare', name: 'Local Edge', db: stateDb.label },
                        systemResources: {
                            database: stateDb.card,
                            cache: envServiceDescriptor(envServices.cache, ENV_CARD_LABELS.cache),
                            queue: envServiceDescriptor(envServices.queue, ENV_CARD_LABELS.queue),
                            vector: envServiceDescriptor(envServices.vector, ENV_CARD_LABELS.vector),
                        },
                    } : {}),
                });
                readyEngine = engine;
                return engine;
            };
            const full = async () => readyEngine??await boot();
            if(!readyEngine&&isInitializedLiveRequest(req,url,env as unknown as Record<string,unknown>)){
                const runner=stateFor(env).runner;
                // Only retain completed options. A canceled request must never
                // strand a later request on its database or crypto promise.
                const live=directLive??await initializedLiveOptions(runner,env.SESSION_SECRET!.trim());
                if(live){
                    directLive??=live;
                    const response=await renderLiveLayoutPublication(runner,'_root',req,{
                        ...live,
                        traffic:{secret:env.SESSION_SECRET!.trim(),defer:task=>ctx.waitUntil(task)},
                        offlineLists:env.FRONTBASE_OFFLINE_LISTS,
                        // Saved Views retain all of the existing API route gates.
                        // A simple live directory query never invokes this fallback.
                        liveQuery:publishedLiveQuery(async request=>{
                            const engine=await full();
                            return engine instanceof Response?engine:engine.fetch(request,env,ctx);
                        }),
                    });
                    if(response)return response;
                }
            }
            const engine=await full();
            if(engine instanceof Response)return engine;
            // Receipt reconciliation is idempotent and independent of this response.
            // A cancelled poll must not leave later requests waiting on its I/O.
            if (!receiptCompleted && Date.now() >= nextReceiptCheck) {
                nextReceiptCheck = Date.now() + 30_000;
                const health = () => engine.fetch(new Request(new URL('/health', req.url)), env, ctx);
                ctx.waitUntil(completeCloudBootstrap(env, 'cloudflare', health).then(completed => {
                    receiptCompleted = completed !== false;
                }).catch(() => { console.warn('bootstrap_receipt_completion_pending'); }));
            }
            const proof=await bootstrapRuntimeProof(req,env,()=>engine.fetch(new Request(new URL('/health',req.url)),env,ctx));if(proof)return proof;
            const closedSetup=closedBootstrapResponse(req);if(closedSetup)return closedSetup;
            return engine.fetch(req, env, ctx);
        } catch (e) {
            if(e instanceof StateDbConfigError)return new Response(e.message,{status:500});
            console.error('[cf-full] worker fetch failed:', (e as Error)?.stack ?? e);
            return new Response('internal_error', { status: 500 });
        }
    },
    async queue(batch:{messages:Array<{body:unknown;ack():void;retry():void}>},env:CmsEnv,ctx:ExecutionContext){
        if(!env.FRONTBASE_NATIVE_QUEUE||!env.FRONTBASE_PUBLIC_ORIGIN||!env.FRONTBASE_QUEUE_CALLBACK_SECRET)throw Error('queue_receiver_unconfigured');
        for(const message of batch.messages){try{
            const body=JSON.stringify(message.body);if(body.length>65536){message.ack();continue;}
            const response=await worker.fetch(new Request(env.FRONTBASE_PUBLIC_ORIGIN+'/api/system/queue/receive',{method:'POST',headers:{'content-type':'application/json','x-frontbase-callback-secret':env.FRONTBASE_QUEUE_CALLBACK_SECRET},body}),env,ctx);
            if(response.ok)message.ack();else message.retry();
        }catch{message.retry();}}
    },

};

export default worker;
