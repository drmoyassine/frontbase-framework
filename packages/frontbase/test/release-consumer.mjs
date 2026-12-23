import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { startPreviewRegistry } from './standalone-registry.mjs';

const serial = process.argv.includes('--serial');
const batchSize = serial ? 1 : 3;
const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const distribution = join(packageRoot, 'dist');
const outputArgument = process.argv.indexOf('--output');
const output = outputArgument === -1 ? mkdtempSync(join(tmpdir(), 'frontbase-framework-proof-'))
    : resolve(process.argv[outputArgument + 1]);
mkdirSync(output, { recursive: true });
const manifestAt = directory => JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
const { name, version, publishConfig } = manifestAt(packageRoot);
const scope = name.split('/')[0];
const standaloneName = module => scope + '/' + module;
const writeJson = (file, body) => writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const registry = 'https://registry.npmjs.org/';
const userConfig = join(output, 'public-user.npmrc');
const globalConfig = join(output, 'public-global.npmrc');
writeFileSync(userConfig, '');
writeFileSync(globalConfig, '');
const npmFlags = [
    '--registry=' + registry, '--userconfig=' + userConfig, '--globalconfig=' + globalConfig,
    '--cache=' + (process.env.FRONTBASE_FRAMEWORK_PROOF_CACHE || join(output, 'npm-cache')), '--prefer-offline', '--no-audit', '--no-fund',
];
const publicEnv = { ...process.env };
for (const key of Object.keys(publicEnv)) {
    if (/^(?:NODE_AUTH_TOKEN|NPM_TOKEN|NPM_CONFIG_(?:_?AUTH.*|TOKEN|USERCONFIG|GLOBALCONFIG|REGISTRY))$/i.test(key)) delete publicEnv[key];
}

