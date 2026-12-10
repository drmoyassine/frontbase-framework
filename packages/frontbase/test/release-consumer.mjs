import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const distribution = join(packageRoot, 'dist');
const name = '@drmoyassine/frontbase';
const outputArgument = process.argv.indexOf('--output');
const output = outputArgument === -1 ? mkdtempSync(join(tmpdir(), 'frontbase-framework-proof-'))
    : resolve(process.argv[outputArgument + 1]);
mkdirSync(output, { recursive: true });
const manifestAt = directory => JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
const { version } = manifestAt(packageRoot);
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

async function run(label, executable, args, cwd, env = process.env, deadline = 240_000) {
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
    await assertHttp(await request('/api/console/setup', 'POST', admin), [200], 'first admin');
    // Allow the local Worker proxy to finish releasing the first-run request.
    await wait(800);
    const login = await assertHttp(await request('/api/auth/login', 'POST', admin), [200], 'admin sign-in');
    cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    assert.ok(cookie, 'Admin cookie missing');

    const html = await (await assertHttp(await request('/frontbase-admin/'), [200], 'admin SPA')).text();
    const asset = html.match(/<script\b[^>]+\bsrc="([^"]+\.js)"/)?.[1];
    assert.ok(asset?.startsWith('/frontbase-admin/assets/'), 'Expected the full built console shell');
    await assertHttp(await request(asset), [200], 'console JavaScript');

    const page = await (await assertHttp(await request('/api/pages/', 'POST', { name: 'Packaged Frontbase', slug: 'npm-proof' }), [201], 'create page')).json();
    const pageId = page.data?.id;
    assert.ok(pageId, 'No new page ID');
    await assertHttp(await request('/api/pages/' + pageId + '/publish/local/', 'POST', {}), [200], 'publish page');
    await assertHttp(await request('/npm-proof', 'GET', undefined, false), [200], 'anonymous published page');
    const closed = await (await request('/api/console/setup/status')).json();
    assert.equal(closed.needsSetup, false);
    await assertHttp(await request('/api/console/setup', 'POST', admin), [410], 'setup closed');
    console.log(label + ': health, first admin, closed setup, console assets, and public page passed');
    return { setupClosed: true, consoleAsset: asset, publishedPage: '/npm-proof' };
}

console.log('Proof directory: ' + output);
const published = manifestAt(distribution);
assert.equal(published.name, name);
assert.equal(published.version, version);
assert.equal(published.publishConfig.tag, 'next');
const packed = JSON.parse(await npm('pack', ['pack', distribution, '--pack-destination', output, '--json'], output))[0];
const archive = join(output, packed.filename);
assert.equal(packed.version, version);
const consumer = join(output, 'consumer');
mkdirSync(consumer);
writeJson(join(consumer, 'package.json'), {
    name: 'unified-frontbase-consumer', private: true, type: 'module',
});
await npm('clean-install', ['install', '--save-exact', archive, 'typescript@6.0.3', '@types/node@24.10.0'], consumer);
const installed = join(consumer, 'node_modules', name);
assert.equal(manifestAt(installed).version, version);
assert.ok(!existsSync(join(consumer, 'node_modules', '@frontbase')), 'Install depended on separately resolved internal packages');

const specifiers = Object.keys(published.exports).map(key => name + key.slice(1));
writeFileSync(join(consumer, 'verify-exports.mjs'), [
    "import assert from 'node:assert/strict';",
    "import { existsSync } from 'node:fs';",
    "import { createRequire } from 'node:module';",
    'const require = createRequire(import.meta.url);',
    'let registrations = 0;',
    'globalThis.AudioWorkletProcessor = class {};',
    'globalThis.registerProcessor = (name, processor) => { assert.equal(typeof processor, "function"); registrations++; };',
    'const commonJs = ' + JSON.stringify(Object.entries(published.exports)
        .filter(([, target]) => target.require).map(([key]) => name + key.slice(1))) + ';',
    'const specifiers = ' + JSON.stringify(specifiers) + ';',
    'for (const specifier of specifiers) {',
    '    const loaded = await (specifier.endsWith(".json") ? import(specifier, { with: { type: "json" } }) : import(specifier));',
    '    if (!specifier.endsWith("/agent/ext-mcp") && !specifier.endsWith("/stt/worklet")) assert.ok(Object.keys(loaded).length, "Empty export " + specifier);',
    '    if (commonJs.includes(specifier)) { const value = require(specifier); if (!specifier.endsWith("/stt/worklet")) assert.ok(Object.keys(value).length, "Empty CommonJS export " + specifier); }',
    '    console.log("Imported " + specifier);',
    '}',
    'assert.equal(registrations, 2, "AudioWorklet registered in both module formats");',
    'const app = await import("@drmoyassine/frontbase/app");',
    'for (const url of Object.values(app)) assert.ok(existsSync(url));',
    'assert.ok(existsSync(new URL("frontbase-admin/index.html", app.assetsDirectory)));',
    'assert.ok(existsSync(new URL("react/hydrate.js", app.assetsDirectory)));',
].join('\n') + '\n');
await run('runtime-exports', process.execPath, ['verify-exports.mjs'], consumer);
writeFileSync(join(consumer, 'consumer.ts'), specifiers.filter(specifier => !specifier.endsWith('.json'))
    .map((specifier, i) => 'export type Export' + i + ' = typeof import(' + JSON.stringify(specifier) + ');').join('\n') + '\n');
