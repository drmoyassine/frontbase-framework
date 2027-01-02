/**
 * Pre-deploy smoke — boots the SAME full-CMS worker in-process over an in-memory
 * SQLite runner and exercises every route class: public eSSR, the SW handover,
 * retained console health/setup, explicit legacy-console retirement, the
 * compatible surface, and the /frontbase-admin SPA shell.
 */
import { memoryStorageProvider, sqliteRunner } from '@frontbase/edge-infra';
import { createSecretCipher, Phase2Store } from '@frontbase/backend';
import { createCmsEngine } from './worker.js';
import { resolveStateDb, StateDbConfigError } from './state-db.js';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createHash, createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ADMIN = { email: 'owner@example.com', password: 'correct horse battery staple', role: 'master_admin' };
const here = dirname(fileURLToPath(import.meta.url));
const consoleRoot = join(here, '..', 'console-dist', 'frontbase-admin');
const assetBinding = {
    async fetch(request: Request): Promise<Response> {
        const path = decodeURIComponent(new URL(request.url).pathname).replace(/^\//, '');
        if (path === 'frontbase-admin/device-inference.html')
            return Response.redirect(new URL('/frontbase-admin/device-inference', request.url), 307);
        const file = join(here, '..', 'console-dist', ...(path === 'frontbase-admin/device-inference' ? path + '.html' : path).split('/'));
        if (!existsSync(file)) return new Response('not_found', { status: 404 });
        const type = file.endsWith('.js') ? 'text/javascript'
            : file.endsWith('.css') ? 'text/css'
                : file.endsWith('.html') ? 'text/html' : 'application/octet-stream';
        return new Response(readFileSync(file), { headers: { 'content-type': type } });
    },
};

// Test-only provider transport: production URL validation and signing remain in place.
let storageTransport: ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) | undefined;
const smokeRunner = sqliteRunner(':memory:');
const engine = await createCmsEngine({
    runner: smokeRunner,
    externalFetch: (input, init) => storageTransport ? storageTransport(input, init) : fetch(input, init),
    sessionSecret: 'smoke-session-secret-not-for-prod',
    setupToken: undefined,
    admin: ADMIN,
    assets: assetBinding,
    now: () => '2026-01-01T00:00:00.000Z',
});

const req = (path: string, init?: RequestInit) => engine.fetch(new Request('https://smoke.local' + path, init));

let failures = 0;
const check = async (label: string, fn: () => Promise<boolean>) => {
    try { (await fn()) ? console.log(`  ✅ ${label}`) : (failures++, console.log(`  ❌ ${label}`)); }
    catch (e) { failures++; console.log(`  ❌ ${label} — threw: ${(e as Error).message}`); }
};

// The SPA shell is committed; the hashed bundles it loads are not, so checks
// that read real bundle BYTES cannot run from a bare checkout or in CI. They
// are skipped loudly rather than quietly weakened — a skip is visible in the
// log and counted in the summary, so "green" never means "these silently
// passed". (The hydration checks below have no such skip: `pnpm smoke` runs
// the cf-full build first, which always stages console-dist/react/.)
const bundlesPresent = existsSync(join(consoleRoot, 'assets'));
let skipped = 0;
const checkBundles = async (label: string, fn: () => Promise<boolean>) => {
    if (!bundlesPresent) { skipped++; console.log(`  ⏭️  ${label} — SKIPPED (no console bundles; run \`pnpm console:build\`)`); return; }
    await check(label, fn);
};

// ---- public face (eSSR + SW) ----
await check('GET / renders (edge)', async () => {
    const r = await req('/');
    return r.status === 200 && (await r.text()).includes('chimera-rendered-by" content="edge"');
});
await check('GET / serves the seeded homepage template (dynamic, not the baked demo)', async () => {
    const r = await req('/');
    const body = await r.text();
    return r.status === 200 && body.includes('Welcome to your new site');
});
await check('GET / with Accept: application/json returns Frontbase API status', async () => {
    const r = await req('/', { headers: { accept: 'application/json' } });
    const body = await r.json() as { message?: string; test_mode?: boolean };
    return r.status === 200 && typeof body.message === 'string' && body.test_mode === false;
});
await check('GET /sw.js serves the browser engine bundle', async () => {
    const r = await req('/sw.js');
    const script = await r.text();
    return r.status === 200 && r.headers.get('content-type') === 'text/javascript'
        && script.includes('skipWaiting') && script.includes('clients.claim') && script.includes('respondWith(')
            && script.includes('frontbase-offline-index-v1') && script.includes('X-Frontbase-Offline')
            && script.includes('public-v1') && !script.includes('renderDocument(');
});

// ---- OLD console (/console → 301 redirect to /frontbase-admin) ----
await check('GET /console → 301 redirect to /frontbase-admin', async () => {
    const r = await req('/console');
    return r.status === 301 && (r.headers.get('location') === '/frontbase-admin');
});

// ---- /frontbase-admin SPA shell ----
await check('self-host keeps the site editor on the website and off the dashboard', async () => {
    const session = { headers: { Cookie: 'frontbase_session=hint' } };
    const home = await req('/');
    const editable = await req('/', session);
    const shell = await req('/frontbase-admin/pages', session);
    const script = '/api/frontend-edit/script.js';
    return home.ok && editable.ok && shell.ok && !(await home.text()).includes(script)
        && (await editable.text()).includes(script) && !(await shell.text()).includes(script);
});
await check('isolated inference frame resolves the canonical asset without isolating the console', async () => {
    const frame = await req('/frontbase-admin/device-inference.html');
    const shell = await req('/frontbase-admin');
    return frame.ok && frame.headers.get('Document-Isolation-Policy') === 'isolate-and-credentialless'
        && frame.headers.get('Content-Security-Policy')?.includes("frame-ancestors 'self'") === true
        && (await frame.text()).includes('Frontbase on-device inference')
        && !shell.headers.has('Document-Isolation-Policy');
});
await checkBundles('the shared inference worker receives its embedder policy', async () => {
    const files = readdirSync(join(here, '..', 'console-dist', 'frontbase-admin', 'assets'));
    const name = files.find(file => /^deviceSharedWorker-[\w.-]+\.js$/.test(file));
    if (!name) return false;
    const response = await req('/frontbase-admin/assets/' + name);
    return response.status === 200 && response.headers.get('Cross-Origin-Embedder-Policy') === 'require-corp';
});
await check('GET /frontbase-admin serves the SPA shell', async () => {
    const r = await req('/frontbase-admin');
    const ct = r.headers.get('content-type') ?? '';
    const body = await r.text();
    const asset = body.match(/(?:src|href)="\/frontbase-admin\/(assets\/[^"?]+\.(?:js|css))/)?.[1];
    return r.status === 200 && ct.includes('text/html') && body.includes('id="root"')
        && !body.includes('Console bundle not found') && !!asset;
});
await check('GET /frontbase-admin/pages serves the SPA shell (SPA fallback)', async () => {
    const r = await req('/frontbase-admin/pages');
    return r.status === 200 && (await r.text()).includes('id="root"');
});
await checkBundles('shell references resolve to real bundle files', async () => {
    const body = await (await req('/frontbase-admin')).text();
    const assets = [...body.matchAll(/(?:src|href)="\/frontbase-admin\/(assets\/[^"?]+\.(?:js|css))/g)].map((m) => m[1]);
    return assets.length > 0 && assets.every((a) => existsSync(join(consoleRoot, ...a.split('/'))));
});
await checkBundles('hashed console asset is real + immutable', async () => {
    const html = readFileSync(join(consoleRoot, 'index.html'), 'utf8');
    const path = html.match(/src="(\/frontbase-admin\/assets\/[^"]+\.js)"/)?.[1];
    if (!path) return false;
    const r = await req(path);
    return r.status === 200 && r.headers.get('content-type')?.includes('javascript') === true
        && r.headers.get('cache-control') === 'public, max-age=31536000, immutable';
});
// The builder canvas SW ships at the staged console ROOT (registerBuilderSw
// fetches `${BASE_URL}builder-sw.js`) — the validator's >10 KB floor, replayed
// through the actual dispatch: a file path outside /assets/ → 1 h cache.
await checkBundles('builder-sw.js is served from the staged console root', async () => {
    const r = await req('/frontbase-admin/builder-sw.js');
    return r.status === 200 && r.headers.get('content-type')?.includes('javascript') === true
        && (await r.text()).length > 10_000;
});
// The hydration bundle is built from packages/hydrate (consolidation A-23 —
// from the console workspace) and staged to console-dist/react/
// by the cf-full build that always precedes this smoke. `chimera-rendered-by`
// is in the bundle at source level: it is the meta the builder-canvas gate
// (isBuilderCanvas in @frontbase/types) reads — a bundle built without the
// gate fails this probe.
await check('GET /static/react/hydrate.js serves the in-repo build (staged ≡ built, gate compiled in)', async () => {
    const r = await req('/static/react/hydrate.js');
    const body = await r.text();
    if (r.status !== 200 || r.headers.get('content-type')?.includes('javascript') !== true
        || !body.includes('chimera-rendered-by')) return false;
    // Staging fidelity: the served bytes must be exactly the @frontbase/hydrate
    // dist build — no stale console-dist/react copy from an older build.
    const built = readFileSync(join(here, '..', '..', '..', 'packages', 'hydrate', 'dist', 'hydrate.js'));
    const served = readFileSync(join(here, '..', 'console-dist', 'react', 'hydrate.js'));
    return served.equals(built);
});
await check('GET /static/react/entry-*.css serves the staged hydration stylesheet (immutable)', async () => {
    const staged = readdirSync(join(here, '..', 'console-dist', 'react')).find((f) => /^entry-.+\.css$/.test(f));
    if (!staged) return false;
    const r = await req(`/static/react/${staged}`);
    return r.status === 200 && r.headers.get('content-type')?.includes('text/css') === true
        && r.headers.get('cache-control') === 'public, max-age=31536000, immutable';
});
// The shell advertises /static/icon.png via <link rel="icon">; before A-24 the
// engine rewrote it to a root ASSETS path nothing staged — a live 404 on every
// host. The cf-full build now stages console-dist/icon.png; this asserts the
// route end-to-end, including staging fidelity (served ≡ staged bytes).
await check('GET /static/icon.png serves the staged favicon (staged ≡ served, 1 d cache)', async () => {
    const r = await req('/static/icon.png');
    const body = Buffer.from(await r.arrayBuffer());
    if (r.status !== 200 || r.headers.get('content-type') !== 'image/png'
        || r.headers.get('cache-control') !== 'public, max-age=86400') return false;
    const staged = readFileSync(join(here, '..', 'console-dist', 'icon.png'));
    return body.equals(staged);
});