function launch(executable, args, cwd, env = process.env) {
    const child = spawn(executable, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', bytes => { stdout += bytes; });
    child.stderr.on('data', bytes => { stderr += bytes; });
    const done = new Promise(resolveResult => {
        child.once('error', error => resolveResult({ error, stdout, stderr }));
        child.once('close', (code, signal) => resolveResult({ code, signal, stdout, stderr }));
    });
    return { child, done, log: () => stdout + '\n' + stderr };
}

async function run(label, executable, args, cwd, env = process.env, deadline = 600_000) {
    const running = launch(executable, args, cwd, env);
    const timer = setTimeout(() => running.child.kill(), deadline);
    const result = await running.done;
    clearTimeout(timer);
    writeFileSync(join(output, label + '.log'), running.log());
    assert.equal(result.code, 0, label + ' failed: ' + (result.error?.message ?? running.log().slice(-4000)));
    return result.stdout;
}

function npm(label, args, cwd) {
    return existsSync(npmCli)
        ? run(label, process.execPath, [npmCli, ...args, ...npmFlags], cwd, publicEnv)
        : run(label, 'npm', [...args, ...npmFlags], cwd, publicEnv);
}

async function freePort() {
    const server = createServer();
    await new Promise((done, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', done);
    });
    const { port } = server.address();
    await new Promise(done => server.close(done));
    return port;
}

async function probeHost(label, port) {
    const origin = 'http://127.0.0.1:' + port;
    let cookie = '';
    const request = (path, method = 'GET', body, authenticated = true) => fetch(origin + path, {
        method, redirect: 'manual', signal: AbortSignal.timeout(12_000),
        headers: {
            origin, 'sec-fetch-site': 'same-origin', connection: 'close',
            ...(authenticated && cookie ? { cookie } : {}),
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const assertHttp = async (response, accepted, operation) => {
        if (!accepted.includes(response.status)) assert.fail( label + ' ' + operation + ' HTTP ' + response.status + ': ' + await response.clone().text().then(text => text.slice(0, 240)));
        return response;
    };

    let healthy = false;
    for (let attempt = 0; attempt < 65; attempt++) {
        if ((await fetch(origin + '/health', { signal: AbortSignal.timeout(12_000) }).catch(() => null))?.ok) {
            healthy = true;
            break;
        }
        await wait(1000);
    }
    assert.ok(healthy, label + ' did not report healthy state');
    const status = await (await assertHttp(await request('/api/console/setup/status'), [200], 'setup status')).json();
    assert.equal(status.needsSetup, true);
    assert.equal(status.setupAuthorized, true);

    const admin = { email: 'npm-proof@example.com', password: 'Fb!0-' + randomBytes(16).toString('hex') };
    await (await assertHttp(await request('/api/console/setup', 'POST', admin), [200], 'first admin')).arrayBuffer();
    // Allow the local Worker proxy to finish releasing the first-run request.
    await wait(800);
    const login = await assertHttp(await request('/api/auth/login', 'POST', admin), [200], 'admin sign-in');
    await login.arrayBuffer();
    cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    assert.ok(cookie, 'Admin cookie missing');

    const html = await (await assertHttp(await request('/frontbase-admin/'), [200], 'admin SPA')).text();
    const asset = html.match(/<script\b[^>]+\bsrc="([^"]+\.js)"/)?.[1];
    assert.ok(asset?.startsWith('/frontbase-admin/assets/'), 'Expected the full built console shell');
    await (await assertHttp(await request(asset), [200], 'console JavaScript')).arrayBuffer();

    const page = await (await assertHttp(await request('/api/pages/', 'POST', { name: 'Packaged Frontbase', slug: 'npm-proof' }), [201], 'create page')).json();
    const pageId = page.data?.id;
    assert.ok(pageId, 'No new page ID');
    await (await assertHttp(await request('/api/pages/' + pageId + '/publish/local/', 'POST', {}), [200], 'publish page')).arrayBuffer();
    await (await assertHttp(await request('/npm-proof', 'GET', undefined, false), [200], 'anonymous published page')).arrayBuffer();
    const closed = await (await request('/api/console/setup/status')).json();
    assert.equal(closed.needsSetup, false);
    await (await assertHttp(await request('/api/console/setup', 'POST', admin), [410], 'setup closed')).arrayBuffer();
    console.log(label + ': health, first admin, closed setup, console assets, and public page passed');
    return { setupClosed: true, consoleAsset: asset, publishedPage: '/npm-proof' };
}

async function packPackage(source, packageName, logPrefix = '') {
    const published = manifestAt(source);
    assert.equal(published.name, packageName);
    assert.equal(published.version, version);
    assert.deepEqual(published.publishConfig, publishConfig);
    const packResult = JSON.parse(await npm(logPrefix + 'pack', ['pack', source, '--pack-destination', output, '--json'], output));
    const packed = Array.isArray(packResult) ? packResult[0] : packResult[packageName];
    assert.ok(packed, 'Missing pack metadata for ' + packageName);
    const archive = join(output, packed.filename);
    assert.equal(packed.version, version);
    assert.ok(!packed.files.some(file => file.path.startsWith('standalone/')), 'Tarball includes nested standalone builds');
    assert.ok(packed.files.some(file => file.path === 'LICENSE'), packageName + ' has no license in its tarball');
    const runtime = published.exports['./agent/browser-runtime'] ?? published.exports['./browser-runtime'];
    if (runtime) {
        assert.ok(packed.files.some(file => './' + file.path === runtime.import), 'Missing browser SDK entry');
        for (const prefix of ['wllama-', 'ort-wasm-simd-threaded-']) {
            const modules = packed.files.filter(({path}) => path.includes('/assets/' + prefix) && path.endsWith('.wasm'));
            assert.equal(modules.length, 1, packageName + ' must contain one ' + prefix + ' WASM module');
            assert.ok(('./' + modules[0].path).startsWith(runtime.import.slice(0, runtime.import.lastIndexOf('/') + 1) + 'assets/'));
        }
    }
    return { published, packed, archive, logPrefix };
}

async function verifyPackage(proof, consumerName, registry, expectedPackages = [proof.published.name]) {
    const { published, packed, archive, logPrefix } = proof;
    const packageName = published.name;
    const consumer = join(output, consumerName);
    mkdirSync(consumer);
    writeJson(join(consumer, 'package.json'), { name: consumerName, private: true, type: 'module' });
    if (registry) writeFileSync(join(consumer, '.npmrc'), scope + ':registry=' + registry + '\n');
    const taggedName = publishConfig.tag === 'latest' ? packageName : packageName + '@' + publishConfig.tag;
    await npm(logPrefix + 'clean-install', [
        'install', '--save-exact', registry ? taggedName : archive,
        'typescript@6.0.3', '@types/node@24.10.0',
    ], consumer);
    const installed = join(consumer, 'node_modules', packageName);
    assert.equal(manifestAt(installed).version, version);
    assert.ok(!existsSync(join(consumer, 'node_modules', '@frontbase')), 'Install depended on workspace packages');
    const installedPackages = readdirSync(join(consumer, 'node_modules', scope))
        .map(standaloneName).sort();
    assert.deepEqual(installedPackages, expectedPackages.toSorted(), 'Unexpected Frontbase dependencies for ' + packageName);
    for (const dependency of installedPackages) {
        assert.equal(manifestAt(join(consumer, 'node_modules', dependency)).version, version);
    }
    if (packageName !== name) {
        assert.ok(!existsSync(join(installed, 'app')), 'Standalone package includes the full app');
        assert.ok(!existsSync(join(installed, 'console')), 'Standalone package includes the admin console');
    }

    const specifiers = Object.keys(published.exports).map(key => packageName + key.slice(1));
    writeFileSync(join(consumer, 'verify-exports.mjs'), [
        "import assert from 'node:assert/strict';",
        "import { existsSync } from 'node:fs';",
        "import { createRequire } from 'node:module';",
        'const require = createRequire(import.meta.url);',
        'let registrations = 0;',
        'globalThis.AudioWorkletProcessor = class {};',
        'globalThis.registerProcessor = (name, processor) => { assert.equal(typeof processor, "function"); registrations++; };',
        'const commonJs = ' + JSON.stringify(Object.entries(published.exports)
            .filter(([, target]) => target.require).map(([key]) => packageName + key.slice(1))) + ';',
        'const specifiers = ' + JSON.stringify(specifiers) + ';',
        'for (const specifier of specifiers) {',
        '    const loaded = await (specifier.endsWith(".json") ? import(specifier, { with: { type: "json" } }) : import(specifier));',
        '    if (!specifier.endsWith("/ext-mcp") && !specifier.endsWith("/stt/worklet")) assert.ok(Object.keys(loaded).length, "Empty export " + specifier);',
        '    if (commonJs.includes(specifier)) { const value = require(specifier); if (!specifier.endsWith("/stt/worklet")) assert.ok(Object.keys(value).length, "Empty CommonJS export " + specifier); }',
        '    console.log("Imported " + specifier);',
        '}',
        'assert.equal(registrations, specifiers.some(specifier => specifier.endsWith("/stt/worklet")) ? 2 : 0);',
        'const appModule = ' + JSON.stringify([name + '/app']) + '.find(candidate => specifiers.includes(candidate));',
        'if (appModule) {',
        '    const app = await import(appModule);',
        '    for (const url of Object.values(app)) assert.ok(existsSync(url));',
        '    assert.ok(existsSync(new URL("frontbase-admin/index.html", app.assetsDirectory)));',
        '    assert.ok(existsSync(new URL("react/hydrate.js", app.assetsDirectory)));',
        '}',
        'const consoleModule = ' + JSON.stringify(standaloneName('console')) + ';',
        'if (specifiers.includes(consoleModule)) {',
        '    const console = await import(consoleModule);',
        '    assert.ok(existsSync(new URL("frontbase-admin/index.html", console.assetsDirectory)));',
        '    assert.ok(existsSync(new URL("frontbase-setup/spa.js", console.assetsDirectory)));',
        '    assert.ok(existsSync(new URL("react/hydrate.js", console.assetsDirectory)));',
        '}',
        'const dockerModule = ' + JSON.stringify(standaloneName('agent') + '/docker') + ';',
        'if (specifiers.includes(dockerModule)) {',
        '    const docker = await import(dockerModule);',
        '    assert.ok(existsSync(docker.dockerfile));',
        '    assert.ok(existsSync(new URL("start-frontagent.sh", docker.buildContext)));',
        '}',
    ].join('\n') + '\n');
    await run(logPrefix + 'runtime-exports', process.execPath, ['verify-exports.mjs'], consumer);
    writeFileSync(join(consumer, 'consumer.ts'), specifiers.filter(specifier => !specifier.endsWith('.json'))
        .map((specifier, i) => 'export type Export' + i + ' = typeof import(' + JSON.stringify(specifier) + ');').join('\n') + '\n');
    const typeFiles = ['consumer.ts'];
    let readmeExample;
    if (consumerName === 'agent-consumer' || consumerName === 'liteparse-consumer') {
        const readme = readFileSync(join(installed, 'README.md'), 'utf8');
        const match = /\x60\x60\x60js\r?\n([\s\S]+?)\r?\n\x60\x60\x60/.exec(readme);
        assert.ok(match, 'Standalone README is missing its JavaScript example');
        readmeExample = match[1] + '\n';
        writeFileSync(join(consumer, 'readme-example.ts'), readmeExample);
        typeFiles.push('readme-example.ts');
    }
    for (const mode of ['NodeNext', 'Bundler']) {
        const config = 'tsconfig.' + mode + '.json';
        writeJson(join(consumer, config), {
            compilerOptions: {
                module: mode === 'Bundler' ? 'ESNext' : mode, moduleResolution: mode, target: 'ES2022',
                strict: true, noEmit: true, skipLibCheck: false, types: ['node'], lib: ['ES2022', 'DOM', 'DOM.Iterable'],
            },
            files: typeFiles,
        });
        await run(logPrefix + 'types-' + mode, process.execPath, ['node_modules/typescript/bin/tsc', '-p', config, '--pretty', 'false'], consumer);
    }

    if (consumerName === 'agent-consumer') {
        await run('standalone-agent-acceptance', process.execPath, [
            resolve(packageRoot, '../agent/src/acceptance/run.mjs'), installed,
        ], consumer);
        const runtimeFiles = readdirSync(join(installed, 'browser-runtime', 'dist', 'assets'));
        assert.ok(runtimeFiles.some(file => /^wllama-.*\.wasm$/.test(file)));
    }
    if (consumerName === 'liteparse-consumer') {
        writeFileSync(join(consumer, 'readme-example.mjs'), readmeExample);
        const result = await run('liteparse-readme-example', process.execPath, ['readme-example.mjs'], consumer);
        assert.match(result, /Ada/);
    }
    console.log(packageName + ': verified ' + specifiers.length + ' imports and strict NodeNext and Bundler types');
    return { published, packed, archive, consumer, installed, specifiers };
}

console.log('Proof directory: ' + output);
const full = await packPackage(distribution, name);
const { published, packed, archive, consumer, installed, specifiers } = await verifyPackage(full, 'consumer');
await run('agent-acceptance', process.execPath, [resolve(packageRoot, '../agent/src/acceptance/run.mjs'), installed, join(packageRoot, 'acceptance-exports.json')], consumer);

const standaloneDir = join(distribution, 'standalone');
const standaloneModules = readdirSync(standaloneDir);
assert.ok(!standaloneModules.includes('app'), 'Host entry points must ship only in the full package');
assert.ok(specifiers.includes(name + '/app'));
const standaloneProofs = new Map();
for (const module of standaloneModules) {
    const proof = await packPackage(join(standaloneDir, module), standaloneName(module), module + '-');
    standaloneProofs.set(proof.published.name, proof);
}
assert.equal([...standaloneProofs.values()].reduce((count, proof) => count + Object.keys(proof.published.exports).length, 0), specifiers.length - 1);

function dependencyClosure(packageName, visited = new Set()) {
    if (visited.has(packageName)) return visited;
    visited.add(packageName);
    const manifest = standaloneProofs.get(packageName).published;
    for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies, ...manifest.optionalDependencies })) {
        if (standaloneProofs.has(dependency)) dependencyClosure(dependency, visited);
    }
    return visited;
}

