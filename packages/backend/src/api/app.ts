import {supabaseManagementConfig,providerRenewal} from '../supabase-management-renewal.js';
import {PageNamespaceConflict} from './pages-store.js';
import { registerDeploymentBindingsRoutes } from './routes/deployment-bindings.js';
import {dashboardRoutes} from '../dashboard-origins.js';
import {createProviderOAuth,type ProviderOAuthClient,type OAuthProvider} from '../provider-oauth.js';
import {createProviderOAuthResources} from '../provider-oauth-resources.js';
import {providerOAuthStore} from '../provider-oauth-store.js';
import { fetchRelease, type MarketplaceHost } from './central-marketplace.js';
import {createProviderRelayClient} from '../provider-oauth-relay-client.js';
import type {OAuthRelayTarget} from '../provider-oauth-relay.js';
import { registerMenusRoutes } from './routes/menus.js';
import {registerFrontendEditRoutes} from './routes/frontend-edit.js';
import {frontendEditorAllowed} from './frontend-copy.js';
import {FRONTEND_EDITOR_SCRIPT} from './frontend-editor.js';
import {registerAppUserRoutes} from './routes/app-users.js';
import { registerInquiryRoute, registerInquiryInbox, deliverInquiry, type InquiryActions } from './routes/inquiries.js';
import { verifyFormTurnstile, type FormBotProtection } from './form-protection.js';
import { createBucketUploadSecurity } from './bucket-upload-security.js';
import { registerBucketUploadSecurityRoutes } from './routes/bucket-upload-security.js';
import {writePublishedForm} from './form-record-write.js';
import { resolveDatasourceConfig } from './credential-resolver.js';
import { supabasePostgrestHeaders } from '@frontbase/edge-infra/supabase-http';
import { teamActivationUrl, type TeamMail } from './email/transactional.js';
import type { TransactionalSender } from './email/messages.js';
import { configuredMenuAudienceResolver } from './menu-audience-host.js';
import { renderLiveLayoutPublication } from './live-layout-serving.js';
import { publishedLiveQuery } from './published-live-query.js';
/**
 * Build the authenticated Frontbase API. The host mounts /api/* beside the
 * setup and console routes and performs database migrations before startup.
 * Unimplemented community operations receive explicit 501 stubs.
 */
import { Hono } from 'hono';
import type { DbRunner, ServiceFetch, StorageProvider, StorageProviderFactory, CacheProvider } from '@frontbase/edge-infra';
import { hideFrontbaseBranding, registerIdExchange, registerFrontbaseId } from './frontbase-id.js';
import { defaultDenyAuth, withSessionVersion, type ConsoleAuthVars } from '../mw/auth.js';
import { apiErrorEnvelope, opaqueErrors } from '../mw/errors.js';
import { registerStubs } from './stubs.js';
import { contractRequestValidation } from './request-validation.js';
import { routedOps, attachImplementedOps, canonicalSlashVariant } from './spec.js';
import { registerVariablesRoutes } from './routes/variables.js';
import {detailViewBindingColumns} from './directory-configuration.js';
import {SiteConfigurationStore} from './site-configuration-store.js';
import { registerMetaRoutes } from './routes/meta.js';
import { registerReports } from './traffic-reports.js';
import { registerTraffic } from './visitor-traffic.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerThemesRoutes } from './routes/themes.js';
import { CloudProjects, attachInviteProjects, activeJobPartition, resolveCloudProject } from '../db/cloud-projects.js';
import { ProjectPublishing, type ProjectHosting } from './project-publishing.js';
import { Records } from './support/records.js';
import { registerSupport, registerGuestSupport } from './support/api.js';
import { registerCloudProjects } from './routes/cloud-projects.js';
import { registerProjectRoutes } from './routes/project.js';
import { registerSiteConfigurationRoutes } from './routes/site-configuration.js';
import { registerTranslationStorageRoutes } from './routes/translation-storage.js';
import { registerTranslationGenerationRoutes } from './routes/translation-generation.js';
import { registerTranslationBatchRoutes } from './routes/translation-batches.js';
import { registerDirectoryPreviewRoutes } from './routes/directory-preview.js';
import { registerTemplatePreflightRoutes } from './routes/template-preflight.js';
import { registerPageRouteAudit } from './routes/page-route-audit.js';
import { registerPagesWorkspaceRoutes } from './routes/pages-workspace.js';
import { registerPagesOrganizationRoutes } from './routes/pages-organization.js';
import { pagesWorkspace } from './pages-workspace.js';
import {registerTemplateInstallRoutes} from './routes/template-install.js';
import { registerTemplateArtifactRoutes } from './routes/template-artifact.js';
import { datasourceRunner } from '../db/datasource-runner.js';
import { mergeAccountConfig, datasourceAccountConfigFor } from './providers/merge-account.js';
import { registerEditorialRoutes } from './routes/editorial.js';
import { registerSitePublicationRoutes } from './routes/site-publication.js';
import { registerLiveLayoutPublicationRoutes, registerSnapshotRetirement } from './routes/live-layout-publication.js';
import { registerSecurityEventsRoutes } from './routes/security-events.js';
import { registerPagesRoutes } from './routes/pages.js';
import { registerPageChangeRoutes } from './routes/page-changes.js';
import { registerDatabaseRoutes } from './routes/database.js';
import { registerRlsRoutes } from './routes/rls.js';
import { registerStorageRoutes, createStorageClientResolver } from './routes/storage.js';
import { registerEdgeDatabasesRoutes } from './routes/edge-databases.js';
import { registerAuthFormsRoutes } from './routes/auth-forms.js';
import { registerWorkflowsRoutes } from './routes/workflows.js';
import { registerActionsRoutes } from './routes/actions.js';
import { registerPasskeyRoutes } from './routes/passkeys.js';
import type { AdminMfa } from './routes/admin-mfa.js';
import { registerAccountRoutes, type AccountMail } from './routes/account.js';
import { registerPublicAuthRoutes, registerProtectedAuthRoutes, setSession } from './routes/auth.js';
import type { CloudIdentityProvider } from './supabase-cloud-auth.js';
import { registerBillingRoutes, registerBillingWebhookRoute, type StripeBillingConfig } from './routes/billing.js';
import { authRateLimitMiddleware } from './rate-limit-store.js';
import { registerEdgeEnginesRoutes } from './routes/edge-engines.js';
import { publicActivation, registerLocalTeam } from './routes/local-team.js';
import { limitedTeam, teamAllows } from './team-policy.js';
import { registerTeamInvites } from './routes/team-invites.js';
import { registerTenantsRoutes } from './routes/tenants.js';
import { registerAdminPlansRoutes } from './routes/admin-plans.js';
import { registerAdminTenantsRoutes } from './routes/admin-tenants.js';
import type { SystemEdgeDescriptor, SystemResourcesDescriptor } from './routes/edge-shapes.js';
import { registerEdgeGenericRoutes } from './routes/edge-generic.js';
import { registerEdgeProvidersRoutes } from './routes/edge-providers.js';
import { registerKaggleDeployments, registerKaggleHeartbeat } from './routes/kaggle-deployments.js';
import {localLogBuffer,registerLocalLogs} from './routes/workspace-logs.js';
import {registerWorkspaceModels, type WorkspaceAI} from './routes/workspace-models.js';
import {registerDiscovery} from './traffic-operations.js';
import {registerFrontAgentVisitors} from './routes/frontagent-visitors.js';
import {createOfflineRoutes} from './routes/offline.js';
import { createRemoteAgentPersonas, type AgentControlPlaneConfig } from './remote-agent-personas.js';
import { registerSpaces } from './routes/huggingface-spaces.js';
import { registerLightning } from './routes/lightning-deployments.js';
import { registerKaggleInference } from './routes/kaggle-inference.js';
import { registerEdgeMiscRoutes } from './routes/edge-misc.js';
import { registerSystemQueueRoutes } from './routes/system-queue.js';
import { registerEmailInboundRoutes } from './routes/email-inbound.js';
import { registerAgentRoutes } from './routes/agent.js';
import { registerSyncRoutes } from './routes/sync.js';
import { registerDataExecuteRoute } from './routes/data-execute.js';
import { SyncStore } from './sync-store.js';
import { CommunityInviteStore, PasswordResetStore, TemplateVariableStore, KeyValueStore, ThemesStore, SecurityEventsStore } from './store.js';
import { PagesStore } from './pages-store.js';
import { Phase2Store } from '../db/phase2-store.js';
import { createSecretCipher, noopCipher } from '../db/secret-cipher.js';
import type { UserStore } from '../db/users.js';
import { TenantStore } from '../db/tenants.js';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import { workflowHttpOptions } from '../workflow-http.js';
import { createSystemServiceResolver, type EnvServices } from './system-services.js';
import { embeddingFromEnv } from './rag/embedding.js';
import { registerRagRoutes, runRagIndex, type RagRouteDeps } from './rag/routes.js';