// ---- state-db resolver wiring (A-24): the two kinds the runner menu adds to
// the worker's D1 default, resolved positively (never connected) ----
const RESOLVER_TOKEN = 'smoke-resolver-token-not-a-credential';
await check('resolver: libsql:// + APP_DB_AUTH_TOKEN → libsql-remote, token never on the card', () => {
    const r = resolveStateDb({
        env: { APP_DB_URL: 'libsql://smoke.turso.io', APP_DB_AUTH_TOKEN: RESOLVER_TOKEN },
        host: 'vercel',
    });
    return r.kind === 'libsql-remote' && r.displayUrl === 'libsql://smoke.turso.io'
        && typeof r.runner.query === 'function' && typeof r.runner.exec === 'function'
        && !JSON.stringify({ l: r.label, u: r.displayUrl, c: r.card }).includes(RESOLVER_TOKEN);
});
await check('resolver: :memory: → sqlite-memory (the engine this smoke boots on)', () =>
    resolveStateDb({ env: { APP_DB_URL: ':memory:' }, host: 'node' }).kind === 'sqlite-memory');
await check('resolver: half-configured trio fails loud naming the missing var', () => {
    try {
        resolveStateDb({ env: { APP_DB_D1_ACCOUNT_ID: 'a' }, host: 'vercel' });
        return false;
    } catch (e) {
        return e instanceof StateDbConfigError && e.message.includes('APP_DB_D1_DATABASE_ID')
            && e.message.includes('CLOUDFLARE_API_TOKEN');
    }
});
// Patch-translation anchors (A-23): the six byte-level API patches are now
// source-level gates. Minification leaves no per-gate literal in the bundle —
// all five hooks call the one shared isBuilderCanvas function, whose single
// 'chimera-rendered-by' string is asserted above — so the per-fallback guard
// asserts the anchors in SOURCE: a silently dropped gate REDs here.
await check('hydrate source anchors: all six translated patch sites are present', async () => {
    const repoRoot = join(here, '..', '..', '..');
    const bail = 'isBuilderCanvas() ? fetchFromBuilder(binding) : []';
    const modeGate = "mode === 'builder' || ((binding.columns ?? []).length === 0 && isBuilderCanvas())";
    const anchors: Array<[string, string]> = [
        ['packages/console/packages/chart/src/hooks/useChartQuery.ts', bail],
        ['packages/console/packages/kpicard/src/hooks/useKPICardQuery.ts', bail],
        ['packages/console/packages/grid/src/hooks/useGridQuery.ts', "mode==='builder'||isBuilderCanvas()?'builder':'edge'"],
        ['packages/console/packages/form/src/hooks/useFormQuery.ts', modeGate],
        ['packages/console/packages/infolist/src/hooks/useInfoListQuery.ts', modeGate],
        ['packages/hydrate/src/entry.tsx', 'setTimeout(() => initUIEventTriggers(store))'],
    ];
    return anchors.every(([rel, needle]) => readFileSync(join(repoRoot, rel), 'utf8').includes(needle));
});

await check('fresh instance redirects console to existing setup surface', async () => {
    const fresh = await createCmsEngine({
        runner: sqliteRunner(':memory:'),
        sessionSecret: 'fresh-smoke-session-secret',
        assets: assetBinding,
        now: () => '2026-01-01T00:00:00.000Z',
    });
    const redirect = await fresh.fetch(new Request('https://smoke.local/frontbase-admin'));
    const setup = await fresh.fetch(new Request('https://smoke.local/setup'));
    return redirect.status === 302 && redirect.headers.get('location') === '/setup'
        && setup.status === 200 && (await setup.text()).includes('id="root"');
});

await check('initialized instance redirects /setup to the dashboard', async () => {
    const r = await req('/setup');
    return r.status === 302 && r.headers.get('location') === '/frontbase-admin/dashboard';
});

await check('setup asset is setup-only and hands off to the console', async () => {
    const r = await req('/frontbase-setup/spa.js');
    const body = await r.text();
    return r.status === 200
        && body.includes('/frontbase-admin/dashboard')
        && body.includes('/api/auth/login')
        && !body.includes('Admin Tools')
        && !body.includes('Tenants Table')
        && !body.includes('Subscription Plans');
});

await check('secure setup link → HttpOnly claim → first master admin', async () => {
    const fresh = await createCmsEngine({
        runner: sqliteRunner(':memory:'),
        sessionSecret: 'fresh-setup-smoke-session-secret',
        setupToken: 'smoke-setup-capability',
        setupExpiresAt: '2026-01-01T00:30:00.000Z',
        assets: assetBinding,
        now: () => '2026-01-01T00:00:00.000Z',
    });
    const claim = await fresh.fetch(new Request('https://smoke.local/api/console/setup/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ setupToken: 'smoke-setup-capability' }),
    }));
    const setCookie = claim.headers.get('set-cookie') ?? '';
    const cookie = setCookie.split(';')[0] ?? '';
    if (claim.status !== 200 || !/HttpOnly/i.test(setCookie) || !/SameSite=Strict/i.test(setCookie)) return false;
    const setup = await fresh.fetch(new Request('https://smoke.local/api/console/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ email: 'first-admin@example.com', password: 'correct horse battery staple' }),
    }));
    const body = await setup.json() as { user?: { role?: string } };
    return setup.status === 200 && body.user?.role === 'master_admin';
});

await check('open setup redirects, enrolls one admin, and closes', async () => {
    const fresh = await createCmsEngine({
        runner: sqliteRunner(':memory:'),
        sessionSecret: 'open-setup-smoke-session-secret',
        openSetup: true,
        assets: assetBinding,
    });
    const request = (path: string, body?: object) => fresh.fetch(new Request('https://smoke.local' + path, body ? {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://smoke.local' },
        body: JSON.stringify(body),
    } : undefined));
    const before = await request('/frontbase-admin');
    if (before.status !== 302 || before.headers.get('location') !== '/setup') return false;
    const status = await (await request('/api/console/setup/status')).json() as Record<string, boolean>;
    if (!status.needsSetup || !status.setupEnabled || !status.setupAuthorized || status.setupTokenRequired) return false;
    if ((await request('/api/console/setup/db', {})).status !== 403) return false;
    const firstAdmin = (email: string) => request('/api/console/setup', { email, password: 'correct horse battery staple' });
    const attempts = await Promise.all([firstAdmin('first@example.test'), firstAdmin('second@example.test')]);
    if (attempts.map(response => response.status).sort().join(',') !== '200,410') return false;
    const after = await request('/setup');
    const closed = await (await request('/api/console/setup/status')).json() as Record<string, boolean>;
    return after.status === 302 && after.headers.get('location') === '/frontbase-admin/dashboard'
        && !closed.needsSetup && !closed.setupEnabled && (await firstAdmin('third@example.test')).status === 410;
});

// ---- Retained setup/health and retired legacy console API ----
await check('GET /api/console/health is public → 200', async () =>
    (await req('/api/console/health')).status === 200);
await check('GET /api/console/setup/status remains available → 200', async () =>
    (await req('/api/console/setup/status')).status === 200);
await check('legacy /api/console routes and methods are explicitly retired → 410', async () => {
    const retiredRequests: Array<[string, RequestInit | undefined]> = [
        ['/api/console', undefined],
        ['/api/console/', undefined],
        ['/api/console/me', undefined],
        ['/api/console/login', { method: 'POST', body: '{}' }],
        ['/api/console/pages', undefined],
        ['/api/console/drafts/home', { method: 'PUT', body: '{}' }],
        ['/api/console/projects/project-1', { method: 'DELETE' }],
        ['/api/console/not-a-route', { method: 'PATCH', body: '{}' }],
    ];
    for (const [path, init] of retiredRequests) {
        const response = await req(path, init);
        if (response.status !== 410) return false;
        const body = await response.json() as { detail?: string };
        if (!body.detail?.includes('retired')) return false;
    }
    return true;
});

// ---- compat API: Meta health (unauthenticated) ----
await check('GET /health (compat Meta) → 200', async () =>
    (await req('/health')).status === 200);
await check('GET /api/queue/health (compat Meta) → 200', async () =>
    (await req('/api/queue/health')).status === 200);

// ---- compat API: auth guard + login ----
await check('GET /api/auth/me WITHOUT session → 401 (default-deny)', async () =>
    (await req('/api/auth/me')).status === 401);

let apiCookie = '';
await check('POST /api/auth/login (compat) with seeded admin → 200 + frontbase_session cookie', async () => {
    const r = await req('/api/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
    });
    const setCookie = r.headers.get('set-cookie') ?? '';
    apiCookie = setCookie.split(';')[0] ?? '';
    const body = await r.json() as { user?: { email?: string; is_master?: boolean } };
    return r.status === 200 && apiCookie.startsWith('frontbase_session=')
        && body.user?.email === ADMIN.email && body.user?.is_master === true;
});

await check('GET /api/auth/me (compat) WITH session → 200 returns the owner', async () => {
    const r = await req('/api/auth/me', { headers: { cookie: apiCookie } });
    const body = await r.json() as { user?: { email?: string } };
    return r.status === 200 && body.user?.email === ADMIN.email;
});

await check('POST /api/auth/login (compat) wrong password → 401 with the expected detail', async () => {
    const r = await req('/api/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: ADMIN.email, password: 'wrong' }),
    });
    // Invalid credentials return 401 with "Invalid email or password".
    // The
    // error-envelope middleware normalizes the framework's {error:'invalid_credentials'}
    // to that same shape, so a wrong password now answers.
    return r.status === 401 && (await r.json() as { detail?: string }).detail === 'Invalid email or password';
});