const previewRegistry = await startPreviewRegistry([...standaloneProofs.values()]);
const standalone = {};
try {
    const results = [];
    for (let offset = 0; offset < standaloneModules.length; offset += batchSize) {
        const batch = standaloneModules.slice(offset, offset + batchSize);
        const batchResults = await Promise.allSettled(batch.map(async module => {
            const packageName = standaloneName(module);
            const dependencies = [...dependencyClosure(packageName)];
            const result = await verifyPackage(standaloneProofs.get(packageName), module + '-consumer', previewRegistry.url, dependencies);
            standalone[module] = {
                name: packageName, archive: result.archive, exports: result.specifiers.length,
                compressedBytes: result.packed.size, unpackedBytes: result.packed.unpackedSize,
                integrity: result.packed.integrity, frontbasePackagesInstalled: dependencies.sort(),
            };
            if (module === 'compiler') await probeStandaloneCompiler(result);
        }));
        results.push(...batchResults);
    }
    for (const result of results) if (result.status === 'rejected') console.error(result.reason.message);
    assert.ok(results.every(result => result.status === 'fulfilled'), 'A standalone package failed qualification');
} finally {
    await previewRegistry.close();
}

async function probeStandaloneCompiler({ published, installed, consumer }) {
    const bin = join(installed, published.bin.frontbase);
    assert.equal((await run('compiler-version', process.execPath, [bin, '--version'], consumer)).trim(), version);
    const scaffold = join(consumer, 'project');
    await run('compiler-pure-scaffold', process.execPath, [bin, 'init', scaffold, '--pure'], consumer);
    const generated = manifestAt(scaffold);
    assert.equal(generated.dependencies[standaloneName('edge-core')], version);
    assert.equal(generated.devDependencies[standaloneName('compiler')], version);
    assert.ok(readFileSync(join(scaffold, 'vite.config.ts'), 'utf8').includes(standaloneName('compiler') + '/vite'));
    copyFileSync(join(consumer, '.npmrc'), join(scaffold, '.npmrc'));
    await npm('compiler-project-install', ['install'], scaffold);
    await npm('compiler-project-build', ['run', 'build'], scaffold);
    await npm('compiler-project-test', ['test'], scaffold);

    const fullScaffold = join(consumer, 'full');
    await run('compiler-full-scaffold', process.execPath, [bin, 'init', fullScaffold, '--full'], consumer);
    assert.deepEqual(manifestAt(fullScaffold).dependencies, { [name]: version });
    assertSelfHostFiles(fullScaffold);
}

