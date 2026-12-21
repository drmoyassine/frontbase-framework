/**
 * Build all hosts by default, or select one with --target docker|cloudflare|vercel|deno.
 *   1. Bundle sw.ts → the browser engine (iife) — the /sw.js handover payload.
 *   2. Inline it into worker.ts (virtual:sw-bundle) and bundle the whole CMS
 *      (edge-core engine + backend console + edge-infra D1 runner) → one file.
 *   3. Emit a Node smoke build so the login gate can be proven before deploy.
 *
 * Legacy executors use optional SDKs that may be absent on the Worker. Those
 * imports resolve to throwing stubs where needed. Workspace Agent uses its
 * declared AI SDKs in the real hosted inference bundle.
 * @neondatabase/serverless is NOT stubbed — the console's edge-database
 * connect/schema flows (Supabase/Neon Postgres) need it at runtime.
 */
import { buildTarget } from '../../scripts/build-target.mjs';
import * as esbuild from 'esbuild';
import {vercelNativeBuildMetadata} from '../../scripts/deployment-setup/native-build-metadata.mjs';
import {hostedAssets} from '../../scripts/deployment-setup/hosted-assets.mjs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, copyFileSync, cpSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { builtinModules } from 'node:module';
import { validateStagedConsole } from '../../scripts/console-pin.mjs';

const target = buildTarget(process.argv.slice(2));
const all = target === 'all';
const emits = host => all || target === host;
const here = dirname(fileURLToPath(import.meta.url));
const nativeBuildEnv = emits('vercel') && process.env.VERCEL === '1'
    ? {...JSON.parse(readFileSync(join(here,'vercel.json'),'utf8')).env,...process.env}
    : process.env;
const nativeVercelMetadata = emits('vercel') ? vercelNativeBuildMetadata(nativeBuildEnv) : {};
mkdirSync(join(here, 'dist'), { recursive: true });

/**
 * The example bundles the workspace packages from their compiled `dist/`. In a
 * fresh checkout those aren't built yet (esbuild then fails with a cryptic "Could
 * not resolve @frontbase/edge-core"). Detect any missing dist up front and build
 * just those packages via pnpm, so `smoke` is one command.
 */