// ---- compat API: pages CRUD round-trip ----
await check('POST /api/pages/ → create page → GET list → 200', async () => {
    const create = await req('/api/pages/', {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: apiCookie },
        body: JSON.stringify({ name: 'Smoke Page', slug: 'smoke', title: 'Smoke' }),
    });
    if (create.status !== 201) return false;
    const list = await req('/api/pages/', { headers: { cookie: apiCookie } });
    const body = await list.json() as { data?: unknown[] };
    return list.status === 200 && (body.data?.length ?? 0) >= 1;
});
await check('publishing a page serves it at /<slug> (dynamic eSSR)', async () => {
    const create = await req('/api/pages/', {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: apiCookie },
        body: JSON.stringify({ name: 'Served', slug: 'served', title: 'Served' }),
    });
    const pageId = (await create.json() as { data: { id: string } }).data.id;
    await req(`/api/pages/${pageId}/`, {
        method: 'PUT', headers: { 'content-type': 'application/json', cookie: apiCookie },
        body: JSON.stringify({ name: 'Served', slug: 'served', layoutData: { content: [{ type: 'Heading', props: { content: 'Served live', level: 'h1' } }], root: {} } }),
    });
    const pub = await req(`/api/pages/${pageId}/publish/local-edge/`, { method: 'POST', headers: { cookie: apiCookie } });
    if (pub.status !== 200) return false;
    const r = await req('/served');
    const body = await r.text();
    return r.status === 200 && body.includes('Served live');
});
await check('offline snapshots require an explicit anonymous public page and stop at a private-page gate', async () => {
    const hint = '<meta name="frontbase-offline" content="public-v1">';
    if (!(await (await req('/served')).text()).includes(hint)) return false;
    if ((await (await req('/served?preview=1')).text()).includes(hint)) return false;
    const headers = { 'X-Frontbase-Offline': 'snapshot-v1' };
    const snapshot = await req('/served', {headers});
    const body = await snapshot.text();
    if (body.includes(hint) || snapshot.headers.get('X-Frontbase-Offline') !== 'public-v1'
        || snapshot.headers.get('X-Frontbase-Published-Page') !== 'public'
        || /private|no-store/i.test(snapshot.headers.get('Cache-Control') || '')
        || !body.includes('Served live')) return false;
    for (const response of [
        await req('/served'),
        await req('/served', {headers: {...headers, cookie:apiCookie}}),
        await req('/served', {headers: {...headers, authorization:'Bearer fixture'}}),
        await req('/served?filter=private', {headers}),
        await req('/api/auth/me', {headers}),
        await req('/frontbase-admin/login', {headers}),
    ]) if (response.headers.has('X-Frontbase-Offline')) return false;
    // The private overlay returns HTML with status 200. It must never be mistaken for a public snapshot.
    const visibility = "UPDATE compat_pages SET is_public = ? WHERE tenant_slug = '_root' AND slug = 'served'";
    await smokeRunner.exec(visibility, [0]);
    try {
        const gated = await req('/served', {headers});
        return !(await (await req('/served')).text()).includes(hint)
            && gated.status === 200 && !gated.headers.has('X-Frontbase-Offline')
            && !gated.headers.has('X-Frontbase-Published-Page');
    } finally { await smokeRunner.exec(visibility, [1]); }
});
// ---- builder canvas: /builder/edit/:id must render (regression guard) ----
// This slipped through once (d78b292 mounted the builder at '/builder', doubling
// the prefix to '/builder/builder/...' → 404) because no test hit the route.
await check('GET /builder/edit/:id renders the WYSIWYG canvas (authenticated)', async () => {
    const create = await req('/api/pages/', {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: apiCookie },
        body: JSON.stringify({ name: 'Builder', slug: 'builder-smoke', title: 'Builder' }),
    });
    const pageId = (await create.json() as { data: { id: string } }).data.id;
    const res = await req(`/builder/edit/${pageId}`, { headers: { cookie: apiCookie } });
    const html = await res.text();
    // Full wiring: canvas iframe + injected component tree + the editing-client
    // script tag. If any are missing the panels never build.
    return res.status === 200 && html.includes('id="fb-canvas"') && html.includes('<iframe')
        && html.includes('__FRONTBASE_LAYOUT__') && html.includes('/builder/client.js');
});
await check('GET /builder/edit/:id WITHOUT session → 302 redirect to login', async () => {
    const res = await req('/builder/edit/anything');
    return res.status === 302 && (res.headers.get('location') ?? '').startsWith('/frontbase-admin');
});
// The editing client (tree + property panels) is served at /builder/client.js.
// If this 404s, the canvas template's <script> silently fails and the panels
// never build — the builder shows only a bare iframe. Regression guard.
await check('GET /builder/client.js serves the editing client (authenticated)', async () => {
    const res = await req('/builder/client.js', { headers: { cookie: apiCookie } });
    const ct = res.headers.get('content-type') ?? '';
    return res.status === 200 && ct.includes('javascript') && (await res.text()).length > 1000;
});

// ---- compat API: security endpoints are behind the guard ----
await check('GET /api/auth/security/blocklist WITHOUT session → 401', async () =>
    (await req('/api/auth/security/blocklist')).status === 401);
await check('GET /api/auth/security/blocklist WITH session → 200', async () =>
    (await req('/api/auth/security/blocklist', { headers: { cookie: apiCookie } })).status === 200);
// Audit-trail consistency: a security mutation (WAF) MUST land in the audit log
// that GET /audit-logs reads — same tenant key, same KV bucket. This is the
// framework-side guarantee behind CF-22 #129's audit-logs op; it guards against
// the write/read tenant-key divergence that regressed that op to shape-only.
await check('POST /api/auth/security/waf → audit-logs shows the waf_updated entry', async () => {
    const before = await req('/api/auth/security/audit-logs', { headers: { cookie: apiCookie } });
    const beforeCount = (await before.json() as unknown[]).length;
    const waf = await req('/api/auth/security/waf', {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: apiCookie },
        body: JSON.stringify({ enabled: true }),
    });
    if (waf.status !== 200) return false;
    const after = await req('/api/auth/security/audit-logs', { headers: { cookie: apiCookie } });
    const entries = await after.json() as Array<{ action?: string }>;
    return Array.isArray(entries) && entries.length === beforeCount + 1
        && entries.some((e) => e.action === 'waf_updated');
});
await check('GET /api/edge-engines/active/by-scope/full lists the system edge as default target', async () => {
    const r = await req('/api/edge-engines/active/by-scope/full', { headers: { cookie: apiCookie } });
    const body = await r.json() as Array<{ id?: string; edge_db_id?: string }>;
    return r.status === 200 && Array.isArray(body) && body.length > 0
        && body[0]?.id === 'local-edge' && !!body[0]?.edge_db_id;
});

// ---- Edge Resources: host-declared platform truth ----
// This worker binds only D1: the database tab carries a Cloudflare D1 system
// card linked to the system edge; cache/queue/vector have no backing service,
// so no rows are synthesized (the console renders its honest empty states).
// Guards against the old unconditional "Local SQLite/Redis/BullMQ/libSQL"
// fixtures, which described a self-hosted installation, not this deployment.
await check('GET /api/edge-databases/ shows the Cloudflare D1 system card linked to local-edge', async () => {
    const r = await req('/api/edge-databases/', { headers: { cookie: apiCookie } });
    const rows = await r.json() as Array<{ id?: string; provider?: string; is_system?: boolean; db_url?: string; linked_engines?: Array<{ id?: string }> }>;
    const system = Array.isArray(rows) ? rows.find((row) => row.is_system) : undefined;
    return r.status === 200 && system?.id === 'local-database' && system.provider === 'cloudflare'
        && system.db_url === 'd1://system-d1'
        && system.linked_engines?.[0]?.id === 'local-edge';
});
await check('caches/queues/vectors synthesize no system rows (nothing platform-wired on CF)', async () => {
    for (const path of ['/api/edge-caches/', '/api/edge-queues/', '/api/edge-vectors/']) {
        const r = await req(path, { headers: { cookie: apiCookie } });
        const rows = await r.json() as Array<{ is_system?: boolean }>;
        if (r.status !== 200 || !Array.isArray(rows) || rows.some((row) => row.is_system)) return false;
    }
    return true;
});

// ---- dual wiring: env-declared services surface as system cards ----
// A second engine instance with FRONTBASE_CACHE-style wiring injected (the
// host-side parseEnvServices output): the cache tab gains an "(env)" system
// card, the undeclared queue tab stays honest. The default engine above (no
// env) is the no-system-rows case already checked.
{
    const envEngine = await createCmsEngine({
        runner: sqliteRunner(':memory:'),
        sessionSecret: 'smoke-session-secret-not-for-prod',
        admin: ADMIN,
        assets: assetBinding,
        now: () => '2026-01-01T00:00:00.000Z',
        envServices: { cache: { provider: 'upstash', url: 'https://smoke-cache.upstash.io', token: 'smoke-token' } },
    });
    const ereq = (path: string, init?: RequestInit) => envEngine.fetch(new Request('https://smoke-env.local' + path, init));
    const login = await ereq('/api/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
    });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    await check('env-equipped engine shows the env cache system card; undeclared kinds stay empty', async () => {
        const caches = await ereq('/api/edge-caches/', { headers: { cookie } });
        const cacheRows = await caches.json() as Array<{ is_system?: boolean; name?: string; provider?: string; cache_url?: string }>;
        const card = cacheRows.find((row) => row.is_system);
        if (caches.status !== 200 || !card || card.name !== 'Upstash Redis (env)'
            || card.provider !== 'upstash' || card.cache_url !== 'https://smoke-cache.upstash.io') return false;
        const queues = await ereq('/api/edge-queues/', { headers: { cookie } });
        const queueRows = await queues.json() as Array<{ is_system?: boolean }>;
        return Array.isArray(queueRows) && !queueRows.some((row) => row.is_system);
    });
    // Phase 6 self-aware display: the SAME env wiring names the system engine
    // card's cache binding (env label — nothing is adopted in the registry),
    // while the undeclared queue binding stays null. The card can never claim a
    // backing the worker lacks.
    await check('env cache also names the system engine card binding; queue stays null', async () => {
        const engines = await ereq('/api/edge-engines/', { headers: { cookie } });
        const card = (await engines.json() as Array<{ id?: string; is_system?: boolean; edge_cache_name?: string | null; edge_queue_name?: string | null }>)[0];
        return engines.status === 200 && card?.id === 'local-edge' && card.is_system === true
            && card.edge_cache_name === 'Upstash Redis (env)' && card.edge_queue_name === null;
    });
    // The system-engine health check (/api/health semantics, computed
    // in-process — the worker IS the engine): bindings report the same
    // resolution truth the runtime consumes, and a serverless platform reports
    // no uptime.
    await check('system-engine health-check reports the resolution truth (stateDb/cache ok, unwired kinds honest)', async () => {
        const r = await ereq('/api/edge-engines/local-edge/health-check', { headers: { cookie } });
        const health = await r.json() as {
            status?: string; service?: string; provider?: string; uptime_seconds?: number;
            bindings?: Record<string, { provider?: string; status?: string }>;
        };
        return r.status === 200 && health.status === 'ok' && health.service === 'frontbase-edge'
            && health.provider === 'cloudflare' && !('uptime_seconds' in health)
            && health.bindings?.stateDb?.status === 'ok' && health.bindings.stateDb.provider === 'Cloudflare D1'
            && health.bindings?.cache?.status === 'ok' && health.bindings.cache.provider === 'upstash'
            && health.bindings?.queue?.status === 'not_configured' && health.bindings.queue.provider === 'none'
            && health.bindings?.vector?.status === 'not_configured' && health.bindings.vector.provider === 'none';
    });
}