async function probeFullNode() {
    const port = await freePort();
    const env = {
        ...process.env, PORT: String(port), HOST: '127.0.0.1', APP_DB_URL: 'file:./frontbase.db',
        FRONTBASE_OPEN_SETUP: '1', FRONTBASE_COMPOSE_STACK: '0', ADMIN_EMAIL: '', ADMIN_PASSWORD: '',
        SETUP_TOKEN: '', SESSION_SECRET: '',
    };
    const running = launch(process.execPath, [join(installed, 'app/dist/node.mjs')], consumer, env);
    try {
        return await probeHost('Frontbase full package on Node', port);
    } finally {
        running.child.kill();
        writeFileSync(join(output, 'full-app-node.log'), running.log());
    }
}

await probeFullNode();
const bin = join(installed, published.bin.frontbase);
const reported = await run('cli-version', process.execPath, [bin, '--version'], consumer);
assert.equal(reported.trim(), version);
const scaffold = join(output, 'full-app');
await run('cli-full', process.execPath, [bin, 'init', scaffold, '--full', '--json'], consumer);
const generated = manifestAt(scaffold);
assert.deepEqual(generated.dependencies, { [name]: version });
assert.equal(generated.frontbase.full, 1);
assert.ok(existsSync(join(scaffold, 'Dockerfile')));
assert.ok(existsSync(join(scaffold, 'wrangler.jsonc')));
// Exercise the generated project before publication by installing the same tarball in its place.
copyFileSync(archive, join(scaffold, packed.filename));
writeJson(join(scaffold, 'package.json'), { ...generated, dependencies: { [name]: './' + packed.filename } });
await npm('scaffold-install', ['install'], scaffold);

