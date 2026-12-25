/**
 * Node entry — the FULL CMS as one self-hosted process (Docker / bare metal).
 *
 * Same engine as the Cloudflare Worker (src/worker.ts createCmsEngine); only the
 * three host bindings swap:
 *   storage  : ./state-db resolver over @frontbase/edge-infra runners — file:
 *              URL on a volume by default (/data/app.db), with APP_DB_AUTH_TOKEN
 *              (Turso libsql://), :memory:, or the D1-over-REST trio as choices
 *              (A-24). Generic PG/MySQL as the APP db is a documented unclosable
 *              gap (docs/known-limitation-postgres-mysql.md).
 *   console  : a disk-backed ASSETS shim over ./console-dist — the same layout
 *              wrangler's [assets] directory serves, satisfying the identical
 *              { fetch(Request) → Promise<Response> } binding contract.
 *   dispatch : fire-and-forget (workerd's ctx.waitUntil equivalent) — with a
 *              .catch, because an unhandled rejection terminates Node.
 *
 * Secrets are RUNTIME env only — never baked into an image (repo rule).
 */
import { mkdirSync } from 'node:fs';
import { modelMedia } from '../../../scripts/self-host/model-media.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { s3StorageProvider, bullmqDriver, type DbRunner } from '@frontbase/edge-infra';
import { createNodeHttpTransport } from '@frontbase/edge-infra/node-http';
import { parseEnvServices, envServiceDescriptor, ENV_CARD_LABELS } from '@frontbase/backend';
import { createDiskAssets } from './assets-disk.js';
import { resolveStateDb } from './state-db.js';
import { createCmsEngine, readTranslationExecutionEnabled } from './worker.js';
import { formSecurityFromEnv } from './form-security-env.js';
import { composeServices, markComposePostgres, waitForComposePostgres } from './docker-services.js';
import { createHostedFrontAgent } from './hosted-frontagent.js';

const here = dirname(fileURLToPath(import.meta.url));
const CONSOLE_ROOT = join(here, '..', 'console-dist');

// ── ASSETS shim — Static Assets binding over a directory (src/assets-disk.ts,
// shared with the Deno Deploy entry). Every engine call site rewrites the URL
// path BEFORE fetch, so the shim maps the pathname 1:1 under console-dist/ —
// the same layout wrangler's [assets] directory serves. The shim's ETag is
// what makes the hydrate.js `no-cache, must-revalidate` policy cheap on the
// disk hosts (a conditional GET 304s instead of re-downloading the bundle).
const assets = createDiskAssets(CONSOLE_ROOT);