// ---- RAG pipeline: env-wired embedding + vector → upload → index → search E2E ----
// The full Phase 5 chain: FRONTBASE_EMBEDDING points at an OpenAI-compatible
// /embeddings endpoint, FRONTBASE_VECTOR at a file: libsql store. The outbound
// guard is HTTPS-only (a local http:// origin would be rejected before any
// bytes move), so the engine takes the documented host fetch seam: the guard
// still validates the https:// URL, and the injected fetch reroutes it to the
// local mock server — the injection point production hosts use for
// platform-specific egress, exercised here against real HTTP.
{
    const embedCalls: Array<{ authorization?: string; model?: string }> = [];
    const embedMock = createServer((incoming, res) => {
        const chunks: Buffer[] = [];
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
        incoming.on('end', () => {
            const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { model?: string; input?: string };
            embedCalls.push({ authorization: incoming.headers.authorization, model: body.model });
            // Deterministic word-count embedding — an "apple" query ranks the
            // apple doc first by cosine similarity, no real provider involved.
            const t = String(body.input ?? '').toLowerCase();
            const embedding = [
                (t.match(/apple/g) || []).length,
                (t.match(/banana/g) || []).length,
                (t.match(/cherry/g) || []).length,
                1,
            ];
            res.writeHead(200, { 'content-type': 'application/json' })
                .end(JSON.stringify({ data: [{ embedding }] }));
        });
    });
    await new Promise<void>((resolve) => embedMock.listen(0, '127.0.0.1', resolve));
    const embedOrigin = `http://127.0.0.1:${(embedMock.address() as AddressInfo).port}`;
    const ragDir = mkdtempSync(join(tmpdir(), 'frontbase-smoke-rag-'));
    try {
        const ragRunner = sqliteRunner(':memory:');
        const ragEngine = await createCmsEngine({
            runner: ragRunner,
            sessionSecret: 'rag-smoke-session-secret-not-for-prod',
            admin: ADMIN,
            now: () => '2026-01-01T00:00:00.000Z',
            storageProvider: memoryStorageProvider(),
            envServices: {
                vector: { provider: 'libsql', url: `file:${join(ragDir, 'vectors.db')}` },
                embedding: { provider: 'openai', apiKey: 'smoke-embed-key', model: 'smoke-embed-model', baseUrl: 'https://embed.smoke.example/v1' },
            },
            externalFetch: (input, init) => globalThis.fetch(
                String(input).replace('https://embed.smoke.example', embedOrigin), init),
        });
        const rreq = (path: string, init?: RequestInit) => ragEngine.fetch(new Request('https://rag-smoke.local' + path, init));
        const login = await rreq('/api/auth/login', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
        });
        const ragCookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

        // A store-simulated bucket ('local' provider — the console's no-provider
        // shape) plus one text file, seeded the way the storage panel would.
        const cipher = await createSecretCipher('rag-smoke-session-secret-not-for-prod');
        await new Phase2Store(ragRunner, '_root', cipher).upsertBucket(
            { id: 'smoke-rag-docs', name: 'smoke-rag-docs' }, '2026-01-01T00:00:00.000Z');

        await check('rag: text file uploads into the local bucket (env-fallback storage)', async () => {
            const form = new FormData();
            form.append('file', new File([new TextEncoder().encode('apple apple apple '.repeat(10))], 'apple.md', { type: 'text/markdown' }));
            form.append('provider_id', '');
            form.append('bucket', 'smoke-rag-docs');
            form.append('path', 'docs/apple.md');
            const r = await rreq('/api/storage/upload', { method: 'POST', headers: { cookie: ragCookie }, body: form });
            const body = await r.json() as { success?: boolean; path?: string };
            return r.status === 200 && body.success === true && body.path === 'docs/apple.md';
        });
        await check('rag: POST /api/rag/index runs inline (no queue) and indexes the chunk', async () => {
            const r = await rreq('/api/rag/index', {
                method: 'POST', headers: { 'content-type': 'application/json', cookie: ragCookie },
                body: JSON.stringify({ bucketId: 'smoke-rag-docs' }),
            });
            const body = await r.json() as { success?: boolean; queued?: boolean; files_seen?: number; files_indexed?: number; chunks_indexed?: number };
            return r.status === 200 && body.success === true && body.queued === false
                && body.files_seen === 1 && body.files_indexed === 1 && body.chunks_indexed === 1;
        });
        await check('rag: POST /api/rag/search ranks the indexed chunk for the query', async () => {
            const r = await rreq('/api/rag/search', {
                method: 'POST', headers: { 'content-type': 'application/json', cookie: ragCookie },
                body: JSON.stringify({ query: 'apple', limit: 5 }),
            });
            const body = await r.json() as { success?: boolean; results?: Array<{ chunk_id?: string; source?: { bucket?: string; path?: string }; metadata?: { tenant_id?: string } }> };
            return r.status === 200 && body.success === true
                && body.results?.length === 1
                && body.results[0]?.chunk_id === 'docs_apple_md_chunk_0'
                && body.results[0]?.source?.bucket === 'smoke-rag-docs'
                && body.results[0]?.source?.path === 'docs/apple.md'
                && body.results[0]?.metadata?.tenant_id === '_root';
        });
        await check('rag: the embedding wire carried the Bearer key and model (index + search)', async () =>
            // Exactly two embeds: one chunk at index time, one query at search time.
            embedCalls.length === 2
            && embedCalls.every((c) => c.authorization === 'Bearer smoke-embed-key')
            && embedCalls.every((c) => c.model === 'smoke-embed-model'));
    } finally {
        embedMock.close();
        try { rmSync(ragDir, { recursive: true, force: true }); } catch { /* open libsql handle — tmpdir sweep */ }
    }
}

// ---- engine import tier gate: the engine_imports plan feature flag ----
// The framework ships gated by default (no plan → community): the paste-in
// unsupported transfer stays refused even when the operator assigns a plan
// carrying the import flag through the native plans API.
await check('GET /api/tenants/me/plan reports the community plan (MyPlanResponse shape)', async () => {
    const r = await req('/api/tenants/me/plan', { headers: { cookie: apiCookie } });
    const body = await r.json() as { plan?: { slug?: string }; limits?: Record<string, unknown>; pending_request?: unknown };
    return r.status === 200 && body.plan?.slug === 'community'
        && body.limits !== undefined && body.pending_request === null;
});
await check('engine transfer refuses safely before and after a plan upgrade', async () => {
    const authed = { 'content-type': 'application/json', cookie: apiCookie } as const;
    const created = await req('/api/edge-engines/', {
        method: 'POST', headers: authed,
        body: JSON.stringify({ name: 'Smoke Portable', url: 'https://engine.example' }),
    });
    if (created.status !== 201) return false;
    const engineId = ((await created.json()) as { id?: string }).id;
    const exported = await req(`/api/edge-engines/${engineId}/export`, {
        method: 'POST', headers: authed, body: JSON.stringify({ passphrase: 'correct-horse' }),
    });
    const exportBody = await exported.json() as { bundle?: string; code?: string };
    if (exported.status !== 501 || exportBody.code !== 'engine_transfer_unsupported' || exportBody.bundle !== undefined) return false;
    const bundle = 'synthetic-unsupported-transfer';
    const deny = await req('/api/edge-engines/import', {
        method: 'POST', headers: authed, body: JSON.stringify({ bundle, passphrase: 'correct-horse' }),
    });
    if (deny.status !== 501 || ((await deny.json()) as { code?: string }).code !== 'engine_transfer_unsupported') {
        return false;
    }
    // Plan upgrade: the API-shaped admin plans surface (the console's
    // Subscription Plans editor talks to the same paths).
    const unlock = await req('/api/admin/plans', {
        method: 'POST', headers: authed,
        body: JSON.stringify({ slug: 'pro', name: 'Pro', limits: { engine_imports: true } }),
    });
    if (unlock.status !== 201) return false;
    const allow = await req('/api/edge-engines/import', {
        method: 'POST', headers: authed, body: JSON.stringify({ bundle, passphrase: 'correct-horse' }),
    });
    const allowed = await allow.json() as { code?: string; engine_id?: string; confirm_secret?: string };
    return allow.status === 501 && allowed.code === 'engine_transfer_unsupported'
        && allowed.engine_id === undefined && allowed.confirm_secret === undefined;
});