const installedBin = join(scaffold, 'node_modules', name, published.bin.frontbase);
assert.ok(!existsSync(join(scaffold, 'node_modules', standaloneName('app'))));
for (const target of ['docker', 'cloudflare', 'vercel']) {
    await run('cli-dry-' + target, process.execPath, [installedBin, 'deploy', '--target', target, '--dry-run'], scaffold);
}
assert.deepEqual(readFileSync(join(scaffold, '.frontbase/vercel/function.mjs')), readFileSync(join(installed, 'app/dist/vercel.mjs')));
function assertSelfHostFiles(directory) {
    const files = [
        ['docker-compose.yml', 'compose.yaml'], ['.env.example', '.env.example'],
        ...['tools-service.mjs', 'tools-execute.mjs'].map(file => {
            const path = 'scripts/self-host/' + file;
            return [path, path];
        }),
    ];
    for (const [source, destination] of files) {
        const expected = readFileSync(join(packageRoot, '../..', source), 'utf8').replace(/\r\n/g, '\n');
        assert.equal(readFileSync(join(directory, destination), 'utf8'), expected, 'Scaffold differs at ' + destination);
    }
}
assertSelfHostFiles(scaffold);
async function verifyDocker() {
    const port = await freePort();
    const project = 'frontbase-npm-proof-' + randomBytes(5).toString('hex');
    const env = { ...process.env, COMPOSE_PROJECT_NAME: project, FRONTBASE_PORT: String(port), FRONTBASE_OPEN_SETUP: '1',
        FRONTBASE_BIND_ADDRESS: '127.0.0.1', FRONTBASE_CMS_IMAGE: project + '-cms', FRONTBASE_AGENT_IMAGE: project + '-agent' };
    const args = ['compose', '-p', project];
    try {
        await run('docker-compose-up', process.execPath, [installedBin, 'deploy', '--target', 'docker'], scaffold, env, 900_000);
        return await probeHost('Docker Compose', port);
    } finally {
        await run('docker-compose-down', 'docker', [...args, 'down', '--volumes'], scaffold, env).catch(error => console.warn(error.message));
    }
}