const REPO_ROOT = (function findRoot(dir) {
    for (let d = dir; d !== dirname(d); d = dirname(d)) {
        if (existsSync(join(d, 'pnpm-workspace.yaml'))) return d;
    }
    return dir;
})(here);
function pkgDir(name) { return join(REPO_ROOT, 'packages', name.replace(/^@frontbase\//, '')); }
const DEP_PKGS = [
    { name: '@frontbase/edge-core', artifact: 'dist/index.js' },
    { name: '@frontbase/edge-infra', artifact: 'dist/index.js' },
    { name: '@frontbase/compiler', artifact: 'dist/index.js' },
    { name: '@frontbase/backend', artifact: 'dist/index.js' },
    { name: '@frontbase/builder', artifact: 'dist/index.js' },
    { name: '@frontbase/admin-console', artifact: 'dist/spa.js' },
    // The console is NOT imported by the worker — it is served as Static
    // Assets — but it belongs here so a fresh clone builds its dist before the
    // staging step below reuses it (--skip-build).
    { name: '@frontbase/console', artifact: 'dist/index.html' },
    // Same story as the console: not imported by the worker (served as Static
    // Assets from console-dist/react/), built here so the staging step below
    // always has a dist to copy.
    { name: '@frontbase/hydrate', artifact: 'dist/hydrate.js' },
];
const missing = DEP_PKGS.filter((p) => !existsSync(join(pkgDir(p.name), p.artifact)));
if (missing.length > 0) {
    console.log(`→ building ${missing.length} unbuilt workspace package(s): ${missing.map((p) => p.name).join(', ')}`);
    // Include each selected package's dependency closure. A fresh host has no
    // workspace dist artifacts; selecting only direct consumers omits packages
    // such as @frontbase/translation that edge-core needs before its own build.
    const filters = missing.map((p) => ['--filter', `${p.name}...`]).flat();
    const r = spawnSync('pnpm', [...filters, 'build'], { cwd: REPO_ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) {
        console.error('\n✗ workspace dependency build failed. Run `pnpm -r build` manually, then retry.');
        process.exit(1);
    }
    console.log('→ workspace packages built\n');
}

// Stage missing or rebuilt community artifacts, or refresh on explicit demand.
// `pnpm -r build` / the self-heal above produce
// packages/console/dist, so staging reuses it via --skip-build instead of
// building the SPA twice. After a console source edit WITHOUT rebuilding,
// pass --refresh-console or run `pnpm console:build` explicitly.
const STAGED_SHELL = join(here, 'console-dist', 'frontbase-admin', 'index.html');
const BUILT_SHELL = join(pkgDir('@frontbase/console'), 'dist', 'index.html');
const builtCommunityShell=existsSync(BUILT_SHELL)?readFileSync(BUILT_SHELL,'utf8'):null;
const rebuiltCommunity=!!builtCommunityShell?.includes('/frontbase-admin/assets/')&&existsSync(STAGED_SHELL)&&builtCommunityShell!==readFileSync(STAGED_SHELL,'utf8');
const agentArchive = 'frontbase-frontagent-' + JSON.parse(readFileSync(join(pkgDir('@frontbase/frontagent'), 'package.json'), 'utf8')).version + '.tgz';
const builtAgent = join(dirname(BUILT_SHELL), 'frontagent', agentArchive);
const stagedAgent = join(dirname(STAGED_SHELL), 'frontagent', agentArchive);
const rebuiltAgent = existsSync(builtAgent) && (!existsSync(stagedAgent) || !readFileSync(builtAgent).equals(readFileSync(stagedAgent)));
if (!existsSync(STAGED_SHELL) || rebuiltCommunity || rebuiltAgent || process.argv.includes('--refresh-console')) {
    const skip = existsSync(join(pkgDir('@frontbase/console'), 'dist', 'index.html'));
    console.log(`→ staging console artifact (${skip ? 'dist exists, skipping console build' : 'building console first'})...`);
    // process.execPath, NOT shell:true: with a shell, Node joins args unquoted
    // and a repo path containing spaces ('OneDrive - ...') shatters the script
    // path at the first space (MODULE_NOT_FOUND). execPath needs no shell.
    const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'build-console.mjs'), ...(skip ? ['--skip-build'] : [])],
        { cwd: here, stdio: 'inherit' });
    if (r.status !== 0) {
        console.error('\n✗ console staging failed — run `pnpm console:build` manually for details.');
        process.exit(1);
    }
}
// Validate the stage that this build actually consumes: shell ↔ bundle
// agreement, builder-sw.js, .assetsignore, plus the vendored-contract hash.
// (Pre-consolidation this validated a committed shell before anything was
// staged, at a lower level; now staging always precedes validation, so the
// full check is affordable everywhere — including fresh clones and CI.)
try {
    validateStagedConsole(REPO_ROOT);
} catch (error) {
    console.error(`✗ ${error.message}`);
    process.exit(1);
}
const CONSOLE_ROOT = join(here, 'console-dist', 'frontbase-admin');
const CONSOLE_INDEX_PATH = join(CONSOLE_ROOT, 'index.html');

// Stage the hydration bundle (packages/hydrate/dist → console-dist/react/).
// Runs AFTER console staging: staging wipes console-dist/ (including the
// served react/ copy). The worker routes /static/react/* to this directory;
// the CSS hash is free to change (the serving route globs entry-*.css).
// The build above prepares @frontbase/hydrate. Fail if its output is incomplete.
const HYDRATE_DIST = join(pkgDir('@frontbase/hydrate'), 'dist');
const REACT_STAGE = join(here, 'console-dist', 'react');
mkdirSync(REACT_STAGE, { recursive: true });
const hydrateFiles = readdirSync(HYDRATE_DIST).filter((f) => f === 'hydrate.js' || /^entry-.+\.css$/.test(f));
if (!hydrateFiles.includes('hydrate.js') || !hydrateFiles.some((f) => /^entry-.+\.css$/.test(f))) {
    console.error('✗ @frontbase/hydrate dist incomplete — expected hydrate.js + entry-*.css. Run `pnpm --filter @frontbase/hydrate build`.');
    process.exit(1);
}
for (const f of hydrateFiles) copyFileSync(join(HYDRATE_DIST, f), join(REACT_STAGE, f));
console.log(`→ staged hydration bundle: ${hydrateFiles.join(', ')} → console-dist/react/`);

// Stage the admin console's favicon at the ASSETS root: the engine rewrites
// /static/icon.png → /icon.png (worker.ts), and before A-24 nothing staged a
// root copy — that route 404'd on every host while the shell advertised it via
// <link rel="icon">. Copy (not move): the shell's own /frontbase-admin/icon.png
// keeps working. No .assetsignore change — the file is a served asset.
const ICON_SRC = join(CONSOLE_ROOT, 'icon.png');
if (!existsSync(ICON_SRC)) {
    console.error('✗ console-dist/frontbase-admin/icon.png missing — rebuild the console (pnpm console:build).');
    process.exit(1);
}
copyFileSync(ICON_SRC, join(here, 'console-dist', 'icon.png'));
console.log('→ staged console-dist/icon.png (serves /static/icon.png)');

// Optional deps that are dynamic-imported behind feature flags — not part of a
// basic D1 CMS. Stubbed so the single-file artifact carries no dangling imports.
// (@neondatabase/serverless is bundled for real: the edge-database Postgres
// flows invoke it on demand, not behind an unused feature flag.)
// ioredis/bullmq are TCP-only (Node runtime); the worker's cache resolver
// catches the stub's throw and falls back (warn + env/memory path).
// @upstash/qstash is bundled FOR REAL (Phase 3): Receiver.verify runs on the
// worker — stubbing it would break inbound signature authentication.
const WORKSPACE_AGENT_SDKS = ['ai', '@ai-sdk/openai', '@ai-sdk/anthropic'];
const OPTIONAL = [...WORKSPACE_AGENT_SDKS, '@ai-sdk/google', '@modelcontextprotocol/sdk', '@aws-sdk/client-s3', '@aws-sdk/s3-request-presigner', 'ioredis', 'bullmq'];
const optionalStub = {
    name: 'stub-optional-deps',
    setup(build) {
        const filter = new RegExp('^(' + OPTIONAL.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(/.*)?$');
        build.onResolve({ filter }, (args) => {
            const workspaceSdk = WORKSPACE_AGENT_SDKS.some(name => args.path === name || args.path.startsWith(name + '/'));
            // The legacy workflow executor deliberately has no optional SDKs in edge-infra.
            // Workspace Agent declares its SDKs in the agent and backend packages.
            if (workspaceSdk && !args.importer.replaceAll('\\', '/').endsWith('/packages/edge-infra/dist/executors/ai.js')) return;
            return { path: args.path, namespace: 'stub-optional' };
        });
        build.onLoad({ filter: /.*/, namespace: 'stub-optional' }, (args) => ({
            contents: `throw new Error(${JSON.stringify('optional dependency not bundled in this edge build: ')} + ${JSON.stringify(args.path)});`,
            loader: 'js',
        }));
    },
};

// Resolve workspace @frontbase/* packages to their dist directories.
// This ensures esbuild can find workspace packages even when they're not in node_modules.
// Deliberately never resolves @frontbase/console: the worker does not import
// it — it is served as Static Assets from console-dist/.
// Forms store E.164. National display-format templates are unused by parsing and validation.
const validationPhoneMetadata = {
    name: 'validation-phone-metadata',
    setup(build) {
        build.onLoad({ filter: /[\\/]libphonenumber-js[\\/]metadata\.min\.json(?:\.js)?$/ }, ({ path }) => {
            const metadata = JSON.parse(readFileSync(path.replace(/\.js$/, ''), 'utf8'));
            if (metadata.version !== 4) throw Error('Review phone metadata format before updating the Worker');
            for (const plan of [...Object.values(metadata.countries), ...Object.values(metadata.nonGeographic)]) {
                if (Array.isArray(plan[4])) plan[4] = 0;
            }
            return { contents: JSON.stringify(metadata), loader: 'json' };
        });
    },
};

const workspaceResolver = {
    name: 'workspace-resolver',
    setup(build) {
        build.onResolve({ filter: /^@frontbase\// }, (args) => {
            const path = args.path;

            // Direct package imports (e.g., @frontbase/builder)
            if (!path.includes('/') || path.split('/').length === 2) {
                const pkgName = path.replace('@frontbase/', '');
                const pkgDir = join(REPO_ROOT, 'packages', pkgName);
                const resolvedPath = join(pkgDir, 'dist', 'index.js');
                if (existsSync(resolvedPath)) {
                    return { path: resolvedPath };
                }
            }

            // Subpath imports (e.g., @frontbase/builder/registry)
            const parts = path.split('/');
            const pkgName = parts[1]; // 'builder' from '@frontbase/builder/registry'
            const subpath = parts.slice(2).join('/'); // 'registry' from '@frontbase/builder/registry'
            const pkgDir = join(REPO_ROOT, 'packages', pkgName);

            // Try dist/subpath.js
            let resolvedPath = join(pkgDir, 'dist', `${subpath}.js`);
            if (existsSync(resolvedPath)) {
                return { path: resolvedPath };
            }

            // Try dist/subpath/index.js
            resolvedPath = join(pkgDir, 'dist', subpath, 'index.js');
            if (existsSync(resolvedPath)) {
                return { path: resolvedPath };
            }

            // Try dist/subpath (no extension)
            resolvedPath = join(pkgDir, 'dist', subpath);
            if (existsSync(resolvedPath)) {
                return { path: resolvedPath };
            }
        });
    },
};

const shared = {
    bundle: true,
    absWorkingDir: here,
    platform: 'browser',   // V8 isolate target; selected Node builtins remain external for nodejs_compat
    format: 'esm',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
};

// A-24: pin the per-host EDGE bundles' library entries. Applied ONLY to the new
// emits (vercel.mjs / deno.mjs) — the verified worker/node/smoke builds keep
// their existing resolution untouched.
//   @libsql/client → the pure-web client (lib-esm/web.js: zero node: imports;
//     HRANA over fetch). Necessary for Deno: 0.17.4's exports map resolves the
//     `deno` condition to the NATIVE node entry (lib-esm/node.js), which
//     cannot run on Deno Deploy. file:/wss: are not web-client schemes — the
//     state-db resolver refuses them on edge hosts, and the per-host smoke
//     asserts the web build via its URL_SCHEME_NOT_SUPPORTED marker.
//   @upstash/qstash is deliberately NOT re-pinned. Its published ./cloudflare
//     subpath exports only the workflow `serve` helper — Receiver (inbound
//     signature verification, what queue/qstash.ts uses) lives in the main
//     entry. The main entry's dead local-dev helpers (a computed
//     `import(\`node:${t}\`)` inside startDevServer) ship in the SHARED chunk
//     that every entry imports — the worker artifact has always carried them,
//     the code path never executes on a fetch-only host, and esbuild leaves
//     computed dynamic imports unresolved (so no bundling error). Harmless
//     inert bytes on both new hosts, proven by the existing qstash receiver
//     suites.
// The pin resolves to the SAME physical package the bundle would otherwise
// import: the pnpm symlink inside @frontbase/edge-infra's own node_modules
// (the package that imports it), followed to its real store path — falling
// back to the example's own tree. NOT a .pnpm store walk: the store can hold
// several versions of one package and readdir order is not
// version order. A missing pin fails the build loudly rather than silently
// resolving the native entry.
function linkedPkgDir(name, fromDir) {
    const link = join(fromDir, 'node_modules', ...name.split('/'));
    try { return realpathSync(link); } catch { return null; }
}
const EDGE_INFRA_PKG = join(REPO_ROOT, 'packages', 'edge-infra');
const LIBSQL_WEB = (emits('vercel') || emits('deno')) && (() => {
    const d = linkedPkgDir('@libsql/client', EDGE_INFRA_PKG) ?? linkedPkgDir('@libsql/client', here);
    const p = d ? join(d, 'lib-esm', 'web.js') : null;
    return p && existsSync(p) ? p : null;
})();
const edgeAlias = {
    name: 'edge-alias',
    setup(build) {
        build.onResolve({ filter: /^@libsql\/client(\/.*)?$/ }, () => {
            if (!LIBSQL_WEB) throw new Error('edge-alias: @libsql/client/lib-esm/web.js not resolvable from @frontbase/edge-infra — cannot pin the web client for the edge bundles');
            return { path: LIBSQL_WEB };
        });
    },
};

// Frontbase Cloud's Supabase state runner uses `pg` through Hyperdrive. The
// Cloudflare artifact resolves pg's Node builtins under `nodejs_compat`.
// Non-Cloudflare edge hosts cannot receive a Hyperdrive binding, so their
// artifacts carry a fail-loud stub that is reached only for invalid wiring.
const postgresUnavailable = {
    name: 'postgres-unavailable-on-non-cloudflare-edge',
    setup(build) {
        build.onResolve({ filter: /^pg$/ }, () => ({ path: 'pg', namespace: 'pg-unavailable' }));
        build.onLoad({ filter: /.*/, namespace: 'pg-unavailable' }, () => ({
            contents: `export class Client { constructor() { throw new Error('postgres-hyperdrive is available only on the Cloudflare host'); } }`,
            loader: 'js',
        }));
    },
};
const NODE_BUILTINS = [...new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)])];