// ---- storage: provider-configured byte transfer (out-of-the-box S3/R2) ----
// Regression guard for the 503-everywhere gap: byte-transfer ops must resolve a
// live client from the storage_providers record (credentials live on the
// connected account, encrypted at rest) instead of requiring env-wired
// STORAGE_* vars. A local S3-mock receives the signed requests, so the whole
// chain — provider record → EdgeResource decrypt → SigV4 sign → fetch →
// presign — runs for real.
{
    const objects = new Map<string, { bytes: Uint8Array; contentType?: string; authorization?: string }>();
    const buckets = new Set<string>(['smoke-bucket']);
    const s3mock = createServer((incoming, res) => {
        const url = new URL(incoming.url ?? '/', 'http://s3mock.local');
        const key = url.pathname.replace(/^\/+/, '');
        if (incoming.method === 'PUT' && !key.includes('/')) {
            buckets.add(key); // bucket create = PUT /{bucket}
            res.writeHead(200).end();
        } else if (incoming.method === 'PUT') {
            const chunks: Buffer[] = [];
            incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
            incoming.on('end', () => {
                // CopyObject (server-side move) — x-amz-copy-source carries the
                // source, the body is unused.
                const copySource = incoming.headers['x-amz-copy-source'];
                if (typeof copySource === 'string') {
                    const src = objects.get(copySource.replace(/^\/+/, ''));
                    if (!src) { res.writeHead(404).end('NoSuchKey'); return; }
                    objects.set(key, src);
                } else {
                    objects.set(key, {
                        bytes: new Uint8Array(Buffer.concat(chunks)),
                        contentType: incoming.headers['content-type'],
                        authorization: incoming.headers.authorization,
                    });
                }
                res.writeHead(200).end();
            });
        } else if (incoming.method === 'GET' && url.searchParams.get('list-type') === '2') {
            // ListObjectsV2 — Contents for files, CommonPrefixes for delimiter folders.
            const bucket = key;
            const prefix = url.searchParams.get('prefix') ?? '';
            const scoped = [...objects.keys()].filter((k) => k.startsWith(`${bucket}/`));
            const contents = scoped.filter((k) => {
                const rel = k.slice(bucket.length + 1);
                if (!rel.startsWith(prefix)) return false;
                const rest = rel.slice(prefix.length);
                return rest !== '' && !rest.includes('/');
            });
            const folders = new Set<string>();
            for (const k of scoped) {
                const rel = k.slice(bucket.length + 1);
                if (!rel.startsWith(prefix)) continue;
                const rest = rel.slice(prefix.length);
                const slash = rest.indexOf('/');
                if (slash > 0) folders.add(rest.slice(0, slash + 1));
            }
            const xml = '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>'
                + `<Name>${bucket}</Name><Prefix>${prefix}</Prefix><KeyCount>${contents.length + folders.size}</KeyCount>`
                + contents.map((k) => `<Contents><Key>${k.slice(bucket.length + 1)}</Key><Size>${objects.get(k)!.bytes.length}</Size><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>`).join('')
                + [...folders].map((p) => `<CommonPrefixes><Prefix>${p}</Prefix></CommonPrefixes>`).join('')
                + '</ListBucketResult>';
            res.writeHead(200, { 'content-type': 'application/xml' }).end(xml);
        } else if (incoming.method === 'GET' && !key) {
            // ListBuckets
            const xml = '<?xml version="1.0" encoding="UTF-8"?><ListAllMyBucketsResult><Buckets>'
                + [...buckets].map((b) => `<Bucket><Name>${b}</Name></Bucket>`).join('')
                + '</Buckets></ListAllMyBucketsResult>';
            res.writeHead(200, { 'content-type': 'application/xml' }).end(xml);
        } else if (incoming.method === 'GET') {
            const obj = objects.get(key);
            if (!obj) { res.writeHead(404).end('not_found'); return; }
            res.writeHead(200, { 'content-type': obj.contentType ?? 'application/octet-stream' }).end(obj.bytes);
        } else if (incoming.method === 'DELETE') {
            if (!key.includes('/')) buckets.delete(key);
            objects.delete(key);
            res.writeHead(204).end();
        } else {
            res.writeHead(405).end();
        }
    });
    await new Promise<void>((resolve) => s3mock.listen(0, '127.0.0.1', resolve));
    const s3Endpoint = 'https://storage-fixture.example.com';
    const localEndpoint = `http://127.0.0.1:${(s3mock.address() as AddressInfo).port}`;
    let signedRequests = 0;
    storageTransport = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.origin !== s3Endpoint) throw new Error('unexpected_storage_fixture_destination');
        if (init?.redirect !== 'manual') throw new Error('storage_fixture_requires_guarded_transport');
        const headers = new Headers(init?.headers);
        const authorization = headers.get('authorization');
        if (authorization) {
            // Independently verify the signature against the PUBLIC HTTPS identity
            // before rewriting the test wire destination. This mock is not an S3
            // service and merely observing an Authorization prefix is insufficient.
            const match = authorization.match(/^AWS4-HMAC-SHA256 Credential=smoke-key\/([^,]+), SignedHeaders=([^,]+), Signature=([a-f0-9]{64})$/);
            if (!match) throw new Error('invalid_fixture_authorization');
            const [, scope, signedHeaders, signature] = match;
            const canonicalHeaders = signedHeaders!.split(';').map(name => `${name}:${name === 'host' ? url.host : headers.get(name)}\n`).join('');
            const hash = (value: string) => createHash('sha256').update(value).digest('hex');
            const canonical = [init?.method ?? 'GET', url.pathname, url.search.slice(1), canonicalHeaders, signedHeaders, headers.get('x-amz-content-sha256')].join('\n');
            const [date, region, service, terminal] = scope!.split('/');
            const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
            const signingKey = hmac(hmac(hmac(hmac('AWS4smoke-secret', date!), region!), service!), terminal!);
            const expected = createHmac('sha256', signingKey).update(['AWS4-HMAC-SHA256', headers.get('x-amz-date'), scope, hash(canonical)].join('\n')).digest('hex');
            if (signature !== expected) throw new Error('invalid_fixture_sigv4_signature');
            signedRequests++;
        }
        // Rewrite only the test transport destination AFTER the real guard/signature.
        // Validate the signed public Host above; this local mock does not verify Host.
        // Never send fixture credentials to the internet.
        return fetch(localEndpoint + url.pathname + url.search, init);
    };
    try {
        // Connect an S3 account (the console's ConnectProviderDialog payload)…
        const authed = { 'content-type': 'application/json', cookie: apiCookie } as const;
        const account = await req('/api/edge-providers/', {
            method: 'POST', headers: authed,
            body: JSON.stringify({
                name: 'Smoke S3', provider: 's3',
                provider_credentials: { access_key_id: 'smoke-key', secret_access_key: 'smoke-secret', endpoint: s3Endpoint },
            }),
        });
        const accountId = (await account.json() as { id?: string }).id;
        // …promote it to a storage provider (the StoragePanel payload)…
        const provider = await req('/api/storage/providers/', {
            method: 'POST', headers: authed,
            body: JSON.stringify({ provider_account_id: accountId, name: 'Smoke Storage' }),
        });
        const providerId = (await provider.json() as { id?: string }).id;

        await check('storage: s3 bucket create reaches the host as a signed PUT', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/buckets?provider_id=${providerId}`, {
                method: 'POST', headers: authed,
                body: JSON.stringify({ name: 'smoke-bucket', public: false }),
            });
            const body = await r.json() as { success?: boolean; bucket?: { id?: string } };
            return r.status === 200 && body.success === true && body.bucket?.id === 'smoke-bucket' && buckets.has('smoke-bucket');
        });
        await check('storage: s3 bucket list parses the ListBuckets XML', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/buckets?provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const body = await r.json() as { success?: boolean; buckets?: Array<{ id?: string; provider?: string }> };
            return r.status === 200 && body.success === true
                && body.buckets?.some((b) => b.id === 'smoke-bucket' && b.provider === 'S3') === true;
        });
        await check('storage: upload resolves a client from stored (encrypted) credentials — no env vars', async () => {
            if (!providerId) return false;
            const form = new FormData();
            form.append('file', new File([new TextEncoder().encode('storage-smoke-bytes')], 'hello.txt', { type: 'text/plain' }));
            form.append('provider_id', providerId);
            form.append('bucket', 'smoke-bucket');
            // Console shape (useStorageMutations): bucket-relative, no leading slash.
            form.append('path', 'smoke/hello.txt');
            const r = await req('/api/storage/upload', { method: 'POST', headers: { cookie: apiCookie }, body: form });
            const body = await r.json() as { success?: boolean; path?: string; publicUrl?: string };
            return r.status === 200 && body.success === true && body.path === 'smoke/hello.txt'
                && body.publicUrl === `${s3Endpoint}/smoke-bucket/smoke/hello.txt`;
        });
        await check('storage: the upload reached the S3 host as a SigV4-signed PUT', async () => {
            const obj = objects.get('smoke-bucket/smoke/hello.txt');
            return !!obj && new TextDecoder().decode(obj.bytes) === 'storage-smoke-bytes'
                && (obj.authorization ?? '').startsWith('AWS4-HMAC-SHA256 Credential=smoke-key/')
                && signedRequests > 0;
        });
        await check('storage: signed-url presigns through the resolved client and the URL round-trips', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/signed-url?provider_id=${providerId}&bucket=smoke-bucket&path=${encodeURIComponent('/smoke/hello.txt')}`, { headers: { cookie: apiCookie } });
            const body = await r.json() as { success?: boolean; signedUrl?: string };
            if (r.status !== 200 || body.success !== true || !body.signedUrl?.includes('X-Amz-Signature')) return false;
            const direct = await storageTransport!(body.signedUrl, { redirect: 'manual' });
            return direct.status === 200 && (await direct.text()) === 'storage-smoke-bytes';
        });
        await check('storage: s3 file list uses ListObjectsV2 (delimiter folders, sizes)', async () => {
            if (!providerId) return false;
            const top = await req(`/api/storage/list?bucket=smoke-bucket&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const topBody = await top.json() as { success?: boolean; files?: Array<{ name?: string; isFolder?: boolean }>; total?: number };
            if (top.status !== 200 || topBody.success !== true) return false;
            if (!topBody.files?.some((f) => f.name === 'smoke' && f.isFolder === true)) return false;
            const nested = await req(`/api/storage/list?bucket=smoke-bucket&path=smoke&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const nestedBody = await nested.json() as { files?: Array<{ name?: string; isFolder?: boolean; size?: number }> };
            return nested.status === 200
                && nestedBody.files?.some((f) => f.name === 'hello.txt' && f.isFolder === false && f.size === 'storage-smoke-bytes'.length) === true;
        });
        await check('storage: console-shape move is a server-side copy+delete and the folder opens', async () => {
            if (!providerId) return false;
            // Exactly the FileBrowser's payload: {sourceKey, destinationKey,
            // sourceBucket, destBucket, provider_id} — no `bucket` key, no file id.
            const r = await req('/api/storage/move', {
                method: 'POST', headers: authed,
                body: JSON.stringify({
                    sourceKey: 'smoke/hello.txt', destinationKey: 'smoke/moved.txt',
                    sourceBucket: 'smoke-bucket', destBucket: 'smoke-bucket', provider_id: providerId,
                }),
            });
            const body = await r.json() as { success?: boolean; message?: string };
            if (r.status !== 200 || body.success !== true || body.message !== 'File moved') return false;
            if (objects.has('smoke-bucket/smoke/hello.txt') || !objects.has('smoke-bucket/smoke/moved.txt')) return false;
            // The moved bytes must survive the copy (not an empty overwrite).
            if (new TextDecoder().decode(objects.get('smoke-bucket/smoke/moved.txt')!.bytes) !== 'storage-smoke-bytes') return false;
            // Folder-open: list with path=smoke shows the renamed file.
            const nested = await req(`/api/storage/list?bucket=smoke-bucket&path=smoke&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const nestedBody = await nested.json() as { files?: Array<{ name?: string }> };
            return nested.status === 200 && nestedBody.files?.some((f) => f.name === 'moved.txt') === true;
        });
        await check('storage: console-shape delete uses the list response id (bucket-relative key)', async () => {
            if (!providerId) return false;
            // Single delete sends [file.id] — the id from the list response.
            const listed = await req(`/api/storage/list?bucket=smoke-bucket&path=smoke&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const entry = ((await listed.json() as { files?: Array<{ id?: string; name?: string }> }).files ?? []).find((f) => f.name === 'moved.txt');
            if (!entry?.id) return false;
            const r = await req('/api/storage/delete', {
                method: 'DELETE', headers: authed,
                body: JSON.stringify({ paths: [entry.id], bucket: 'smoke-bucket', provider_id: providerId }),
            });
            const body = await r.json() as { success?: boolean; message?: string };
            if (r.status !== 200 || body.success !== true || body.message !== undefined) return false;
            const probe = await storageTransport!(s3Endpoint + '/smoke-bucket/smoke/moved.txt', { redirect: 'manual' });
            return probe.status === 404;
        });
        await check('storage: unknown provider_id → 404 with the expected detail', async () => {
            const r = await req('/api/storage/signed-url?provider_id=does-not-exist&bucket=b&path=p', { headers: { cookie: apiCookie } });
            const body = await r.json() as { detail?: string };
            return r.status === 404 && body.detail?.includes('not found') === true;
        });
        await check('storage: adapter-less provider type → 400 (unregistered provider)', async () => {
            if (!accountId) return false;
            const na = await req('/api/storage/providers/', {
                method: 'POST', headers: authed,
                body: JSON.stringify({ provider_account_id: accountId, name: 'No Adapter', provider: 'vercel' }),
            });
            const naId = (await na.json() as { id?: string }).id;
            const r = await req(`/api/storage/signed-url?provider_id=${naId}&bucket=b&path=p`, { headers: { cookie: apiCookie } });
            const body = await r.json() as { detail?: string };
            return r.status === 400 && body.detail === "No storage adapter for provider type 'vercel'";
        });
        await check('storage: missing provider_id → 422 (provider_id is required)', async () => {
            const r = await req('/api/storage/signed-url?bucket=b&path=p', { headers: { cookie: apiCookie } });
            const body = await r.json() as { detail?: Array<{ loc?: string[] }> };
            return r.status === 422 && Array.isArray(body.detail)
                && body.detail.some((d) => d.loc?.join('.') === 'query.provider_id');
        });
    } finally {
        storageTransport = undefined;
        s3mock.close();
    }
}