export interface CreateApiAppDeps {
    /** Exact aliases verified for this installation by the deployment operator. */
    dashboardOrigins?: readonly string[];
    googleReporting?: import('./google-setup.js').GoogleReportingHost;
    offlineLists?: string;
    mcpEdgeCatalog?: unknown;
    marketplace?: Omit<MarketplaceHost,'cloud'>;
    providerOAuth?: {origin:string;clients:Partial<Record<OAuthProvider,ProviderOAuthClient>>;relay?:{relayOrigin:string;target:OAuthRelayTarget;registrationKey?:string;enrollReceiver?:boolean}};
    /** Internal rollout gate; no production AI execution until reviewed-batch acceptance/UI is complete. */
    translationExecutionEnabled?: boolean;
    /** Build the DbRunner (env-aware). Called lazily; the app caches one runner. */
    makeRunner: () => Promise<DbRunner> | DbRunner;
    /** Resolve the calling principal (default-deny requires a real one). */
    resolvePrincipal: (req: Request) => Promise<{ user: unknown; tenant: string }>;
    /** Clock (deterministic in tests). Default: () => new Date().toISOString(). */
    now?: () => string;
    /** Optional: session secret for the auth API (login/logout). When
     *  absent, auth routes stay as 501 stubs. */
    sessionSecret?: string;
    formSecurity?: {
        visitor?: (request: Request) => string | undefined;
        scannerUrl?: string;
        scannerToken?: string;
        turnstile?: FormBotProtection;
    };
    /** Optional: user store factory for login credential lookup. */
    userStoreFor?: (tenant: string) => UserStore;
    /** Serve JSON at GET / only on standalone API hosts. */
    includeApiRoot?: boolean;
    /** @deprecated Use includeApiRoot. The explicit new option takes precedence. */
    includeProductRoot?: boolean;
    /** Deliver a raw reset capability out-of-band. The public response remains
     * identical for existing and unknown email addresses. */
    passwordResetDelivery?: (email: string, token: string) => Promise<void>;
    accountMail?: AccountMail;
    supportReceiptKey?:string;
    inquiryMail?: TransactionalSender;
    teamOrigin?: string;
    teamMail?: TeamMail;
    /** Fixed HTTPS origin for self-hosted administrator passkeys. */
    adminPasskeyOrigin?: string;
    adminMfa?: AdminMfa;
    requireAdminMfa?: boolean;
    resolvePrincipalChecksSessionVersion?: boolean;
    /** Match the deployment mode. Cloud-only signup and slug checks are
     * disabled by default because the framework worker is self-hosted. */
    cloudMode?: boolean;
    cloudWorkspace?: import('./routes/cloud-workspace.js').CloudWorkspace;
    publishingDomain?: string;
    projectHosting?: ProjectHosting;
    /** Supabase Auth authority for Cloud customer identities and passwords. */
    cloudAuth?: CloudIdentityProvider;
    /** Stripe subscriptions for Frontbase Cloud. */
    billing?: StripeBillingConfig;
    /** Map the store namespace for the /api/admin/plans* router. Cloud-only:
     * the app-host PlansManager must manage the `_global` catalog — the rows
     * `tenants.plan` resolves against (A-25 WA5) — not the operator tenant's
     * own namespace. Default identity keeps self-host byte-identical. */
    adminPlansTenant?: (tenant: string) => string;
    /** Guarded provider HTTP seam. Production defaults to global fetch; tests can
     * inject a deterministic provider double without replacing route logic. */
    externalFetch?: ApiFetch;
    /** Optional read-only transport for the authenticated, pinned browser weights only. */
    workspaceModelFetch?: ApiFetch;
    /** Operator-supplied, local-only public files. Never substitute workspace credentials or outbound fetch. */
    visitorModelFetch?: ApiFetch;
    /** Object storage executor for API upload/move/delete/signed-url routes. */
    storageProvider?: StorageProvider;
    storageProviderFor?: StorageProviderFactory;
    /** Descriptor for the system edge — the worker this deployment runs on. The
     *  host (worker entry) owns it because it knows the platform (Cloudflare now;
     *  Deno/Vercel/Netlify entries later) and the real binding (D1). Defaults to a
     *  Cloudflare/D1 descriptor. */
    workspaceAI?: WorkspaceAI;
    workspaceMemory?: import('./memory-bridge.js').WorkspaceConnection;
    workspaceDiscovery?: import('./routes/workspace-guidance.js').WorkspaceDiscovery;
    agentControlPlane?: AgentControlPlaneConfig;
    hostedFrontAgentModel?: string;
    systemEdge?: SystemEdgeDescriptor;
    /** Platform truth for the Edge Resources tabs (database/cache/queue/vector
     *  system cards). Host-owned like systemEdge: it knows which services are
     *  actually wired. `null`/omitted per kind → no system row → the console's
     *  honest empty state. Defaults to the Cloudflare/D1 reality of the cf-full
     *  worker (D1 bound; nothing else). */
    systemResources?: SystemResourcesDescriptor;
    /** Host-parsed service env (dual wiring, compatible): FRONTBASE_CACHE /
     *  QUEUE / VECTOR (+ legacy QSTASH_TOKEN, BULLMQ_REDIS_URL,
     *  FRONTBASE_CACHE_URL). Parsed host-side via parseEnvServices (Workers have
     *  no process.env) and injected as data. Registry-adopted is_default rows
     *  take precedence over these; memory/no-op is the floor. */
    envServices?: EnvServices;
    /** Trusted platform cache, never accepted from API configuration. */
    nativeCache?: CacheProvider;
    /** Strict nonsecret managed deployment metadata; operator review only. */
    deploymentManifest?: unknown;
    /** Google Workspace Marketplace install URL for the Sheets connect add-on, surfaced
     *  by /api/sync/datasources/sheets/connect/issue/. Empty default => the SPA renders
     *  its bundled fallback (matches the FRONTBASE_SHEETS_ADDON_URL semantics). */
    sheetsAddonUrl?: string;
    /** Optional: enrich page layouts served to the console (builder canvas data
     *  preview — bakes the proxy dataRequest the client hydration runtime
     *  executes). Receives the route's tenant; returns the enriched layout.
     *  Read paths only — the pages save routes strip the enrichment back off,
     *  so nothing enriched persists into stored layouts. */
    enrichPageLayout?: (tenant: string, layout: unknown) => Promise<unknown>;
    /** Optional batch equivalent for one tenant, in the original page order. */
    enrichPageLayouts?: (tenant: string, layouts: unknown[]) => Promise<unknown[]>;
    /** A-25 cloud: tenant for ANONYMOUS calls to the public data routes — the
     *  request's host tenant. Absent (self-host) ⇒ the `_root` fallback.
     *  Authenticated callers always use their principal's tenant first. */
    requestTenant?: (req: Request) => Promise<string | undefined>;
    /** Shared secret for the unauthenticated email intake endpoint
     *  (POST /api/system/email/inbound, header x-internal-secret). Host-parsed
     *  env (e.g. FRONTBASE_EMAIL_INBOUND_SECRET). Unset → the endpoint 401s
     *  every request (fail closed). */
    emailInboundSecret?: string;
}