const bootstrapAssets=hostedAssets();
const bootstrapAssetsFor = (bundleApp) => ({
    name: 'bootstrap-assets',
    setup(build) {
        if (!bundleApp) {
            build.onResolve({ filter: /packages\/edge-core\/dist\/deployment\.js$/ },
                () => ({ path: '@frontbase/edge-core/deployment', external: true }));
            build.onResolve({ filter: /packages\/backend\/dist\/(?:index|api\/deployment-storage|hosted-bootstrap)\.js$/ },
                () => ({ path: '@frontbase/backend', external: true }));
        }
        build.onResolve({ filter: /packages\/edge-infra\/dist\/index\.js$/ },
            () => ({ path: '@frontbase/edge-infra', external: true }));
        // Keep Node resolution in edge-infra so the helper can load its PostgREST dependency.
        build.onResolve({ filter: /packages\/edge-infra\/dist\/providers\/supabase-http\.js$/ },
            () => ({ path: '@frontbase/edge-infra/supabase-http', external: true }));
        build.onResolve({ filter: /^virtual:bootstrap-assets$/ },
            () => ({ path: 'assets', namespace: 'bootstrap' }));
        build.onLoad({ filter: /.*/, namespace: 'bootstrap' },
            () => ({ contents: 'export default ' + JSON.stringify(bootstrapAssets), loader: 'js' }));
    },
});
const bootstrapAssetPlugin = bootstrapAssetsFor(false);
const bootstrapAssetsPlugin={name:"portable-bootstrap-assets",setup(build){build.onResolve({filter:/^virtual:bootstrap-assets$/},()=>({path:"assets",namespace:"bootstrap-assets"}));build.onLoad({filter:/.*/,namespace:"bootstrap-assets"},()=>({contents:"export default "+JSON.stringify(bootstrapAssets),loader:"js"}));}};