// ── runtime env ─────────────────────────────────────────────────────────────
export async function createConfiguredNode(input: Record<string,string|undefined>, options:{wrapRunner?:(runner:DbRunner)=>DbRunner}={}) {
const compose = input.FRONTBASE_COMPOSE_STACK === '1' ? composeServices(input) : undefined;
const env = compose?.env ?? input;
// SESSION_SECRET is OPTIONAL: when absent, the engine generates a strong
// secret on first boot and persists it in the state DB (resolveSessionSecret)
// — on the default file:/data/app.db volume it survives every restart. Setting
// it explicitly still wins, and keeps the at-rest cipher OUT of the database
// (the generated mode stores it in settings['_system']) — recommended, not
// required. Never bake it into the image either way.
const SESSION_SECRET = env.SESSION_SECRET || undefined;
if (!SESSION_SECRET) {
    console.warn('[frontbase] SESSION_SECRET not set — a secret will be generated and persisted in the state DB on first boot (set SESSION_SECRET to control it explicitly).');
}

// A-24: the state DB is the operator's choice (./state-db) — file:/data/app.db
// by default; APP_DB_AUTH_TOKEN unlocks Turso (libsql://), :memory: and the
// D1-over-REST trio are env-selectable. A HALF-configured choice dies here, at
// boot, naming the missing var — never at first write.
const stateDb = resolveStateDb({ env, host: 'node' });
if (compose?.bundledPostgres) await waitForComposePostgres(stateDb.runner);

// libsql does not create parent directories — make sure the volume path exists
// before the runner opens the database file.
if (stateDb.kind === 'sqlite-file') {
    const spec = stateDb.url.slice('file:'.length);
    const dir = dirname(spec.replace(/^\.\//, ''));
    try { mkdirSync(dir || '.', { recursive: true }); } catch { /* relative path on a read-only cwd — the runner's open will surface the real error */ }
}

// Fire-and-forget waitUntil equivalent. The .catch is NOT optional: an unhandled
// rejection terminates Node by default, where workerd's ctx.waitUntil isolated
// background failures.
const dispatcher = (work: () => Promise<void>) =>
    void work().catch((e) => console.error('[frontbase] background task failed:', (e as Error)?.stack ?? e));

const storageProvider = env.STORAGE_ACCESS_KEY_ID && env.STORAGE_SECRET_ACCESS_KEY
    ? s3StorageProvider({
        accessKeyId: env.STORAGE_ACCESS_KEY_ID,
        secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
        endpoint: env.STORAGE_ENDPOINT,
        region: env.STORAGE_REGION,
    })
    : undefined;

// System-service env (dual wiring): FRONTBASE_* JSON + legacy single vars,
// parsed here (the host is where process.env exists) and injected as data.
// Adopted is_default registry rows still take precedence at resolve time.
const envServices = parseEnvServices(env);

// migrateUp self-applies the schema at boot (worker.ts createCmsEngine); first
// boot on a cold volume also seeds the homepage and, when ADMIN_* are set, the
// first administrator (idempotent — a re-run with existing users never reseeds).
const externalFetch = createNodeHttpTransport();
const runner = options.wrapRunner?.(stateDb.runner) ?? stateDb.runner;
const garage = compose?.garage(runner);
const hostedModel = compose?.workspaceAI?.model;
const engine = await createCmsEngine({
    offlineLists:env.FRONTBASE_OFFLINE_LISTS,
    // Only the operator's Compose service can receive this key. URLs never come from a package.
    localTools: env.FRONTBASE_TOOLS_KEY && env.FRONTBASE_TOOLS_KEY.length>=32
        ? async request => fetch('http://frontbase-tools:8787/mcp',{
            method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
            headers:{'content-type':'application/json', authorization:'Bearer '+env.FRONTBASE_TOOLS_KEY},
            body:await request.text(),
        }) : undefined,
    externalFetch,
    formSecurity: formSecurityFromEnv(env),
    mailEnv: env,
    publicOrigin:env.FRONTBASE_PUBLIC_ORIGIN,
    providerOAuthEnv:env,
    runner,
    translationExecutionEnabled: readTranslationExecutionEnabled(env.FRONTBASE_TRANSLATION_EXECUTION_ENABLED),
    sessionSecret: SESSION_SECRET,
    setupToken: env.SETUP_TOKEN || undefined,
    setupExpiresAt: env.SETUP_EXPIRES_AT || undefined,
    openSetup: env.FRONTBASE_OPEN_SETUP === '1',
    admin: { email: env.ADMIN_EMAIL || undefined, password: env.ADMIN_PASSWORD || undefined, role: env.ADMIN_ROLE || undefined },
    assets,
    dispatcher,
    storageProvider,
    storageProviderFor: garage?.providerFor,
    workspaceAI: compose?.workspaceAI,
    workspaceModelFetch: env.FRONTBASE_OFFLINE_MODELS_DIR?.trim()
        ? await modelMedia(env.FRONTBASE_OFFLINE_MODELS_DIR.trim()) : undefined,
    visitorModelFetch: env.FRONTBASE_VISITOR_MODELS_DIR?.trim()
        ? await modelMedia(env.FRONTBASE_VISITOR_MODELS_DIR.trim(), env.FRONTBASE_OFFLINE_MODELS_DIR?.trim()) : undefined,
    agentControlPlane: { source: env.FRONTBASE_AGENT_CONTROL_PLANE, key: env.FRONTBASE_AGENT_CONTROL_PLANE_KEY },
    hostedFrontAgentModel: hostedModel,
    // The edge-engines system card must describe THIS host, not Cloudflare —
    // and the resolved state DB, not a hardcoded local SQLite file (A-24).
    systemEdge: { provider: 'node', name: 'Self-host Edge', db: stateDb.label },
    // Resource-tab truth for the same reason: the self-host runs a single
    // service with its chosen state DB — no platform Redis/BullMQ/vector
    // backend. Env-declared services (e.g. FRONTBASE_CACHE pointing at Upstash)
    // surface their cards; a local file path / remote URL is not a credential,
    // so showing the database URL on the system card is safe (the auth token
    // never is — state-db keeps it out of displayUrl).
    systemResources: {
        database: stateDb.card,
        cache: envServiceDescriptor(envServices.cache, ENV_CARD_LABELS.cache),
        queue: envServiceDescriptor(envServices.queue, ENV_CARD_LABELS.queue),
        vector: envServiceDescriptor(envServices.vector, ENV_CARD_LABELS.vector),
    },
    envServices,
});

if (compose?.bundledPostgres) markComposePostgres();
const hostedAccess = hostedModel ? createHostedFrontAgent(runner, hostedModel, env.FRONTBASE_PUBLIC_ORIGIN) : undefined;
return {engine,stateDb,envServices,externalFetch,storageAccess:garage?.access,hostedAccess};
}