/** Build a per-tenant store cache. */
function storeCache<T>(build: (tenant: string) => T): (tenant: string) => T {
    const cache = new Map<string, T>();
    return (tenant: string) => {
        let s = cache.get(tenant);
        if (!s) { s = build(tenant); cache.set(tenant, s); }
        return s;
    };
}

export async function createApiApp(deps: CreateApiAppDeps): Promise<Hono<{ Variables: ConsoleAuthVars }>> {
    const now = deps.now ?? (() => new Date().toISOString());
    const runner = await deps.makeRunner();
    const externalFetch: ApiFetch = deps.externalFetch ?? ((input, init) => globalThis.fetch(input, init));
    // The system edge is the worker itself. Default to the Cloudflare/D1 reality of
    // the cf-full worker; the host overrides for other platforms.
    const systemEdge: SystemEdgeDescriptor = deps.systemEdge
        ?? { provider: 'cloudflare', name: 'Local Edge', db: 'Cloudflare D1' };
    // Resource-tab truth stays consistent with the systemEdge default: the CF
    // worker binds D1 and nothing else, so only the database tab gets a card.
    const systemResources: SystemResourcesDescriptor = deps.systemResources
        ?? { database: { provider: 'cloudflare', name: 'Cloudflare D1', url: 'd1://system-d1' } };
    const sheetsAddonUrl: string = deps.sheetsAddonUrl ?? '';

    // Per-tenant stores. Single-tenant in practice (community edition); the
    // tenant comes from the auth context (defaultDenyAuth).
    const varStoreFor = storeCache((t: string) => new TemplateVariableStore(runner, t));
    const kvFor = storeCache((t: string) => new KeyValueStore(runner, t));
    const themesFor = storeCache((t: string) => new ThemesStore(runner, t));
    const secEventsFor = storeCache((t: string) => new SecurityEventsStore(runner, t));
    const publishing = new ProjectPublishing(runner, deps.cloudMode ? deps.projectHosting : undefined);
    const pagesFor = storeCache((t: string) => new PagesStore(runner, t, !!deps.cloudMode, deps.publishingDomain));
    const secretCipher = deps.sessionSecret
        ? await createSecretCipher(deps.sessionSecret)
        : noopCipher;
    const phase2For = storeCache((t: string) => new Phase2Store(runner, t, secretCipher,
        deps.cloudMode ? t.split(':project:')[0] : undefined));
    const accountConfigFor=datasourceAccountConfigFor(phase2For,now);
    const managementConfig=supabaseManagementConfig(phase2For,{
        client:deps.providerOAuth?.clients.supabase,relay:deps.providerOAuth?.relay,fetch:externalFetch,now,
    });
    accountConfigFor.forManagement=managementConfig;
    // Isolate/app boot time — the uptime source for the system-engine health
    // check (the API engine reports module-level startedAt the same way).
    const bootedAt = Date.now();
    // System-service resolution (registry default row > env > memory). The
    // edge-resource mutation hooks below bump its memo so an adoption switch
    // takes effect on the next resolve, not after the TTL backstop.
    const serviceResolver = createSystemServiceResolver({
        phase2For,
        env: deps.envServices ?? {},
        nativeCache: deps.nativeCache,
        externalFetch,
        log: (msg) => console.warn(msg),
    });
    const onEdgeResourceMutation = (tenant: string): void => serviceResolver.invalidate(tenant);
    // RAG pipeline (Phase 5): embedding over the guarded fetch (HTTPS-only —
    // the API key never leaves the server), byte access through the SAME
    // storage-client factory the storage routes resolve with. Null embedding
    // (FRONTBASE_EMBEDDING absent) leaves the routes answering "not
    // configured"; a null vector at resolve time does the same per-tenant.
    // A singleton provider has no namespace input. Cloud requires the
    // tenant-aware factory or a provider explicitly configured in the project.
    const storageProvider = deps.cloudMode ? undefined : deps.storageProvider;
    const storageResolver = createStorageClientResolver({ phase2For, kvFor, storageProvider, storageProviderFor: deps.storageProviderFor, externalFetch });
    const ragFetch: ServiceFetch = (input, init) =>
        guardedExternalFetch(externalFetch, input, init);
    const ragDeps: RagRouteDeps = {
        phase2For,
        kvFor,
        resolver: serviceResolver,
        embedding: embeddingFromEnv(deps.envServices?.embedding, ragFetch, (msg) => console.warn(msg)),
        resolveStorage: async (tenant, providerId) => {
            const resolved = await storageResolver.resolveForOp(tenant, providerId);
            return 'status' in resolved ? resolved : resolved.client;
        },
        now,
        log: (msg) => console.warn(msg),
    };
    const syncStoreFor = storeCache((t: string) => new SyncStore(runner, t, secretCipher));
    const invites = new CommunityInviteStore(runner);
    const passwordResets = new PasswordResetStore(runner);
    const tenants = new TenantStore(runner);
    const resolvePrincipal = deps.userStoreFor && !deps.resolvePrincipalChecksSessionVersion
        ? withSessionVersion(
            deps.resolvePrincipal as (req: Request) => Promise<any>,
            // Versioned sessions come from framework login. Injected principals
            // without a session claim may belong to an external identity store.
            (tenant, userId, role, versioned) => versioned
                ? deps.userStoreFor!(tenant).currentSessionVersion(userId, role)
                : deps.userStoreFor!(tenant).getSessionVersion(userId),
        )
        : deps.resolvePrincipal;

    const app = new Hono<{ Variables: ConsoleAuthVars }>();
    app.onError((error,c)=>error instanceof PageNamespaceConflict?c.json({detail:'The page route is reserved or a template installation is in progress. Reload before saving.',code:'page_namespace_conflict'},409):opaqueErrors(error,c));
    app.use('*', apiErrorEnvelope);
    const isConsolePath = (path: string) =>
        path === '/api/console' || path.startsWith('/api/console/');

    // Trailing-slash reconciliation (Gate 4). The console calls some
    // endpoints without the slash the contract declares. Only redirect to the
    // canonical route after a 404 — see canonicalSlashVariant() for why it cannot loop.
    // Decided BEFORE routing, deliberately. The first version did this post-hoc —
    // `await next()`, then replace `c.res` on a 404 — which crashed the workerd
    // isolate ("Your worker restarted mid-request"): the handler chain had already
    // run against a POST whose body was never consumed. GET hid it, because workerd
    // auto-retries GETs after a restart; POST is not retried, so only a real
    // browser POST exposed it. Deciding up front means no handler runs and no
    // request state is left half-consumed.
    app.use('*', async (c, next) => {
        const url = new URL(c.req.url);
        if (url.pathname.startsWith('/api/') && !isConsolePath(url.pathname)) {
            // Returns null when the path is already canonical, so valid requests
            // fall straight through.
            const variant = canonicalSlashVariant(url.pathname);
            if (variant) {
                // Drain the body before responding. Redirecting a POST without
                // consuming its stream tears down the workerd isolate, so the
                // client's replayed request lands on a dying isolate and gets 503
                // ("Your worker restarted mid-request"). GET masked this — workerd
                // auto-retries GETs — so only a browser POST exposed it.
                if (c.req.raw.body) {
                    try { await c.req.raw.arrayBuffer(); } catch { /* already consumed */ }
                }
                // 307 preserves method and body — a POST/PUT is not downgraded to GET.
                // Root-RELATIVE Location on purpose: the request URL's scheme is the
                // LAST HOP's scheme, which behind a TLS-terminating proxy (Easypanel,
                // nginx → plain HTTP) is http:// — an absolute Location would send an
                // https page's replay to http:// and the browser blocks it as mixed
                // content (axios surfaces it as a bare "Network Error"). Relative
                // resolves against the browser origin on every host shape.
                return c.redirect(variant, 307);
            }
        }
        return next();
    });

    const recentRuntimeLogs=localLogBuffer(app);

    // UNAUTHENTICATED routes — registered BEFORE default-deny:
    // 1. Meta (health/liveness)
    registerMetaRoutes(app, runner, deps.includeApiRoot ?? deps.includeProductRoot, externalFetch);
    registerKaggleHeartbeat(app, tenant => new Phase2Store(runner, tenant, secretCipher), now);
    registerKaggleInference(app, tenant => new Phase2Store(runner, tenant, secretCipher), externalFetch, now);
    const primary=deps.providerOAuth?.origin??deps.googleReporting?.origin;
    const forOrigin=(origin?:string)=>{
        if(deps.cloudMode||!origin||!deps.dashboardOrigins?.length)return;
        try{return dashboardRoutes(runner,secretCipher,origin,deps.dashboardOrigins)}
        catch{console.warn('Invalid OAuth dashboard configuration. Aliases disabled.');return}
    };
    const routes=forOrigin(primary);
    const googleRoutes=deps.googleReporting?.origin===primary?routes:forOrigin(deps.googleReporting?.origin);
    if(routes||googleRoutes)app.use('/api/*',async(c,next)=>{
        if(c.req.method==='GET'&&c.req.path.endsWith('callback')){
            const handler=c.req.path==='/api/visitors/providers/google/callback'?googleRoutes:routes;
            const redirect=await handler?.forward(new URL(c.req.url));
            if(redirect)return redirect;
        }
        return next();
    });
    if(deps.providerOAuth){const configuration={
        routes,
        ...deps.providerOAuth,store:providerOAuthStore(runner,secretCipher),fetch:externalFetch as typeof fetch,
        authorize:async (request:Request)=>{const principal=await resolvePrincipal(request);const user=principal.user as {id?:string;sub?:string;role?:string}|null;
            if(deps.cloudMode||!principal.tenant||!user||!['master_admin','owner','admin'].includes(user.role??''))return null;
            const subject=user.id??user.sub;return subject?{tenant:principal.tenant,subject}:null;
        },
    };
    // Direct OAuth formerly guarded the whole API via its catch-all.
    // Preserve that host boundary and admit only an explicitly trusted team
    // origin for workspace use. Provider callbacks retain their own origin.
    if (!deps.providerOAuth.relay) {
        const trusted=deps.cloudMode?undefined:teamActivationUrl(deps.teamOrigin);
        const site=trusted?new URL(trusted).origin:undefined;
        app.use('*',async(c,next)=>{
            const origin=new URL(c.req.url).origin;
            c.header('Cache-Control','no-store');
            c.header('Referrer-Policy','no-referrer');
            c.header('X-Content-Type-Options','nosniff');
            c.header('X-Frame-Options','DENY');
            c.header('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
            if(origin!==configuration.origin && origin!==site && !routes?.admitted(origin))return c.json({error:'oauth_refused'},403);
            return next();
        });
    }
    if (deps.providerOAuth.relay) {
        const local = createProviderOAuth({...configuration,clients:{...(configuration.clients.kaggle && {kaggle:configuration.clients.kaggle})}});
        for (const path of ['callback.js','kaggle/callback','kaggle/start','kaggle/finish']) {
            app.on(['GET','POST'],'/api/provider-oauth/'+path,c=>local.fetch(c.req.raw));
        }
    }
    app.route('/',deps.providerOAuth.relay?createProviderRelayClient({...configuration,...deps.providerOAuth.relay,localKaggleAvailable:!!configuration.clients.kaggle,mode:'authenticated',cipher:secretCipher}):createProviderOAuth(configuration));
    // Read-only supabase discovery for setup surfaces, authorized identically and reading the
    // same tenant-scoped encrypted provider records the /status endpoint lists.
    const bindingGrant=async(actor:import('../provider-oauth.js').OAuthActor,provider:import('../provider-oauth.js').OAuthProvider):Promise<import('../provider-oauth.js').OAuthAuthorization|null>=>{
        const store=new Phase2Store(runner,actor.tenant,secretCipher);
        for(const row of await store.listEdgeResources('provider')){
            if(String(row.provider)!==provider)continue;
            const config=provider==='supabase'?await managementConfig(actor.tenant,String(row.id)).catch(()=>null):await store.getEdgeResourceConfig(String(row.id));if(!config?.oauth||typeof config.oauth!=='object')continue;
            const meta=config.oauth as {accounts?:Array<{id:string;name:string}>;scopes?:string[];capabilities?:Array<'vectorize'>;expires_at?:number|null;refresh_token?:string|null;management?:{email:string;apiKey:string}};
            if(typeof meta.expires_at==='number'&&meta.expires_at<=Date.now())continue;
            const accessToken=String(config.access_token??'');if(!accessToken)continue;
            return {provider,accessToken,refreshToken:typeof meta.refresh_token==='string'?meta.refresh_token:undefined,expiresAt:typeof meta.expires_at==='number'?meta.expires_at:undefined,scopes:meta.scopes??[],accounts:meta.accounts??[],capabilities:meta.capabilities,management:meta.management};
        }return null;
    };
    app.route('/api/provider-resources',createProviderOAuthResources({origin:deps.providerOAuth.origin,routes,authorize:configuration.authorize,fetch:externalFetch as typeof fetch,grant:bindingGrant,supabaseGrant:actor=>bindingGrant(actor,'supabase')}));}
    const support=deps.sessionSecret ? {
        store:new Records(runner,secretCipher,now,deps.inquiryMail),
        options:{receiptKey:deps.supportReceiptKey,secret:deps.sessionSecret,cloud:!!deps.cloudMode,visitor:deps.formSecurity?.visitor},
    }:undefined;
    if(support)registerGuestSupport(app,support.store,support.options);
    registerAppUserRoutes(app,runner,secretCipher,externalFetch,now,deps.requestTenant??(deps.cloudMode?async()=>undefined:undefined));
    const attachmentStorage = async (owner:string,id:string,request:Request) => {
        const storage=await storageResolver.resolveForOp(owner,id,request);
        if ('status' in storage) throw Error('attachment_storage_unavailable');
        return storage.client;
    };
    const inquiryActions:InquiryActions = {
        async canWriteRecord(owner,request) {
            const principal=await resolvePrincipal(request).catch(()=>null);
            return principal?.tenant===owner && ['admin','owner','tenant_admin','master_admin','master_admin_root'].includes((principal.user as {role?:string}|null)?.role??'');
        },
        writeRecord:(target,fields,context,id,hash)=>writePublishedForm({syncFor:syncStoreFor,accountConfigFor,externalFetch},target,fields,context,id,hash),
            async record(owner, id, event) {
                const source=await syncStoreFor(owner).getDatasource(id);
                if(source?.kind!=='supabase')throw Error('inquiry_crm_source_unavailable');
                const merged=await mergeAccountConfig(accountConfigFor,externalFetch,owner,source.kind,source.config);
                const config=resolveDatasourceConfig(source.kind,merged);
                const origin=String(config.url??'').replace(/\/+$/,'');
                const serviceKey=config.serviceKey;
                if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(origin) || typeof serviceKey!=='string' || !serviceKey)
                    throw Error('inquiry_crm_credentials_unavailable');
                const inquiry=event.type==='inquiry.submitted';
                if(!inquiry && event.type!=='application.submitted' && event.type!=='appointment.booked')
                    throw Error('form_crm_unsupported_event');
                const rpc=inquiry?'frontbase_record_inquiry':'frontbase_record_form_submission';
                const {type,submissionId,fields,appointment,documents}=event;
                const {path,locale,collection,recordId,parentId}=event.source;
                const response=await guardedExternalFetch(externalFetch,origin+'/rest/v1/rpc/'+rpc,{
                    method:'POST',headers:{...supabasePostgrestHeaders({url:origin,serviceKey}),'content-type':'application/json'},
                    body:JSON.stringify(inquiry?{inquiry:event}:{submission:{
                        type,submissionId,
                        source:{path,locale,collection,recordId,parentId},
                        fields:{email:fields.email,first_name:fields.first_name,last_name:fields.last_name,
                            phone:fields.phone,contact_method:fields.contact_method,intake:fields.intake},
                        appointment,
                        documents:documents?.map(({details})=>({details})),
                    }}),
                });
                if(!response.ok)throw Error('inquiry_crm_refused');
                const receipt=await response.json() as {submission_id?:string;created?:boolean};
                if(receipt?.submission_id!==event.submissionId || typeof receipt.created!=='boolean')throw Error('inquiry_crm_unconfirmed');
                return receipt.created;
            },
            confirm:deps.inquiryMail && (async(email,id,locale,type,appointment)=>{
                const ar=locale.split('-')[0]==='ar';
                const subject=type==='application.submitted'?(ar?'تم استلام طلبك':'We received your application'):
                    type==='appointment.booked'?(ar?'تم تأكيد موعد الاستشارة':'Your consultation is confirmed'):
                    (ar?'تم استلام استفسارك':'We received your inquiry');
                const reference=subject+' · '+id;
                let time='';
                if(type==='appointment.booked' && appointment){
                    const format=new Intl.DateTimeFormat(ar?'ar':'en',{
                        dateStyle:'full',timeStyle:'short',timeZone:appointment.zone,
                    });
                    time=format.formatRange(appointment.start,appointment.end)+' ('+format.resolvedOptions().timeZone+')';
                }
                await deps.inquiryMail!({to:email,subject:reference,text:time?reference+'\n'+time:reference,
                    html:'<p>'+reference+'</p>'+(time?'<p>'+time+'</p>':'')});
            }),
        };
    const uploadSecurity=createBucketUploadSecurity(phase2For,secretCipher,externalFetch,now,deps.formSecurity,!deps.cloudMode);
    if (deps.sessionSecret) registerInquiryRoute(app, runner, secretCipher, now,
        deps.requestTenant ?? (async () => deps.cloudMode ? undefined : '_root'), phase2For, externalFetch,
        (owner,request,inquiry) => renderLiveLayoutPublication(runner,owner,request,{
            hideBranding: deps.cloudMode ? undefined : () => hideFrontbaseBranding(runner,secretCipher),
            host:{syncFor:syncStoreFor,accountConfigFor,externalFetch}, liveQuery:publishedLiveQuery(input=>app.fetch(input)), inquiry,
            resolveAudience:configuredMenuAudienceResolver(runner,secretCipher,externalFetch,()=>Date.parse(now()),true),
        }), {
            secret:deps.sessionSecret,
            visitor:deps.formSecurity?.visitor,
            scanFor:uploadSecurity.scanFor,
            verify:(secret,token,hostname)=>verifyFormTurnstile(secret,token,hostname,externalFetch),
            async bot(owner) {
                const settings=kvFor(owner);
                const config=await settings.getJson<Record<string,unknown>>('auth_security_bot',{});
                if(config.protect_public_forms===undefined && deps.formSecurity?.turnstile)return deps.formSecurity.turnstile;
                if(config.enabled!==true || config.protect_public_forms!==true)return false;
                if(config.provider!=='cloudflare')return null;
                if(config.useDeploymentKey===true)return deps.formSecurity?.turnstile??null;
                const encrypted=await settings.getJson('auth_security_bot_secret','');
                if(typeof config.site_key!=='string' || !config.site_key || !secretCipher.isEncrypted(encrypted))return null;
                try {
                    const secret=await secretCipher.decrypt(encrypted);
                    return secret?{siteKey:config.site_key,secret}:null;
                } catch { return null; }
            },
        }, inquiryActions, attachmentStorage);
    // 2. Client hydration data plane (API compatibility — public route, no systemKeyAuth)
    // Public reads use the host's published site. A draft selection requires
    // a valid console session even on the otherwise public hydration routes.
    if (deps.cloudMode) app.use('/api/data/*',async(c,next)=>{
        const principal=await resolvePrincipal(c.req.raw).catch(()=>null);
        const selected=c.req.header('X-Project-Id');
        if (principal?.user && principal.tenant) {
            const scope=await resolveCloudProject(runner,principal,selected);
            if (!scope) return c.json({detail:'Resource not found'},404);
            if (scope.role==='viewer' && !['GET','HEAD'].includes(c.req.method) && c.req.path!=='/api/data/execute')
                return c.json({detail:'Read-only project access'},403);
            c.set('principal',principal as ConsoleAuthVars['principal']);
            c.set('tenant',scope.namespace);
            c.header('Cache-Control','private, no-store');
        } else {
            const host=await deps.requestTenant?.(c.req.raw);
            if (!host || selected!==undefined) return c.json({detail:'Resource not found'},404);
            c.set('tenant',host);
        }
        await next();
    });
    registerDataExecuteRoute(
        app, runner, syncStoreFor, kvFor, externalFetch, now,
        accountConfigFor,
        resolvePrincipal,
        deps.requestTenant,
    );
    // 3. Queue receive (framework-only): the queue provider's redelivery target.
    //    UNAUTHENTICATED by design — authentication is the inbound signature /
    //    callback-secret verify inside the route (401 otherwise), and the job's
    //    tenant-scoped store lookup is the isolation boundary.
    const activePartition=deps.cloudMode ? (tenant:string)=>activeJobPartition(runner,tenant) : undefined;
    registerSystemQueueRoutes(app, {
        activePartition,
        executionOptions: workflowHttpOptions(externalFetch),
        phase2For,
        resolver: serviceResolver,
        now,
        runRagIndex: (tenant, bucketId) => runRagIndex(ragDeps, tenant, bucketId),
    });
    // 4. Email intake (framework-only, DEC-105): the agent-channel email
    //    trigger. UNAUTHENTICATED by design — authentication is the shared
    //    inbound secret (constant-time, fail-closed when unset); the body's
    //    tenant-scoped workflow lookup is the isolation boundary.
    registerEmailInboundRoutes(app, {
        activePartition,
        executionOptions: workflowHttpOptions(externalFetch),
        phase2For,
        now,
        inboundSecret: deps.emailInboundSecret,
    });
    // Stripe signs the raw body, so this one public callback is mounted before
    // default-deny. Its HMAC and durable event ledger are its authentication.
    if (deps.billing) registerBillingWebhookRoute(app, runner, deps.billing, now);
    // A-25 WA6 — cloud-only per-IP rate limiting on the unauthenticated auth
    // ops (signup 5/hour, login 10/15min, forgot 5/hour). Durable D1 counters
    // behind the CF-16 guard; synthetic `rl-anon` principal keyed on
    // CF-Connecting-IP (no header ⇒ shared 'unknown' bucket — documented
    // degradation). Mounted BEFORE the auth routes so invalid attempts count.
    if (deps.cloudMode) {
        app.use('/api/auth/*', authRateLimitMiddleware(runner, { now: () => Date.parse(now()) }));
    }

    const localTeam = !deps.cloudMode && deps.sessionSecret && deps.userStoreFor;
    if(localTeam) publicActivation(app,runner,now,deps.teamOrigin,deps.adminPasskeyOrigin);
    // 3. UNAUTHENTICATED auth ops only (login/logout/signup/forgot/reset/invite/
    //    accept/check-slug) — a user can't present a session to log in. The
    //    AUTHENTICATED auth ops (me + security console) are registered AFTER the
    //    guard below (they read/modify admin security state — RULE 2).
    if (deps.sessionSecret && deps.userStoreFor) {
        registerPublicAuthRoutes(
            app,
            deps.userStoreFor,
            tenants,
            invites,
            passwordResets,
            kvFor,
            deps.sessionSecret,
            now,
            deps.passwordResetDelivery,
            deps.cloudMode ?? false,
            pagesFor,
            deps.cloudAuth,
            deps.adminMfa,
            async tenant => (await phase2For(tenant).getEffectiveLimits())?.team_members,
            (invite,id)=>attachInviteProjects(runner,invite,id),
        );
    }

    const passkeys = !deps.cloudMode && deps.adminPasskeyOrigin && deps.sessionSecret && deps.userStoreFor
        ? {db:runner,users:deps.userStoreFor,now,origin:deps.adminPasskeyOrigin,mfa:deps.adminMfa,
            signIn:(c:Parameters<typeof setSession>[0],user:Parameters<typeof setSession>[1],version:number)=>setSession(c,user,deps.sessionSecret!,version)}
        : undefined;
    if (passkeys) registerPasskeyRoutes(app,passkeys,'public');

    // Public inert bootstrap and capability probe: no field inventory or privileged data.
    app.get('/api/frontend-edit/script.js',c=>new Response(FRONTEND_EDITOR_SCRIPT,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}));
    app.get('/api/frontend-edit/capability/',async c=>{
        c.header('Cache-Control','no-store');c.header('Vary','Cookie');
        try{const principal=await resolvePrincipal(c.req.raw);return c.json({enabled:!!principal.tenant&&frontendEditorAllowed(principal.user)});}catch{return c.json({enabled:false});}
    });
    const personas = deps.cloudMode ? undefined : createRemoteAgentPersonas(deps.agentControlPlane, externalFetch, secretCipher, now);
    const resolvePublicFields=(owner:string,request:Request,auditMetadata=false)=>
        renderLiveLayoutPublication(runner,owner,request,{discoveryOnly:true,auditMetadata,offlineLists:deps.cloudMode||!request.headers.has('X-Frontbase-Offline')?undefined:deps.offlineLists,
            host:{syncFor:syncStoreFor,accountConfigFor,externalFetch},liveQuery:publishedLiveQuery(input=>app.fetch(input)),
            resolveAudience:configuredMenuAudienceResolver(runner,secretCipher,externalFetch,()=>Date.parse(now()),true)});
    registerDiscovery(app,runner,deps.requestTenant??(async()=>deps.cloudMode?undefined:'_root'),resolvePublicFields);
    registerFrontAgentVisitors(app, deps.cloudMode ? undefined : deps.workspaceAI, kvFor, runner, deps.adminPasskeyOrigin, personas,
        deps.cloudMode ? (deps.requestTenant ?? (async()=>undefined)) : undefined, deps.cloudMode ? undefined : deps.visitorModelFetch);
    const offline = deps.sessionSecret ? createOfflineRoutes(runner,secretCipher,deps.sessionSecret,now,
        externalFetch,!!deps.cloudMode,!!deps.workspaceAI?.hosted,deps.requestTenant) : undefined;
    if (offline) app.post('/api/offline/visitor/:id',offline.visitor);
    if (deps.cloudMode && deps.cloudAuth) registerIdExchange(app, runner, now, (sha,subject,check)=>fetchRelease(externalFetch,deps.marketplace?.registryKey,sha,subject,check));
    // Everything below requires an authenticated, tenant-scoped principal.
    // SCOPED to /api/* (but NOT /api/console/* which is the engine's existing
    // console surface). This prevents the API guard from shadowing the
    // engine's public routes (/, /sw.js, /frontbase-admin/*) and its own
    // /api/console/* sub-router.
    app.use('*', async (c, next) => {
        const path = new URL(c.req.url).pathname;
        if (!path.startsWith('/api/') || isConsolePath(path)) {
            return next(); // Outside the API — let the next mounted app handle it
        }
        // The Sheets add-on has no browser session. A short-lived, hashed,
        // single-use capability authorizes this one callback.
        if (path === '/api/sync/datasources/sheets/connect/callback/') return next();
        // Public pricing catalog — plan slugs, display names and prices only
        // (no tenant data, no entitlement state). The anonymous signup/pricing
        // surface reads it; leaving it behind default-deny shadowed the route
        // into a 401 for exactly the callers it exists for.
        if (path === '/api/plans/public') return next();
        return defaultDenyAuth(resolvePrincipal as (req: Request) => Promise<any>)(c, next);
    });
    app.use('/api/*',async(c,next)=>{
        const user=c.get('principal')?.user as {role?:string;id?:string;sub?:string}|undefined;
        if(limitedTeam(user?.role) && (deps.cloudMode || !(user?.id??user?.sub)?.startsWith('tm-') ||
            !teamAllows(user?.role,c.req.method,new URL(c.req.url).pathname)))
            return c.json({detail:'This action is outside your team access.'},403);
        return next();
    });
    // Provider credentials, infrastructure lifecycle, security administration,
    // and RLS policy management are privileged tenant-admin surfaces. Default
    // authentication alone is not sufficient: ordinary members must not be able
    // to enumerate secret metadata or mutate external infrastructure.
    app.use('*', async (c, next) => {
        const path = new URL(c.req.url).pathname;
        if (path === '/api/sync/datasources/sheets/connect/callback/') return next();
        const privileged = [
            '/api/edge-',
            '/api/cloudflare/',
            '/api/deno/',
            '/api/admin/',
            '/api/database/rls/',
            '/api/storage/providers/',
            '/api/auth/security/',
            '/api/settings/invites',
            '/api/mcp-servers',
            '/api/sync/',
        ].some((prefix) => path.startsWith(prefix));
        if (!privileged) return next();
        const principal = c.get('principal');
        // Check authentication FIRST (RULE 2: default-deny)
        if (!principal?.user) {
            return c.json({ detail: 'Authentication required' }, 401);
        }
        const role = (principal.user as { role?: string } | null)?.role;
        if (!role || !['master_admin', 'owner', 'tenant_admin', 'admin'].includes(role)) {
            return c.json({ detail: 'Forbidden' }, 403);
        }
        return next();
    });
    // /api/workflows/* is deliberately NOT blanket-denied. The API guards
    // send-email with `require_tenant_context` — the same dependency every other
    // authed route uses — not a separate service
    // credential. Denying the whole prefix made the operation unreachable for every
    // input, valid or not, so its 400s could never be observed.
    // Validate protected requests only after authentication, preserving default-
    // deny semantics (anonymous callers receive 401, not schema-oracle 422s).
    app.use('*', contractRequestValidation());
    if (deps.sessionSecret && (!deps.cloudMode || deps.cloudAuth))
        registerFrontbaseId(app, runner, secretCipher, !!deps.cloudMode, externalFetch, now);
    if(localTeam) registerLocalTeam(app,runner,now,t=>phase2For(t).getEffectiveLimits(),deps.teamOrigin,deps.teamMail);
    if (offline) app.post('/api/offline/workspace',offline.workspace);
    if (deps.cloudMode) registerCloudProjects(app,runner,tenants,now,t=>phase2For(t).getEffectiveLimits(),publishing);
    if(support)registerSupport(app,support.store,support.options);
    registerInquiryInbox(app,runner,secretCipher,now, (owner,event,replay)=>deliverInquiry(phase2For(owner),event,externalFetch,inquiryActions,replay),attachmentStorage,inquiryActions.writeRecord,uploadSecurity.scanFor);
    registerFrontendEditRoutes(app,runner,now,{pagesFor,syncFor:syncStoreFor,accountsFor:phase2For,externalFetch,accountConfigFor});

    // AUTHENTICATED auth ops (me + security) — behind the guard (RULE 2).
    if (deps.sessionSecret && deps.userStoreFor) {
        registerProtectedAuthRoutes(app, kvFor, secretCipher, now, deps.formSecurity?.turnstile?.siteKey);
        registerAccountRoutes(app,{db:runner,users:deps.userStoreFor,now,mail:deps.accountMail,mfa:deps.adminMfa,requireMfa:deps.requireAdminMfa});
        if (passkeys) registerPasskeyRoutes(app,passkeys,'account');
    }
    if (deps.billing) registerBillingRoutes(app, runner, deps.billing, now);

    // Real handlers for implemented ops, registered with the exact paths
    // on the main app (no sub-app mount — that mismatches trailing slashes).
    registerVariablesRoutes(app, varStoreFor, now, async (tenant, pageId) => {
        const page = await pagesFor(tenant).get(pageId);
        if (page && !page.deleted_at) {
            const layout = JSON.parse(page.layout_data);
            if (Array.isArray(layout?.content)) return layout;
        }
    }, async tenant => {
        const draft=await new SiteConfigurationStore(runner,tenant).get();
        return draft ? detailViewBindingColumns(runner,tenant,draft.configuration) : {};
    });
    // Settings routes need userExists check for invite validation
    const userExists = deps.userStoreFor
        ? async (email: string, tenant: string) => {
            const user = await deps.userStoreFor!(tenant).findByEmailForVerify(email);
            return user !== null;
        }
        : undefined;
    registerTraffic(app, runner, now,resolvePublicFields);
    registerReports(app, runner, secretCipher, externalFetch,phase2For,deps.googleReporting,
        providerRenewal('cloudflare',phase2For,{client:deps.providerOAuth?.clients.cloudflare,relay:deps.providerOAuth?.relay,fetch:externalFetch,now}),googleRoutes);
    registerSettingsRoutes(app, kvFor, invites, secretCipher, externalFetch, now, userExists,
        // A-25 WA5 cloud plan gates: the team_members invite cap. No limits ⇒ inert.
        deps.userStoreFor ? (t) => phase2For(t).getEffectiveLimits() : undefined,
        deps.userStoreFor ? (t) => deps.userStoreFor!(t).countUsers() : undefined, deps.cloudMode);
    registerThemesRoutes(app, themesFor, now);
    registerProjectRoutes(app, kvFor, now);
    registerMenusRoutes(app, runner, kvFor, now);
    registerSiteConfigurationRoutes(app, runner, now);
    registerTranslationStorageRoutes(app, runner, { syncFor: syncStoreFor, externalFetch, accountConfigFor: accountConfigFor }, now);
    registerSnapshotRetirement(app,runner);
    registerTranslationGenerationRoutes(app, runner, { accountsFor: phase2For, externalFetch }, now);
    registerTranslationBatchRoutes(app, runner, { pagesFor, syncFor: syncStoreFor, accountsFor: phase2For, externalFetch,
        accountConfigFor: accountConfigFor }, now, deps.translationExecutionEnabled === true);
    registerTemplateArtifactRoutes(app);
    registerTemplateInstallRoutes(app,runner,now);
    registerPageRouteAudit(app, runner);
    registerPagesWorkspaceRoutes(app, runner,{syncFor:syncStoreFor,accountConfigFor,externalFetch},publishing);
    registerPagesOrganizationRoutes(app, runner, now, async tenant => new Set((await pagesWorkspace(runner, tenant)).entries.map(entry => entry.id)));
    registerTemplatePreflightRoutes(app, runner, async (tenant, id) => {
        const datasource = await syncStoreFor(tenant).getDatasource(id);
        if (!datasource) return null;
        return datasourceRunner(datasource.kind, await mergeAccountConfig(accountConfigFor, externalFetch, tenant, datasource.kind, datasource.config), externalFetch);
    });
    registerSitePublicationRoutes(app, runner, syncStoreFor, externalFetch, accountConfigFor, now);
    registerLiveLayoutPublicationRoutes(app, runner, now,{syncFor:syncStoreFor,accountConfigFor,externalFetch});
    registerDirectoryPreviewRoutes(app, runner, syncStoreFor, externalFetch, accountConfigFor);
    registerEditorialRoutes(app, runner, syncStoreFor, externalFetch, accountConfigFor, now);
    registerSecurityEventsRoutes(app, secEventsFor);
    // A-25 WA5: the cloud plan gates ride the same accessor getEffectiveLimits
    // exposes (settings → per-tenant plan → `_global` catalog row). Null
    // limits (self-host) leaves every gate inert.
    registerPageChangeRoutes(app, runner, now);
    registerPagesRoutes(app, pagesFor, now, runner, deps.enrichPageLayout,
        (t) => phase2For(deps.cloudMode ? t.split(':project:')[0]! : t).getEffectiveLimits(),publishing,deps.enrichPageLayouts);
    registerDatabaseRoutes(
        app, runner, syncStoreFor, kvFor, externalFetch, now,
        accountConfigFor, deps.cloudMode,
    );
    registerRlsRoutes(app, kvFor, syncStoreFor, externalFetch);
    // Wave 2
    registerStorageRoutes(app, phase2For, kvFor, secretCipher, storageProvider, now, externalFetch, deps.storageProviderFor);
    registerBucketUploadSecurityRoutes(app,uploadSecurity,attachmentStorage);
    // RAG routes are framework-only (outside the 334-op community surface) and
    // console-authed like the storage routes they sit beside.
    registerRagRoutes(app, ragDeps);
    registerDeploymentBindingsRoutes(app,{manifest:deps.deploymentManifest,cloudMode:deps.cloudMode});
    registerEdgeDatabasesRoutes(app, phase2For, secretCipher, externalFetch, now, systemResources, systemEdge, onEdgeResourceMutation);
    registerAuthFormsRoutes(app, runner, now);
    registerWorkflowsRoutes(app, phase2For,externalFetch);
    // Wave 3
    registerActionsRoutes(app, phase2For, now,externalFetch);
    // Wave 4 — edge domain (engines + providers + caches/queues/vectors + inspector + api-keys + gpu + deploy)
    // The engine card's cache/queue binding names resolve per tenant (adopted
    // is_default row name → env label → null) — the same resolver the runtime
    // consumers use, so the card never claims a backing the worker lacks.
    registerEdgeEnginesRoutes(app, phase2For, kvFor, secretCipher, now, systemEdge,
        (tenant) => serviceResolver.resolvedNames(tenant),
        // System-engine health (/api/health semantics, computed here —
        // the worker IS the engine). Bindings report the resolution truth the
        // runtime uses; stateDb gets a live round trip; queue health is
        // "configured" only, exactly like the API (QStash can't be pinged
        // without publishing).
        async (tenant) => {
            const defaults = await serviceResolver.resolvedDefaults(tenant).catch(() => null);
            let stateDb: Record<string, unknown>;
            try {
                await phase2For(tenant).listEdgeResources('cache');
                stateDb = { provider: systemEdge.db ?? 'sqlite', status: 'ok' };
            } catch (error) {
                stateDb = { provider: systemEdge.db ?? 'sqlite', status: 'error', error: (error as Error).message.slice(0, 120) };
            }
            const binding = (b: { provider: string | null } | null, floor: string): Record<string, unknown> =>
                b ? { provider: b.provider ?? 'unknown', status: 'ok' } : { provider: floor, status: 'not_configured' };
            return {
                status: 'ok',
                service: 'frontbase-edge',
                provider: systemEdge.provider,
                // Serverless isolates cold-start constantly — boot-time uptime is
                // noise there, so it is reported only on long-lived hosts.
                ...(systemEdge.provider === 'cloudflare' ? {} : { uptime_seconds: Math.floor((Date.now() - bootedAt) / 1000) }),
                timestamp: now(),
                bindings: {
                    stateDb,
                    cache: binding(defaults?.cache ?? null, 'memory'),
                    queue: binding(defaults?.queue ?? null, 'none'),
                    vector: binding(defaults?.vector ?? null, 'none'),
                },
            };
        }, publishing);
    registerEdgeProvidersRoutes(app, phase2For, kvFor, secretCipher, externalFetch, now, deps.providerOAuth?.clients,managementConfig);
    registerSpaces(app, phase2For, externalFetch, now);
    registerLightning(app, phase2For, externalFetch, now);
    registerKaggleDeployments(app, phase2For, externalFetch, now, deps.providerOAuth?.clients.kaggle);
    registerEdgeGenericRoutes(app, phase2For, secretCipher, externalFetch, now, systemResources, systemEdge, onEdgeResourceMutation,
        // The adopted is_default row is the one registry row the system engine
        // actually uses — its card renders "1 engine: <Local Edge>" (API
        // linkage semantics) while every other row stays unlinked.
        async (tenant, kind) => {
            const defaults = await serviceResolver.resolvedDefaults(tenant);
            return (defaults as unknown as Record<string, { id: string | null } | undefined>)[kind]?.id ?? null;
        });
    registerEdgeMiscRoutes(app, runner, phase2For, secretCipher, now, deps.hostedFrontAgentModel);
    // Tenant self-surface (the console's plan signal) — framework-only op set.
    // A-25 WA5: the runner unlocks the catalog-plan + usage resolution.
    registerTenantsRoutes(app, phase2For, now, runner, deps.cloudMode);
    const usersFor = deps.userStoreFor;
    if (deps.cloudMode && deps.sessionSecret && usersFor) {
        registerTeamInvites(app, invites, now, tenant => phase2For(tenant).getEffectiveLimits(),
            async email => (await usersFor('_default').findByEmailAnyTenant(email)).length > 0,
            (tenant,id)=>new CloudProjects(runner,tenant).exists(id));
    }
    // Master-admin plan editor (/api/admin/plans) — the operator-facing
    // unlock for plan-gated features like engine_imports. CLOUD: the router is
    // re-namespaced onto the `_global` catalog (A-25 WA5) so the app-host
    // PlansManager edits the rows `tenants.plan` enforcement resolves against;
    // default identity = self-host byte-identical.
    registerAdminPlansRoutes(app, (t) => phase2For(deps.adminPlansTenant?.(t) ?? t), now);
    // Wave 5 — workspace agent
    registerLocalLogs(app,phase2For,externalFetch,recentRuntimeLogs);
    if(deps.cloudMode && deps.cloudWorkspace){
        const {registerCloudWorkspace}=await import('./routes/cloud-workspace.js');
        registerCloudWorkspace(app,runner,kvFor,now,deps.cloudWorkspace);
    }
    if (!deps.cloudMode) {
        const linked=deps.workspaceMemory&&deps.sessionSecret
            ? await (await import('./memory-bridge.js')).connectWorkspaceMemory(runner,deps.sessionSecret,resolvePrincipal,deps.workspaceMemory)
            : undefined;
        registerWorkspaceModels(app, phase2For, kvFor, externalFetch, now, deps.workspaceAI, personas,linked,deps.workspaceModelFetch,runner,deps.workspaceDiscovery);
    }
    registerAgentRoutes(app, runner, kvFor, secretCipher, externalFetch, deps.cloudMode ? undefined : now, personas, {...deps.marketplace,cloud:!!deps.cloudMode}, phase2For, deps.mcpEdgeCatalog, offline?.workspaceScope, deps.cloudMode?undefined:deps.workspaceDiscovery);
    // Work A — DB-Synchronizer (/api/sync/*)
    registerSyncRoutes(app, runner, syncStoreFor, kvFor, externalFetch, now, sheetsAddonUrl, accountConfigFor, deps.cloudMode ? undefined : deps.offlineLists);
    // A-25 WA4 — platform-admin tenant management (master_admin per handler).
    // Registered before routedOps() so the six ops count as implemented.
    registerAdminTenantsRoutes(app, runner, tenants, deps.userStoreFor, pagesFor, now, deps.cloudMode);

    // Derive what is implemented from the routes just registered, rather than
    // from a parallel hand-maintained list. Everything else in the contract gets a
    // 501 stub. In the combined worker GET / is implemented at the outer routing
    // boundary; standalone/spec builds opt into the equivalent route above.
    // Captured BEFORE stubs: a 501 stub is a Hono route too, so deriving after
    // this point would report the entire contract as implemented.
    const implemented = routedOps(app);
    attachImplementedOps(app, implemented);
    registerStubs(app, implemented);

    return app;
}

export { buildFrameworkSpec, communityOps, communitySpec, communityTag, opKey, toHonoPath, routedOps, implementedOps } from './spec.js';
export { TemplateVariableStore } from './store.js';
export type { TemplateVariable } from './store.js';