// One emit shape for every self-contained edge artifact (the worker and the new
// per-host bundles): fully bundled (workspaceResolver), same virtual inlines,
// optional-dep stubs, minified ESM.
async function emitEdgeArtifact({ entry, outfile, extraPlugins = [], extraDefines = {}, external, platform = shared.platform, banner }) {
    await esbuild.build({
        ...shared,
        define: {...shared.define, ...extraDefines, __FRONTBASE_NATIVE_VERCEL__: JSON.stringify(nativeVercelMetadata)},
        platform,
        // The Node function is ESM (strict by definition). Use one emit config
        // for both workspace aliases and relative imports of the same compiled JS.
        // No per-package tsconfig lookup or order-dependent strict prologues.
        ...(outfile === 'dist/vercel.mjs' ? { tsconfigRaw: { compilerOptions: { alwaysStrict: false } } } : {}),
        entryPoints: [entry],
        outfile: join(here, outfile),
        minify: true,
        ...(banner ? { banner: { js: banner } } : {}),
        ...(external ? { external } : {}),
        plugins: [workspaceResolver, inlineSwPlugin, consoleShellPlugin, optionalStub, inlineClientPlugin, bootstrapAssetsPlugin, ...extraPlugins],
    });
}

// 1. The service-worker bundle (browser engine, edge-core only).
const swResult = await esbuild.build({
    ...shared,
    plugins: [validationPhoneMetadata],
    entryPoints: ['src/sw.ts'],
    write: false,
    format: 'iife',
    minify: true,
});
const SW_SOURCE = swResult.outputFiles[0].text;

// 2. Inline the SW bundle as a string constant → single worker artifact.
const inlineSwPlugin = {
    name: 'inline-sw',
    setup(build) {
        build.onResolve({ filter: /^virtual:sw-bundle$/ }, () => ({ path: 'virtual:sw-bundle', namespace: 'vsw' }));
        build.onLoad({ filter: /.*/, namespace: 'vsw' }, () => ({ contents: `export default ${JSON.stringify(SW_SOURCE)};`, loader: 'js' }));
    },
};