for (const mode of ['NodeNext', 'Bundler']) {
    const config = 'tsconfig.' + mode + '.json';
    writeJson(join(consumer, config), {
        compilerOptions: {
            module: mode === 'Bundler' ? 'ESNext' : mode, moduleResolution: mode, target: 'ES2022',
            strict: true, noEmit: true, skipLibCheck: false, types: ['node'], lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        },
        files: ['consumer.ts'],
    });
    await run('types-' + mode, process.execPath, ['node_modules/typescript/bin/tsc', '-p', config, '--pretty', 'false'], consumer);
}
await run('agent-acceptance', process.execPath, [resolve(packageRoot, '../agent/src/acceptance/run.mjs'), installed, join(packageRoot, 'acceptance-exports.json')], consumer);
console.log('Clean npm install verified ' + specifiers.length + ' runtime exports and strict NodeNext and Bundler types');

const bin = join(installed, published.bin.frontbase);
const reported = await run('cli-version', process.execPath, [bin, '--version'], consumer);
assert.equal(reported.trim(), version);
const scaffold = join(output, 'standalone-app');
await run('cli-full', process.execPath, [bin, 'init', scaffold, '--full', '--json'], consumer);
const generated = manifestAt(scaffold);
assert.deepEqual(generated.dependencies, { [name]: version });
assert.ok(existsSync(join(scaffold, 'Dockerfile')));
assert.ok(existsSync(join(scaffold, 'wrangler.jsonc')));
// Exercise the generated project before publication by installing the same tarball in its place.
copyFileSync(archive, join(scaffold, packed.filename));
writeJson(join(scaffold, 'package.json'), { ...generated, dependencies: { [name]: './' + packed.filename } });
await npm('scaffold-install', ['install'], scaffold);

async function verifyDocker() {
    const port = await freePort();
    const project = 'frontbase-npm-proof-' + randomBytes(5).toString('hex');
    const env = { ...process.env, FRONTBASE_PORT: String(port), FRONTBASE_OPEN_SETUP: '1' };
    const args = ['compose', '-p', project];
    try {
        await run('docker-compose-up', 'docker', [...args, 'up', '-d', '--build'], scaffold, env, 480_000);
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
    const running = launch(process.execPath, [cli, ...args, '--port', String(port)], scaffold, { ...process.env, WRANGLER_SEND_METRICS: 'false' });
    try {
        return await probeHost('Cloudflare Workers and D1 (local)', port);
    } finally {
        running.child.kill();
        writeFileSync(join(output, 'wrangler-local.log'), running.log());
    }
}

const hostResults = await Promise.allSettled([verifyDocker(), verifyCloudflare()]);
const hostNames = ['docker', 'cloudflareLocal'];
const hosts = Object.fromEntries(hostResults.map((result, i) => [hostNames[i], result.status === 'fulfilled' ? result.value : { error: result.reason.message }]));
const evidence = { package: name, version, archive, integrity: packed.integrity, compressedBytes: packed.size,
    unpackedBytes: packed.unpackedSize, exports: specifiers.length, strictTypes: ['NodeNext', 'Bundler'], hosts };
writeJson(join(output, 'receipt.json'), evidence);
for (const result of hostResults) if (result.status === 'rejected') console.error(result.reason.message);
assert.ok(hostResults.every(result => result.status === 'fulfilled'), 'One or more clean full-app hosts failed');
console.log(JSON.stringify(evidence, null, 2));
