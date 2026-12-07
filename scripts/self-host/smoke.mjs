// Run once against a disposable, uninitialized Docker project.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';

const [originArgument, envFile, mode] = process.argv.slice(2);
assert.ok(originArgument && envFile, 'Usage: node scripts/self-host/smoke.mjs <loopback origin> <fixture env file> [lite]');
const origin = new URL(originArgument).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use an isolated loopback test installation.');
const env = parseEnv(readFileSync(envFile, 'utf8'));
const credentials = { email: 'owner@frontbase.test', password: randomBytes(24).toString('base64url') };
let session = '';
function request(path, { method = 'GET', body, cookie = session } = {}) {
    return fetch(new URL(path, origin), {
        method, redirect: 'manual', signal: AbortSignal.timeout(60_000),
        headers: {
            ...(cookie ? { cookie } : {}),
            ...(body === undefined ? {} : { 'content-type': 'application/json', origin, 'x-frontbase-editor': '1' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}
async function json(response, status) {
    assert.equal(response.status, status, String(response.url));
    return response.json();
}

assert.equal((await request('/health')).status, 200);
assert.equal((await request('/api/pages/')).status, 401);
const status = await json(await request('/api/console/setup/status'), 200);
assert.deepEqual([status.needsSetup, status.setupEnabled], [true, true]);
assert.equal((await request('/api/console/setup', { method: 'POST', body: credentials })).status, 403);
const claim = await request('/api/console/setup/claim', { method: 'POST', body: { setupToken: env.SETUP_TOKEN } });
assert.equal(claim.status, 200);
assert.equal((await request('/api/console/setup', { method: 'POST', body: credentials, cookie: claim.headers.get('set-cookie').split(';')[0] })).status, 200);
const login = await request('/api/auth/login', { method: 'POST', body: credentials });
assert.equal(login.status, 200);
session = login.headers.get('set-cookie').split(';')[0];
assert.equal((await request('/api/auth/me')).status, 200);
assert.equal((await request('/frontbase-admin/pages')).status, 200);
for (const path of ['/api/edge-caches/', '/api/edge-queues/']) {
    const listing = await request(path);
    assert.equal(listing.status, 200);
    const body = await listing.text();
    assert.ok(!env.FRONTBASE_REDIS_PASSWORD || !body.includes(env.FRONTBASE_REDIS_PASSWORD));
}

const sources = await json(await request('/api/edge-workspace-models'), 200);
const model = sources.sources.find(source => source.name === 'FrontAgent · Docker Hosted · Qwen3.5-0.8B');
const providers = await json(await request('/api/storage/providers/'), 200);
const garage = providers.find(provider => provider.name === 'Garage (deployment)');
if (mode === 'lite') {
    assert.equal(model, undefined);
    assert.equal(garage, undefined);
    const options = { method: 'POST', body: { bucket: 'files', path: 'unconfigured.txt' } };
    assert.equal((await request('/api/storage/upload-url', options)).status, 503);
    console.log('PASS fresh SQLite-only install, administrator setup, login and disabled integrations');
    process.exit(0);
}

const page = await json(await request('/api/pages/', { method: 'POST', body: {
    name: 'Fresh Compose acceptance', slug: 'compose-acceptance', isPublic: true,
    layout_data: { root: {}, content: [{ id: 'heading', type: 'Heading', props: { text: 'Fresh Compose published marker' } }] },
} }), 201);
const pageId = page.data?.id ?? page.id;
assert.ok(pageId);
assert.equal((await request('/api/pages/' + pageId + '/publish/local/', { method: 'POST', body: {} })).status, 200);
const published = await request('/compose-acceptance', { cookie: '' });
assert.equal(published.status, 200);
assert.ok((await published.text()).includes('Fresh Compose published marker'));
console.log('PASS fresh administrator, login and anonymous published page');

assert.ok(garage, 'Garage deployment binding');
const path = 'compose-smoke/check.txt';
const settings = { provider_id: garage.id, bucket: 'files', path, contentType: 'text/plain' };
const upload = await json(await request('/api/storage/upload-url', { method: 'POST', body: settings }), 200);
const uploadUrl = new URL(upload.url, origin);
assert.equal(uploadUrl.origin, origin);
assert.equal((await fetch(uploadUrl, { method: 'PUT', headers: upload.headers, body: 'Garage test data' })).status, 200);
const params = new URLSearchParams({ bucket: 'files', path, provider_id: garage.id });
const download = await json(await request('/api/storage/signed-url?' + params), 200);
const downloadUrl = new URL(download.signedUrl, origin);
assert.equal(downloadUrl.origin, origin);
const received = await fetch(downloadUrl);
assert.equal(received.status, 200);
assert.equal(await received.text(), 'Garage test data');
const tampered = new URL(downloadUrl);
tampered.pathname = tampered.pathname.replace('check.txt', 'other.txt');
assert.ok([403, 404].includes((await fetch(tampered)).status));
assert.equal((await fetch(new URL(downloadUrl.pathname, origin))).status, 404);
console.log('PASS Garage same-origin signed PUT/GET and unsigned or tampered requests denied');

assert.ok(model, 'hosted FrontAgent model binding');
const stream = await request('/api/edge-workspace-models/chat', { method: 'POST', body: {
    source: model.id, model: model.model, messages: [{ role: 'user', content: 'Reply with just the word READY.' }],
} });
assert.equal(stream.status, 200);
assert.match(stream.headers.get('content-type'), /^text\/event-stream/);
let output = '';
for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) output += chunk;
assert.match(output, /"content":"[^"]+/);
assert.match(output, /data: \[DONE\]/);
console.log('PASS hosted Qwen streamed text and completion from the Workspace Agent endpoint');
assert.equal((await request('/api/system/queue/receive', {
    method: 'POST', body: { tenant: '_root', type: 'execution' }, cookie: '',
})).status, 401);
console.log('PASS unsigned queue callback denied');