// 2b. The setup-only SPA handles /setup. The dashboard stays at /frontbase-admin.
const setupAssetDir = join(here, 'console-dist', 'frontbase-setup');
mkdirSync(setupAssetDir, { recursive: true });
copyFileSync(join(pkgDir('@frontbase/admin-console'), 'dist', 'spa.js'), join(setupAssetDir, 'spa.js'));

// 2c. Inline the console index.html for the Node smoke fallback.
//     For the smoke build (platform:node), this reads the file at build time and
//     embeds it. In production, Workers Static Assets serves console-dist/
//     directly — this module is only used for the smoke/in-process path.
const consoleShellPlugin = {
    name: 'console-shell',
    setup(build) {
        build.onResolve({ filter: /^\.\/console-shell\.js$/ }, () => ({ path: 'console-shell', namespace: 'cshell' }));
        build.onLoad({ filter: /.*/, namespace: 'cshell' }, () => {
            const html = readFileSync(CONSOLE_INDEX_PATH, 'utf-8');
            return { contents: `export default ${JSON.stringify(html)};`, loader: 'js' };
        });
    },
};

// 2d. Phase 2: Bundle the editing client (browser-only, DOM-based).
//     This creates a thin browser bundle that round-trips edits through server
//     endpoints. No renderPage, liquid, iconMap, or globalRegistry symbols.
const clientResult = await esbuild.build({
    ...shared,
    entryPoints: [join(pkgDir('@frontbase/builder'), 'src', 'editing', 'client', 'index.ts')],
    write: false,
    format: 'iife',
    minify: true,
    platform: 'browser',
});
const CLIENT_SOURCE = clientResult.outputFiles[0].text;