async function verifyCloudflare() {
    const port = await freePort();
    const wrangler = join(scaffold, 'node_modules', 'wrangler');
    const cli = join(wrangler, manifestAt(wrangler).bin.wrangler);
    const args = generated.scripts['dev:cloudflare'].split(' ').slice(1);
    // A standalone local Worker run makes no changes in a cloud account.
    // Keep local D1 state near the proof root to stay within Windows path limits.
    const state = join(output, 'd1');
    const running = launch(process.execPath, [cli, ...args, '--port', String(port), '--persist-to', state],
        scaffold, { ...process.env, WRANGLER_SEND_METRICS: 'false' });
    try {
        return await probeHost('Cloudflare Workers and D1 (local)', port);
    } finally {
        running.child.kill();
        writeFileSync(join(output, 'wrangler-local.log'), running.log());
    }
}

async function verifyVercel() {
    const port = await freePort();
    const dbPort = await freePort();
    const container = 'frontbase-npm-libsql-' + randomBytes(5).toString('hex');
    const env = { ...publicEnv, PORT: String(port), APP_DB_URL: 'http://127.0.0.1:' + dbPort,
        APP_DB_AUTH_TOKEN: '', FRONTBASE_OPEN_SETUP: '1', SESSION_SECRET: randomBytes(32).toString('hex'),
        ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SETUP_TOKEN: '', FRONTBASE_BOOTSTRAP: '' };
    await run('libsql-up', 'docker', ['run', '-d', '--rm', '--name', container,
        '-p', '127.0.0.1:' + dbPort + ':8080', 'ghcr.io/libsql/sqld@sha256:b222f502b20d8e6268293a729e3727f6f6f387e65a30dd73f383850f4c1a6606'], scaffold);
    const running = launch(process.execPath, [join(packageRoot, 'test/vercel-function.mjs')], scaffold, env);
    try {
        return await probeHost('Vercel function with HTTP libSQL (local)', port);
    } finally {
        running.child.kill();
        writeFileSync(join(output, 'vercel-function.log'), running.log());
        await run('libsql-down', 'docker', ['stop', container], scaffold);
    }
}

const checks = [verifyDocker, verifyCloudflare, verifyVercel];
const hostResults = [];
for (let i = 0; i < checks.length; i += batchSize) {
    hostResults.push(...await Promise.allSettled(checks.slice(i, i + batchSize).map(check => check())));
}
const hostNames = ['docker', 'cloudflareLocal', 'vercelFunctionLocal'];
const hosts = Object.fromEntries(hostResults.map((result, i) => [hostNames[i], result.status === 'fulfilled' ? result.value : { error: result.reason.message }]));
const evidence = { package: name, version, archive, integrity: packed.integrity, compressedBytes: packed.size,
    unpackedBytes: packed.unpackedSize, exports: specifiers.length, strictTypes: ['NodeNext', 'Bundler'], standalone, hosts };
writeJson(join(output, 'receipt.json'), evidence);
for (const result of hostResults) if (result.status === 'rejected') console.error(result.reason.message);
assert.ok(hostResults.every(result => result.status === 'fulfilled'), 'One or more clean full-app hosts failed');
console.log(JSON.stringify(evidence, null, 2));