// The live frontbase-site flow: provider type 'supabase' with credentials from
// connect-time enrichment (api_url + service_role_key on the EdgeResource).
// A local mock of the Supabase Storage REST surface proves the adapter's
// request shapes — Bearer headers, object/sign → absolutized URL, prefixes
// delete — without touching a real project.
{
    const objects = new Map<string, { bytes: Uint8Array; contentType?: string; authorization?: string }>();
    const buckets = new Map<string, { name: string; public: boolean }>();
    const supaMock = createServer((incoming, res) => {
        const path = (incoming.url ?? '/').split('?')[0];
        const readBody = () => new Promise<Buffer>((resolve) => {
            const chunks: Buffer[] = [];
            incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
            incoming.on('end', () => resolve(Buffer.concat(chunks)));
        });
        const json = (code: number, body: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
        // Path segments are per-segment encoded by the adapter — decode back.
        const objectKey = (prefix: string) => path.slice(prefix.length).split('/').map(decodeURIComponent).join('/');
        if (path === '/storage/v1/bucket') {
            if (incoming.method === 'GET') {
                json(200, [...buckets.entries()].map(([id, b]) => ({ id, name: b.name, public: b.public, created_at: '2026-01-01T00:00:00Z' })));
            } else if (incoming.method === 'POST') {
                void readBody().then((buf) => {
                    const b = JSON.parse(buf.toString() || '{}') as { id?: string; name?: string; public?: boolean };
                    buckets.set(String(b.id ?? b.name ?? ''), { name: String(b.name ?? b.id ?? ''), public: Boolean(b.public) });
                    json(200, { name: String(b.name ?? b.id ?? '') });
                });
            } else {
                res.writeHead(405).end();
            }
        } else if (path.startsWith('/storage/v1/bucket/')) {
            const id = decodeURIComponent(path.slice('/storage/v1/bucket/'.length));
            if (incoming.method === 'GET') {
                const b = buckets.get(id);
                if (b) json(200, { id, name: b.name, public: b.public });
                else json(404, { message: 'Bucket not found' });
            } else if (incoming.method === 'PUT') {
                void readBody().then((buf) => {
                    const b = buckets.get(id);
                    if (b) b.public = Boolean((JSON.parse(buf.toString() || '{}') as { public?: boolean }).public);
                    json(200, {});
                });
            } else if (incoming.method === 'DELETE') {
                buckets.delete(id);
                json(200, {});
            } else if (incoming.method === 'POST' && id.endsWith('/empty')) {
                const bucketId = id.slice(0, -'/empty'.length);
                for (const k of [...objects.keys()]) if (k.startsWith(`${bucketId}/`)) objects.delete(k);
                json(200, {});
            } else {
                res.writeHead(405).end();
            }
        } else if (incoming.method === 'POST' && path.startsWith('/storage/v1/object/list/')) {
            void readBody().then((buf) => {
                const prefix = ((JSON.parse(buf.toString() || '{}') as { prefix?: string }).prefix ?? '').replace(/^\/+|\/+$/g, '');
                const bucket = decodeURIComponent(path.slice('/storage/v1/object/list/'.length));
                const entries: Array<Record<string, unknown>> = [];
                const folders = new Set<string>();
                for (const [k, obj] of objects) {
                    if (!k.startsWith(`${bucket}/`)) continue;
                    const rel = k.slice(bucket.length + 1);
                    if (prefix && !rel.startsWith(`${prefix}/`)) continue;
                    const rest = prefix ? rel.slice(prefix.length + 1) : rel;
                    if (rest.includes('/')) { folders.add(rest.split('/')[0]); continue; }
                    // Real Supabase shape: id is the BUCKET-RELATIVE key — the
                    // console's single-delete and folder navigation rely on it.
                    entries.push({
                        name: rest, id: rel,
                        updated_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z',
                        metadata: { size: obj.bytes.length, mimetype: obj.contentType ?? 'application/octet-stream' },
                    });
                }
                // Folder ids carry a trailing slash (the console deletes folders by id).
                for (const f of folders) entries.push({ name: f, id: `${prefix ? `${prefix}/` : ''}${f}/` });
                json(200, entries);
            });
        } else if (incoming.method === 'POST' && path === '/storage/v1/object/move') {
            void readBody().then((buf) => {
                const { bucketId, sourceKey, destinationKey } = JSON.parse(buf.toString() || '{}') as {
                    bucketId?: string; sourceKey?: string; destinationKey?: string;
                };
                if (!bucketId || !sourceKey || !destinationKey) { json(400, { message: 'missing fields' }); return; }
                const from = `${bucketId}/${sourceKey.replace(/^\/+/, '')}`;
                const to = `${bucketId}/${destinationKey.replace(/^\/+/, '')}`;
                if (!objects.has(from)) { json(404, { message: 'Object not found' }); return; }
                objects.set(to, objects.get(from)!);
                objects.delete(from);
                json(200, { message: 'Successfully moved' });
            });
        } else if (incoming.method === 'POST' && path.startsWith('/storage/v1/object/sign/')) {
            res.writeHead(200, { 'content-type': 'application/json' })
                .end(JSON.stringify({ signedURL: `${path}?token=smoke` }));
        } else if (incoming.method === 'POST' && path.startsWith('/storage/v1/object/')) {
            void readBody().then((buf) => {
                objects.set(objectKey('/storage/v1/object/'), {
                    bytes: new Uint8Array(buf),
                    contentType: incoming.headers['content-type'],
                    authorization: incoming.headers.authorization,
                });
                res.writeHead(200).end();
            });
        } else if (incoming.method === 'GET' && path.startsWith('/storage/v1/object/public/')) {
            // Public object serving: /object/public/{bucket}/{key}
            const key = objectKey('/storage/v1/object/public/');
            const obj = objects.get(key);
            if (!obj) { res.writeHead(404).end(); return; }
            res.writeHead(200, { 'content-type': obj.contentType ?? 'application/octet-stream' }).end(obj.bytes);
        } else if (incoming.method === 'GET' && (path.startsWith('/storage/v1/object/sign/') || path.startsWith('/storage/v1/object/'))) {
            const key = path.startsWith('/storage/v1/object/sign/')
                ? objectKey('/storage/v1/object/sign/')
                : objectKey('/storage/v1/object/');
            const obj = objects.get(key);
            if (!obj) { res.writeHead(404).end(); return; }
            res.writeHead(200, { 'content-type': obj.contentType ?? 'application/octet-stream' }).end(obj.bytes);
        } else if (incoming.method === 'DELETE' && path.startsWith('/storage/v1/object/')) {
            void readBody().then((buf) => {
                const prefixes = (JSON.parse(buf.toString() || '{}') as { prefixes?: string[] }).prefixes ?? [];
                const bucket = objectKey('/storage/v1/object/');
                for (const rawPrefix of prefixes) {
                    const prefix = rawPrefix.replace(/^\/+/, '');
                    // Real Supabase semantics: a trailing slash deletes the subtree.
                    if (prefix.endsWith('/')) {
                        const base = `${bucket}/${prefix.slice(0, -1)}`;
                        for (const k of [...objects.keys()]) {
                            if (k === base || k.startsWith(`${base}/`)) objects.delete(k);
                        }
                    } else {
                        objects.delete(`${bucket}/${prefix}`);
                    }
                }
                res.writeHead(200).end();
            });
        } else {
            res.writeHead(405).end();
        }
    });
    await new Promise<void>((resolve) => supaMock.listen(0, '127.0.0.1', resolve));
    const supaOrigin = 'https://storage-fixture.supabase.co';
    const localOrigin = `http://127.0.0.1:${(supaMock.address() as AddressInfo).port}`;
    const fixtureFetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.origin !== supaOrigin) throw new Error('unexpected_supabase_fixture_destination');
        return fetch(localOrigin + url.pathname + url.search, init);
    };
    storageTransport = async (input, init) => {
        if (init?.redirect !== 'manual') throw new Error('storage_fixture_requires_guarded_transport');
        const headers = new Headers(init.headers);
        if (headers.get('authorization') !== 'Bearer smoke-service-key'
            || headers.get('apikey') !== 'smoke-service-key') throw new Error('missing_supabase_fixture_authorization');
        return fixtureFetch(input, init);
    };
    try {
        const authed = { 'content-type': 'application/json', cookie: apiCookie } as const;
        // Connect a supabase account the way enrichment leaves it: api_url + the
        // service-role key stored on the EdgeResource (no PAT → enricher no-ops).
        const account = await req('/api/edge-providers/', {
            method: 'POST', headers: authed,
            body: JSON.stringify({
                name: 'Smoke Supabase', provider: 'supabase',
                provider_credentials: { api_url: supaOrigin, service_role_key: 'smoke-service-key' },
            }),
        });
        const accountId = (await account.json() as { id?: string }).id;
        const provider = await req('/api/storage/providers/', {
            method: 'POST', headers: authed,
            body: JSON.stringify({ provider_account_id: accountId, name: 'Smoke Supabase Storage' }),
        });
        const providerId = (await provider.json() as { id?: string }).id;
        let publicUrl = '';

        await check('storage: supabase bucket create reaches the real API', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/buckets?provider_id=${providerId}`, {
                method: 'POST', headers: authed,
                body: JSON.stringify({ name: 'frontbase-assets', public: true }),
            });
            const body = await r.json() as { success?: boolean; bucket?: { id?: string } };
            return r.status === 200 && body.success === true && body.bucket?.id === 'frontbase-assets' && buckets.has('frontbase-assets');
        });
        await check('storage: supabase bucket list comes from the provider (labeled)', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/buckets?provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const body = await r.json() as { success?: boolean; buckets?: Array<{ id?: string; name?: string; provider?: string; public?: boolean }> };
            const entry = body.buckets?.find((b) => b.id === 'frontbase-assets');
            return r.status === 200 && body.success === true
                && !!entry && entry.provider === 'Supabase' && entry.public === true;
        });
        await check('storage: supabase upload resolves the service-role client (no more registry-miss 400)', async () => {
            if (!providerId) return false;
            const form = new FormData();
            form.append('file', new File([new TextEncoder().encode('supabase-smoke-bytes')], 'hello.txt', { type: 'text/plain' }));
            form.append('provider_id', providerId);
            form.append('bucket', 'frontbase-assets');
            // Console shape (useStorageMutations): bucket-relative, no leading slash.
            form.append('path', 'smoke/hello.txt');
            const r = await req('/api/storage/upload', { method: 'POST', headers: { cookie: apiCookie }, body: form });
            const body = await r.json() as { success?: boolean; path?: string; publicUrl?: string };
            publicUrl = body.publicUrl ?? '';
            return r.status === 200 && body.success === true && body.path === 'smoke/hello.txt'
                && publicUrl === `${supaOrigin}/storage/v1/object/public/frontbase-assets/smoke/hello.txt`;
        });
        await check('storage: supabase PUT carried the Bearer service key and exact bytes', async () => {
            const obj = objects.get('frontbase-assets/smoke/hello.txt');
            return !!obj && new TextDecoder().decode(obj.bytes) === 'supabase-smoke-bytes'
                && obj.authorization === 'Bearer smoke-service-key';
        });
        await check('storage: supabase public URL round-trips through /object/public', async () => {
            if (!publicUrl) return false;
            const direct = await fixtureFetch(publicUrl);
            return direct.status === 200 && (await direct.text()) === 'supabase-smoke-bytes';
        });
        await check('storage: supabase public-url endpoint returns the expected shape', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/public-url?provider_id=${providerId}&bucket=frontbase-assets&path=${encodeURIComponent('smoke/hello.txt')}`, { headers: { cookie: apiCookie } });
            const body = await r.json() as { success?: boolean; publicUrl?: string };
            return r.status === 200 && body.success === true
                && body.publicUrl === `${supaOrigin}/storage/v1/object/public/frontbase-assets/smoke/hello.txt`;
        });
        await check('storage: supabase signed-url endpoint returns the expected shape', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/signed-url?provider_id=${providerId}&bucket=frontbase-assets&path=${encodeURIComponent('smoke/hello.txt')}`, { headers: { cookie: apiCookie } });
            const body = await r.json() as { success?: boolean; signedUrl?: string };
            if (r.status !== 200 || body.success !== true || !body.signedUrl?.startsWith(supaOrigin)) return false;
            const direct = await fixtureFetch(body.signedUrl);
            return direct.status === 200 && (await direct.text()) === 'supabase-smoke-bytes';
        });
        await check('storage: supabase file list reflects provider objects', async () => {
            if (!providerId) return false;
            const top = await req(`/api/storage/list?bucket=frontbase-assets&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const topBody = await top.json() as { success?: boolean; files?: Array<{ name?: string; isFolder?: boolean }> };
            if (top.status !== 200 || topBody.success !== true) return false;
            if (!topBody.files?.some((f) => f.name === 'smoke' && f.isFolder === true)) return false;
            const nested = await req(`/api/storage/list?bucket=frontbase-assets&path=smoke&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const nestedBody = await nested.json() as { files?: Array<{ name?: string; isFolder?: boolean; size?: number; mimetype?: string | null }>; total?: number };
            return nested.status === 200 && (nestedBody.total ?? 0) >= 1
                && nestedBody.files?.some((f) => f.name === 'hello.txt' && f.isFolder === false
                    && f.size === 'supabase-smoke-bytes'.length && f.mimetype === 'text/plain') === true;
        });
        await check('storage: supabase create-folder writes the .folder marker', async () => {
            if (!providerId) return false;
            const r = await req('/api/storage/create-folder', {
                method: 'POST', headers: authed,
                body: JSON.stringify({ bucket: 'frontbase-assets', folderPath: 'new-folder', provider_id: providerId }),
            });
            const marker = objects.get('frontbase-assets/new-folder/.folder');
            return r.status === 200
                && !!marker && marker.bytes.length === 0 && marker.contentType === 'application/x-directory';
        });
        // ---- the live console flow, replayed with the console's exact payloads ----
        // (FileBrowser: create folder → upload at root → move into folder → open
        // folder → delete by the list response's id)
        await check('storage: console flow — move file into folder, then the folder opens', async () => {
            if (!providerId) return false;
            const folder = await req('/api/storage/create-folder', {
                method: 'POST', headers: authed,
                body: JSON.stringify({ bucket: 'frontbase-assets', folderPath: 'docs', provider_id: providerId }),
            });
            if (folder.status !== 200) return false;
            const form = new FormData();
            form.append('file', new File([new TextEncoder().encode('greeting-bytes')], 'greeting.txt', { type: 'text/plain' }));
            form.append('provider_id', providerId);
            form.append('bucket', 'frontbase-assets');
            form.append('path', 'greeting.txt'); // root upload — the console's no-prefix shape
            const upload = await req('/api/storage/upload', { method: 'POST', headers: { cookie: apiCookie }, body: form });
            if (upload.status !== 200) return false;
            // The FileBrowser's move payload: sourceKey/destinationKey plus BOTH
            // buckets — no `bucket` key, no file id.
            const move = await req('/api/storage/move', {
                method: 'POST', headers: authed,
                body: JSON.stringify({
                    sourceKey: 'greeting.txt', destinationKey: 'docs/greeting.txt',
                    sourceBucket: 'frontbase-assets', destBucket: 'frontbase-assets', provider_id: providerId,
                }),
            });
            const moveBody = await move.json() as { success?: boolean; message?: string };
            if (move.status !== 200 || moveBody.success !== true || moveBody.message !== 'File moved') return false;
            if (objects.has('frontbase-assets/greeting.txt') || !objects.has('frontbase-assets/docs/greeting.txt')) return false;
            // Folder open: list with path=docs must show the moved file.
            const open = await req(`/api/storage/list?bucket=frontbase-assets&path=docs&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const openBody = await open.json() as { success?: boolean; files?: Array<{ name?: string; id?: string; isFolder?: boolean }> };
            const entry = openBody.files?.find((f) => f.name === 'greeting.txt');
            return open.status === 200 && openBody.success === true
                && !!entry && entry.isFolder === false && entry.id === 'docs/greeting.txt';
        });
        await check('storage: console flow — single delete sends [file.id] and the object disappears', async () => {
            if (!providerId) return false;
            const listed = await req(`/api/storage/list?bucket=frontbase-assets&path=docs&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const entry = ((await listed.json() as { files?: Array<{ id?: string; name?: string }> }).files ?? []).find((f) => f.name === 'greeting.txt');
            if (!entry?.id) return false;
            const r = await req('/api/storage/delete', {
                method: 'DELETE', headers: authed,
                body: JSON.stringify({ paths: [entry.id], bucket: 'frontbase-assets', provider_id: providerId }),
            });
            const body = await r.json() as { success?: boolean; message?: string };
            return r.status === 200 && body.success === true && body.message === undefined
                && !objects.has('frontbase-assets/docs/greeting.txt');
        });
        await check('storage: console flow — folder delete by trailing-slash id removes the subtree', async () => {
            if (!providerId) return false;
            // Put something inside new-folder first, then delete the folder by id.
            const form = new FormData();
            form.append('file', new File([new TextEncoder().encode('nested')], 'nested.txt', { type: 'text/plain' }));
            form.append('provider_id', providerId);
            form.append('bucket', 'frontbase-assets');
            form.append('path', 'new-folder/nested.txt');
            const upload = await req('/api/storage/upload', { method: 'POST', headers: { cookie: apiCookie }, body: form });
            if (upload.status !== 200) return false;
            const listed = await req(`/api/storage/list?bucket=frontbase-assets&provider_id=${providerId}`, { headers: { cookie: apiCookie } });
            const folder = ((await listed.json() as { files?: Array<{ id?: string; name?: string; isFolder?: boolean }> }).files ?? []).find((f) => f.name === 'new-folder' && f.isFolder);
            if (!folder?.id) return false;
            const r = await req('/api/storage/delete', {
                method: 'DELETE', headers: authed,
                body: JSON.stringify({ paths: [folder.id], bucket: 'frontbase-assets', provider_id: providerId }),
            });
            if (r.status !== 200) return false;
            return !objects.has('frontbase-assets/new-folder/nested.txt') && !objects.has('frontbase-assets/new-folder/.folder');
        });
        await check('storage: compute-size walks the provider recursively, then caches', async () => {
            if (!providerId) return false;
            const form = new FormData();
            form.append('file', new File([new TextEncoder().encode('report-bytes')], 'report.txt', { type: 'text/plain' }));
            form.append('provider_id', providerId);
            form.append('bucket', 'frontbase-assets');
            form.append('path', 'docs/report.txt');
            const upload = await req('/api/storage/upload', { method: 'POST', headers: { cookie: apiCookie }, body: form });
            if (upload.status !== 200) return false;
            const first = await req(`/api/storage/compute-size?provider_id=${providerId}&bucket=frontbase-assets&path=docs`, { headers: { cookie: apiCookie } });
            const firstBody = await first.json() as { success?: boolean; bucket?: string; path?: string; size?: number; cached?: boolean };
            if (first.status !== 200 || firstBody.success !== true || firstBody.bucket !== 'frontbase-assets' || firstBody.path !== 'docs') return false;
            if (firstBody.cached !== false || firstBody.size !== 'report-bytes'.length) return false;
            const second = await req(`/api/storage/compute-size?provider_id=${providerId}&bucket=frontbase-assets&path=docs`, { headers: { cookie: apiCookie } });
            const secondBody = await second.json() as { size?: number; cached?: boolean };
            return second.status === 200 && secondBody.cached === true && secondBody.size === 'report-bytes'.length;
        });
        await check('storage: move-cross returns the flat response and moves the bytes', async () => {
            if (!providerId || !accountId) return false;
            const second = await req('/api/storage/providers/', {
                method: 'POST', headers: authed,
                body: JSON.stringify({ provider_account_id: accountId, name: 'Smoke Supabase Archive' }),
            });
            const secondId = (await second.json() as { id?: string }).id;
            if (!secondId) return false;
            await req(`/api/storage/buckets?provider_id=${secondId}`, {
                method: 'POST', headers: authed,
                body: JSON.stringify({ name: 'frontbase-archive', public: false }),
            });
            const r = await req('/api/storage/move-cross', {
                method: 'POST', headers: authed,
                body: JSON.stringify({
                    source_provider_id: providerId, source_bucket: 'frontbase-assets', source_key: 'smoke/hello.txt',
                    dest_provider_id: secondId, dest_bucket: 'frontbase-archive', dest_key: 'smoke/hello.txt',
                }),
            });
            const body = await r.json() as { success?: boolean; source?: string; destination?: string; bytes?: number; data?: unknown };
            if (r.status !== 200 || body.success !== true || body.data !== undefined) return false;
            if (body.source !== 'frontbase-assets/smoke/hello.txt' || body.destination !== 'frontbase-archive/smoke/hello.txt') return false;
            if (body.bytes !== 'supabase-smoke-bytes'.length) return false;
            if (objects.has('frontbase-assets/smoke/hello.txt') || !objects.has('frontbase-archive/smoke/hello.txt')) return false;
            const status = await req('/api/storage/move-status/00000000-0000-4000-8000-000000000000', { headers: { cookie: apiCookie } });
            const statusBody = await status.json() as { detail?: string };
            return status.status === 404 && statusBody.detail === 'Move job not found';
        });
        await check('storage: supabase bucket delete reaches the real API', async () => {
            if (!providerId) return false;
            const r = await req(`/api/storage/buckets/frontbase-assets?provider_id=${providerId}`, {
                method: 'DELETE', headers: authed,
            });
            return r.status === 200 && !buckets.has('frontbase-assets');
        });
    } finally {
        storageTransport = undefined;
        supaMock.close();
    }
}

// The live frontbase-site branding flow (console settings → navbar logo +
// browser favicon). Branding bytes are stored in the settings KV — NOT the
// configured storage provider — so the checks run without any provider.
{
    await check('branding: homepage falls back to the framework icon before any upload', async () => {
        const r = await req('/');
        return r.status === 200 && (await r.text()).includes('<link rel="icon" href="/static/icon.png">');
    });
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
    let assetUrl = '';
    await check('branding: favicon upload returns the /static/assets publicUrl', async () => {
        const form = new FormData();
        form.append('file', new File([pngBytes], 'favicon.png', { type: 'image/png' }));
        form.append('asset_type', 'favicon');
        const r = await req('/api/project/assets/upload/', { method: 'POST', headers: { cookie: apiCookie }, body: form });
        const body = await r.json() as { success?: boolean; publicUrl?: string; url?: string };
        assetUrl = body.publicUrl ?? '';
        return r.status === 200 && body.success === true && /^\/static\/assets\/favicon-[0-9a-f]{8}\.png$/.test(assetUrl)
            && body.url === assetUrl;
    });
    await check('branding: asset is served publicly with exact bytes + immutable cache', async () => {
        if (!assetUrl) return false;
        const r = await req(assetUrl); // no cookie — public by design
        const bytes = new Uint8Array(await r.arrayBuffer());
        return r.status === 200 && r.headers.get('content-type') === 'image/png'
            && r.headers.get('cache-control') === 'public, max-age=31536000, immutable'
            && bytes.length === pngBytes.length && bytes.every((b, i) => b === pngBytes[i]);
    });
    await check('branding: bad extension is rejected with HTTP 400', async () => {
        const form = new FormData();
        form.append('file', new File([new TextEncoder().encode('nope')], 'favicon.txt', { type: 'text/plain' }));
        form.append('asset_type', 'favicon');
        const r = await req('/api/project/assets/upload/', { method: 'POST', headers: { cookie: apiCookie }, body: form });
        const body = await r.json() as { detail?: string };
        return r.status === 400 && (body.detail ?? '').includes('Invalid file type for favicon');
    });
    await check('branding: oversize favicon is rejected with HTTP 413', async () => {
        const form = new FormData();
        form.append('file', new File([new Uint8Array(256 * 1024 + 1)], 'favicon.png', { type: 'image/png' }));
        form.append('asset_type', 'favicon');
        const r = await req('/api/project/assets/upload/', { method: 'POST', headers: { cookie: apiCookie }, body: form });
        const body = await r.json() as { detail?: string };
        return r.status === 413 && (body.detail ?? '').includes('256KB');
    });
    await check('branding: multi-chunk logo (over one KV chunk) round-trips byte-exact', async () => {
        const big = new Uint8Array(150 * 1024).fill(7); // > 64KB b64 chunk boundary
        const form = new FormData();
        form.append('file', new File([big], 'logo.png', { type: 'image/png' }));
        form.append('asset_type', 'logo');
        const r = await req('/api/project/assets/upload/', { method: 'POST', headers: { cookie: apiCookie }, body: form });
        const body = await r.json() as { publicUrl?: string };
        if (r.status !== 200 || !body.publicUrl) return false;
        const served = await req(body.publicUrl);
        const bytes = new Uint8Array(await served.arrayBuffer());
        return served.status === 200 && bytes.length === big.length && bytes.every((b, i) => b === big[i]);
    });
    await check('branding: faviconUrl from project settings reaches the published page head', async () => {
        if (!assetUrl) return false;
        const put = await req('/api/project/', {
            method: 'PUT', headers: { 'content-type': 'application/json', cookie: apiCookie },
            body: JSON.stringify({ faviconUrl: assetUrl }),
        });
        if (put.status !== 200) return false;
        const home = await req('/');
        const html = await home.text();
        return home.status === 200
            && html.includes(`<link rel="icon" href="${assetUrl}">`)
            && html.includes(`<link rel="apple-touch-icon" href="${assetUrl}">`);
    });
}

if (skipped > 0) console.log(`\n⚠ ${skipped} bundle-dependent check(s) skipped — this run did NOT verify the console bundles.`);
console.log(failures === 0 ? '\ncf-full smoke: PASS ✅' : `\ncf-full smoke: FAIL ❌ (${failures})`);
process.exit(failures === 0 ? 0 : 1);