// Load the rich-text authoring module only when an editor opens a text tile.
const tiptapLicense = readFileSync(join(here, 'node_modules/@tiptap/core/LICENSE.md'), 'utf8').trim();
const tiptapThirdPartyNotices = readFileSync(join(here, 'node_modules/@tiptap/pm/THIRD_PARTY_LICENSES.md'), 'utf8').trim();
await esbuild.build({ ...shared, platform: 'browser', format: 'esm', minify: true,
    banner: { js: `/*! Tiptap\n${tiptapLicense}\n\n${tiptapThirdPartyNotices}\n*/` },
    jsx: 'automatic', alias: {'@': join(here, '../../packages/console/src')},
    define: {'process.env.NODE_ENV': JSON.stringify('production'),
        __FRONTBASE_PICKER_STYLESHEET__: JSON.stringify(readFileSync(STAGED_SHELL, 'utf8').match(/href="(\/frontbase-admin\/assets\/[^"\s]+\.css)"/)?.[1] ?? '')},
    entryPoints: [join(here, 'src', 'frontend-rich-text.ts')],
    outfile: join(here, 'console-dist', 'react', 'frontend-rich-text.js'),
});

// Loaded only when an authenticated author starts a publication review.
await esbuild.build({...shared,platform:'browser',format:'esm',minify:true,jsx:'automatic',
    define:{'process.env.NODE_ENV':JSON.stringify('production')},
    entryPoints:[join(here,'../../packages/console/src/components/builder/directory/frontendPublication.tsx')],
    outfile:join(REACT_STAGE,'frontend-publication.js')});

// Inline the client bundle as a string constant → used by BuilderEngine.
const inlineClientPlugin = {
    name: 'inline-client',
    setup(build) {
        build.onResolve({ filter: /^virtual:builder-client-bundle$/ }, () => ({ path: 'virtual:builder-client-bundle', namespace: 'vclient' }));
        build.onLoad({ filter: /.*/, namespace: 'vclient' }, () => ({ contents: `export default ${JSON.stringify(CLIENT_SOURCE)};`, loader: 'js' }));
    },
};

// 2e. A-24: the per-host edge bundles — one self-contained ESM artifact per
//     fetch-only host, mirroring the worker emit above. Resolution changes are
//     SCOPED to these emits via edgeAlias (worker/node/smoke stay as verified).
//       vercel.mjs  — Vercel Node function (api/cms.mjs is a byte copy below);
//                     uses the web libSQL client with Node builtins external.
//       deno.mjs    — Deno Deploy entry; node:* stays EXTERNAL so the shared
//                     disk ASSETS shim's node:fs/path/url imports resolve via
//                     Deno's node compat at runtime (R1: keep the literal
//                     `node:` specifier form).
if (emits('cloudflare')) {
    const pgWorkerPath = join(here, 'dist', 'pg-worker.mjs');
    await esbuild.build({
        ...shared,
        entryPoints: [realpathSync(join(pkgDir('@frontbase/edge-infra'), 'node_modules', 'pg', 'esm', 'index.mjs'))],
        outfile: pgWorkerPath,
        platform: 'node',
        // pg-cloudflare exposes its real socket only under workerd; without this
        // condition esbuild bundles the default empty stub and connect fails with
        // "CloudflareSocket is not a constructor" on Workers.
        conditions: ['workerd', 'node'],
        minify: true,
        external: NODE_BUILTINS,
        banner: { js: "import { createRequire as __frontbaseCreateRequire } from 'node:module'; const require = __frontbaseCreateRequire('/frontbase-pg.mjs');" },
    });
    // Use the AI SDK’s Web branches in the Worker. workerd exposes a Node-like
    // process object, but downloads and tracing do not need Node-only fallbacks.
    const aiSdkWorkerRuntime = {
        name: 'ai-sdk-worker-runtime',
        setup(build) {
            build.onLoad({ filter: /[\\/]node_modules[\\/](?:ai|@ai-sdk[\\/]provider-utils)[\\/]dist[\\/]index\.m?js$/ }, ({ path }) => {
                const contents = readFileSync(path, 'utf8');
                const webRuntime = contents
                    .replace(/\bisNodeRuntime\(\)(?!\s*\{)/g, 'false')
                    .replace(/^async function getDefaultDownloadFetch\(\) \{[\s\S]*?^\}/m,
                        'async function getDefaultDownloadFetch() { return globalThis.fetch; }')
                    .replace(/^(?:async )?function createSafeNodeFetch\(\) \{[\s\S]*?^\}/m, '');
                return { contents: webRuntime, loader: 'js' };
            });
        },
    };

    const pgWorkerExternal = {
        name: 'pg-worker-external',
        setup(build) {
            build.onResolve({ filter: /^pg$/ }, () => ({ path: './pg-worker.mjs', external: true }));
        },
    };
    // The editor script includes its layout editor. Compile the complete browser closure once
    // so the Worker ships the same script with shared local names minified together.
    const {FRONTEND_EDITOR_SCRIPT} = await import(pathToFileURL(join(pkgDir('@frontbase/backend'),'dist/api/frontend-editor.js')).href);
    const editorScript = await esbuild.transform(FRONTEND_EDITOR_SCRIPT,{minify:true,charset:'utf8',target:'es2022'});
    // String.raw tagged templates can appear effectful to the bundler. The layout
    // script is a constant already included in the compiled editor above.
    const editorConstants = {name:'editor-constants', setup(build) {
        build.onResolve({filter:/^\.\/frontend-layout-editor\.js$/}, ({resolveDir}) => ({
            path:join(resolveDir,'frontend-layout-editor.js'), sideEffects:false
        }));
    }};
    // Preserve the exact inspected sources. Decode only for an authenticated source request.
    const inspectorArchive=brotliCompressSync(JSON.stringify(Object.fromEntries(
        ['src/worker.ts','src/tenancy.ts'].map(path=>[path,readFileSync(join(here,path),'utf8')])
    ))).toString('base64');
    await emitEdgeArtifact({entry:'src/worker.ts',outfile:'dist/worker.mjs',external:NODE_BUILTINS,
        banner:`import {brotliDecompressSync} from 'node:zlib';import {Buffer} from 'node:buffer';const decodeText=data=>brotliDecompressSync(Buffer.from(data,'base64')).toString();const inspectHostSource=()=>JSON.parse(decodeText('${inspectorArchive}'));const readCompactEditor=()=>decodeText('${brotliCompressSync(editorScript.code).toString('base64')}');`,
        extraDefines:{__FRONTBASE_SYSTEM_SOURCE__:'inspectHostSource',__FRONTBASE_HAS_COMPACT_EDITOR__:'true',__FRONTBASE_COMPACT_EDITOR__:'readCompactEditor'},extraPlugins:[pgWorkerExternal,validationPhoneMetadata,editorConstants,aiSdkWorkerRuntime]});
    // A final minification pass can shorten cross-module identifiers after bundling.
    const workerPath = join(here,'dist/worker.mjs');
    const bundledWorker = readFileSync(workerPath,'utf8');
    if (gzipSync(bundledWorker,{level:9}).length > 1024 * 1024) {
        const compact = await esbuild.transform(bundledWorker,{minify:true,target:'es2022',legalComments:'eof'});
        if (gzipSync(compact.code,{level:9}).length < gzipSync(bundledWorker,{level:9}).length) {
            writeFileSync(workerPath,compact.code);
        }
    }
}

if (emits('vercel')) {
    const undiciLicense = readFileSync(join(pkgDir('@frontbase/edge-infra'), 'node_modules/undici/LICENSE'), 'utf8');
    await emitEdgeArtifact({ entry: 'src/vercel.ts', outfile: 'dist/vercel.mjs', platform: 'node', external: NODE_BUILTINS,
        banner: `/*! Bundled Undici license:\n${undiciLicense.replaceAll('*/', '* /')}\n*/\nimport { createRequire as __frontbaseHttpRequire } from 'node:module'; const require = __frontbaseHttpRequire(import.meta.url);`,
        extraPlugins: [edgeAlias, postgresUnavailable] });

    // Minified template literals can retain harmless trailing editor whitespace.
    // Normalize immediately after emission so the tracked Vercel function and its
    // dist source remain byte-identical without recurring whitespace-only diffs.
    const vercelSourcePath = join(here, 'dist', 'vercel.mjs');
    const normalizedVercelBundle = Buffer.from(
        readFileSync(vercelSourcePath, 'utf8').replace(/[ \t]+(\r?\n)/g, '$1'),
        'utf8',
    );
    writeFileSync(vercelSourcePath, normalizedVercelBundle);

    // Vercel discovers functions under api/ at the PROJECT ROOT regardless of
    // outputDirectory — stage the byte-identical copy the deploy consumes.
    // src/vercel.ts exports a Web handler executed by Vercel Node Functions.
    // Vercel git-integration collects api/ functions from the UPLOADED source —
    // the zero-config function glob runs BEFORE the build command (vercel build
    // emits builds.json listing only @vercel/static-build even though this file
    // exists on disk post-build; static files DO keep post-build collection).
    // So the function must be TRACKED. The runtime gate checks the staged
    // pair. CI separately compares the neutral build to the Git blob because
    // staging can otherwise hide a stale upload snapshot.
    const API_STAGE = join(here, 'api');
    mkdirSync(API_STAGE, { recursive: true });
    const apiCmsPath = join(API_STAGE, 'cms.mjs');
    const apiCmsBundle = readFileSync(join(here, 'dist', 'vercel.mjs'));
    if (process.env.FRONTBASE_SKIP_VERCEL_STAGE !== '1'
        && (!existsSync(apiCmsPath) || !apiCmsBundle.equals(readFileSync(apiCmsPath)))) {
        writeFileSync(apiCmsPath, apiCmsBundle);
        console.log('→ api/cms.mjs updated (tracked Vercel Node function)');
    }
}

if (emits('deno')) {
    await emitEdgeArtifact({ entry: 'src/deno.ts', outfile: 'dist/deno.mjs', extraPlugins: [edgeAlias, postgresUnavailable], external: ['node:*'] });
    // Deno Deploy deploy root: the bundled entry + a deno.json (deployctl honors
    // ignore files and console-dist/ is gitignored, so the root carries a FRESH,
    // un-ignored console-dist copy — rebuilt every build, never stale).
    const DENO_STAGE = join(here, 'deno-dist');
    rmSync(DENO_STAGE, { recursive: true, force: true });
    mkdirSync(join(DENO_STAGE, 'console-dist'), { recursive: true });
    copyFileSync(join(here, 'dist', 'deno.mjs'), join(DENO_STAGE, 'deno.mjs'));
    writeFileSync(join(DENO_STAGE, 'deno.json'), JSON.stringify({
        compilerOptions: { lib: ['deno.window', 'esnext'] },
    }, null, '    ') + '\n');
    cpSync(join(here, 'console-dist'), join(DENO_STAGE, 'console-dist'), { recursive: true });
}

if (all) {
    // 3. Node smoke build (unminified, importable) — the SAME worker + a memory
    //    runner. platform:'node' with packages:'external' so @libsql/client's NATIVE
    //    node binding (and the workspace @frontbase/* dist) are resolved by Node at
    //    runtime rather than bundled (esbuild can't inline the native .node addon).
    //    Only our own src + the inlined SW/console-shell/client virtuals are bundled.
    //
    //    Deliberately NO workspaceResolver here (unlike the CF worker build above).
    //    workspaceResolver redirects @frontbase/* to their source dist paths, which
    //    makes esbuild BUNDLE those packages into smoke.mjs — inlining their
    //    transitive bare imports (@libsql/client, @supabase/postgrest-js, liquidjs,
    //    zod, drizzle-orm, …) as external statements rooted at cf-full/dist. pnpm's
    //    strict layout does NOT hoist those transitive deps into cf-full/node_modules,
    //    so Node fails with ERR_MODULE_NOT_FOUND at runtime (this broke `pnpm smoke`
    //    in CI). With packages:'external' alone, @frontbase/* stay as bare imports
    //    that Node resolves via the workspace symlinks in cf-full/node_modules, and
    //    each package's OWN deps resolve from that package's node_modules. The worker
    //    (CF) build keeps workspaceResolver because it must bundle everything for the
    //    edge runtime, which has no node_modules.
    await esbuild.build({
        ...shared,
        platform: 'node',
        packages: 'external',
        entryPoints: ['src/smoke.ts'],
        outfile: join(here, 'dist', 'smoke.mjs'),
        minify: false,
        plugins: [inlineSwPlugin, consoleShellPlugin, inlineClientPlugin, bootstrapAssetPlugin],
    });
}

if (emits('docker')) {
    // Fold pure application modules into the Node entry. Leave infrastructure
    // and its driver tree in its own package so pnpm and native bindings resolve
    // from their owners. Share the server and validation libraries with the host.
    await esbuild.build({
        ...shared,
        platform: 'node',
        // CommonJS dependencies of the ESM bundle require Node built-ins.
        banner: { js: "import { createRequire as __nodeRequire } from 'node:module'; const require = __nodeRequire(import.meta.url);" },
        external: ['@frontbase/edge-infra', '@libsql/client', '@hono/node-server', 'hono', 'zod'],
        target: 'node22',
        entryPoints: ['src/node-entry.ts'],
        outfile: join(here, 'dist', 'node.mjs'),
        minify: false,
        plugins: [inlineSwPlugin, consoleShellPlugin, inlineClientPlugin, bootstrapAssetsFor(true)],
    });
}

// 5. A-24 node-side support emits (platform node, packages external — the
//    native libsql binding stays runtime-resolved):
//      state-db.mjs   — the resolver, importable by test/state-db.mjs
//                       (precedence matrix + no-leak gate).
//      session-secret.mjs — the boot secret resolver, importable by
//                       test/session-secret.mjs (env-wins / persist / reuse).
//      smoke-host.mjs — the per-host smoke (src/smoke-host.ts): disk-shim
//                       contract, state-db wiring, artifact gates, and
//                       route-matrix parity for the NEW entries' handlers.
//      smoke-cloud.mjs — the A-25 cloud smoke (src/smoke-cloud.ts): the SAME
//                       worker booted with cloud:{baseDomain}, driven with
//                       explicit Host headers across every host kind.
for (const [entry, outfile] of [['src/state-db.ts', 'state-db.mjs'], ['src/session-secret.ts', 'session-secret.mjs'], ['src/live-serving-startup.ts','live-serving-startup.mjs'], ['src/smoke-host.ts', 'smoke-host.mjs'], ['src/smoke-translation.ts', 'smoke-translation.mjs'], ['src/smoke-cloud.ts', 'smoke-cloud.mjs'], ['src/smoke-publication.ts', 'smoke-publication.mjs']]) {
    // Both deploy CLIs load this helper to validate state configuration.
    if (!all && !(outfile === 'state-db.mjs' && (emits('vercel') || emits('deno')))) continue;
    await esbuild.build({
        ...shared,
        platform: 'node',
        packages: 'external',
        target: 'node22',
        entryPoints: [entry],
        outfile: join(here, 'dist', outfile),
        minify: false,
        plugins: [inlineSwPlugin, consoleShellPlugin, inlineClientPlugin, bootstrapAssetPlugin],
    });
}

if (all) {
    for (const [entry,outfile] of [['src/live-publication-operator.ts','publication-operator.mjs'],['src/prerender-delivery.ts','prerender-delivery.mjs'],['src/prerender-browsing-compiler.ts','prerender-browsing-compiler.mjs'],['src/prerender-proof.ts','prerender-proof.mjs']]) {
        await esbuild.build({...shared,platform:'node',packages:'external',target:'node22',entryPoints:[entry],outfile:join(here,'operator-dist',outfile),minify:false,plugins:[inlineSwPlugin,consoleShellPlugin,inlineClientPlugin,bootstrapAssetPlugin]});
    }

    // Local-only Cloud browser fixture. Keep it OUTSIDE dist/: wrangler's
    // find_additional_modules uploads every .mjs there, and this provider-double
    // server must never ship with the Worker.
    await esbuild.build({
        ...shared,
        platform: 'node',
        packages: 'external',
        target: 'node22',
        entryPoints: ['e2e/cloud/server.ts'],
        outfile: join(here, '.cloud-e2e', 'server.mjs'),
        minify: false,
        plugins: [inlineSwPlugin, consoleShellPlugin, inlineClientPlugin, bootstrapAssetPlugin],
    });

    // Test-only actual-browser transition harness, outside deployable dist/.
    await esbuild.build({
        ...shared, platform: 'node', packages: 'external', target: 'node22',
        entryPoints: ['e2e/publication/browser.ts'],
        outfile: join(here, '.publication-e2e', 'browser.mjs'), minify: false,
        plugins: [inlineSwPlugin, consoleShellPlugin, inlineClientPlugin, bootstrapAssetPlugin],
    });
}

if (emits('cloudflare')) {
    const raw = statSync(join(here, 'dist', 'worker.mjs')).size;
    const gz = gzipSync(readFileSync(join(here, 'dist', 'worker.mjs')), { level: 9 }).length;
    const clientGz = gzipSync(CLIENT_SOURCE, { level: 9 }).length;
    console.log('=== full-CMS CF worker artifact ===');
    // https://developers.cloudflare.com/workers/platform/limits/#worker-size
    const WORKER_SIZE_LIMIT = 64 * 1024 * 1024;
    console.log(`worker.mjs min:      ${(raw / 1024 / 1024).toFixed(2)} MiB (64 MiB Cloudflare limit, entry module ${raw <= WORKER_SIZE_LIMIT ? 'within limit' : 'exceeds limit'})`);
    console.log(`worker.mjs min+gzip: ${(gz / 1024).toFixed(1)} KiB (informational)`);
    console.log(`  includes inlined /sw.js: ${(SW_SOURCE.length / 1024).toFixed(1)} KB`);
    console.log(`  includes inlined editing client: ${(CLIENT_SOURCE.length / 1024).toFixed(1)} KB (gzip: ${(clientGz / 1024).toFixed(1)} KB)`);
}

if (emits('vercel')) {
    // Internal compressed-artifact budget; this is not a Vercel Node platform limit.
    const VERCEL_ARTIFACT_BUDGET = 4 * 1024 * 1024;
    const vercelGz = gzipSync(readFileSync(join(here, 'dist', 'vercel.mjs')), { level: 9 }).length;
    console.log('=== per-host artifacts (A-24) ===');
    console.log(`vercel.mjs min+gzip: ${(vercelGz / 1024).toFixed(1)} KB  (internal artifact budget 4096 KB — ${vercelGz <= VERCEL_ARTIFACT_BUDGET ? 'PASS ✅' : 'FAIL ❌'})`);
    if (vercelGz > VERCEL_ARTIFACT_BUDGET) {
        console.error('✗ dist/vercel.mjs exceeds the internal compressed artifact budget.');
        process.exit(1);
    }
}

if (emits('deno')) {
    const denoGz = gzipSync(readFileSync(join(here, 'dist', 'deno.mjs')), { level: 9 }).length;
    console.log(`deno.mjs   min+gzip: ${(denoGz / 1024).toFixed(1)} KB  (Deno Deploy limit varies by plan — informational)`);
}

// Verification: Check that client bundle contains no prohibited symbols
const PROHIBITED = ['renderPage', 'globalRegistry', 'liquid', 'iconMap'];
const foundProhibited = PROHIBITED.filter(sym => CLIENT_SOURCE.includes(sym));
if (foundProhibited.length > 0) {
    console.log(`⚠ WARNING: Client bundle contains prohibited symbols: ${foundProhibited.join(', ')}`);
} else {
    console.log(`✅ Client bundle verification: NO prohibited symbols found`);
}
