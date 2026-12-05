import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { migrateUp } from '../dist/db/migrations.js';
import { createCompatApp } from '../dist/compat/app.js';

const db = sqliteRunner(':memory:');
await migrateUp(db);
let script, streaming, submissions = 0, polls = 0, cancels = 0, time = Date.now();
let remoteStatus = 'RUNNING';
const upstreamKey = 'TEST'.repeat(12);
const jobId = crypto.randomUUID();
const app = await createCompatApp({
    makeRunner: async () => db, now: () => new Date(time).toISOString(),
    sessionSecret: 'kaggle-lifecycle-test-01234567890123456789',
    resolvePrincipal: async r => ({ user: r.headers.has('role') ? { role: r.headers.get('role'), id: 'test' } : null, tenant: r.headers.get('tenant') }),
    externalFetch: async (url, init) => {
        const req = new Request(url, init), body = await req.json();
        if (req.url.endsWith('/introspect')) return Response.json({ username: 'owner', active: body.token === 'test-kaggle-pat' });
        if (new URL(req.url).hostname === 'temporary.trycloudflare.com') {
            assert.equal(req.headers.get('Authorization'), 'Bearer ' + upstreamKey);
            if (req.url.endsWith('/jobs')) { polls = 0; streaming = body.stream === true; return Response.json({ id: jobId }, { status: 201 }); }
            if (req.url.endsWith('/cancel')) { cancels++; return Response.json({}); }
            assert.ok(req.url.endsWith('/' + jobId + '/poll'));
            if (!streaming) return Response.json({ parts: [{status: 200, sse: false}, {data: btoa('{"choices":[{"message":{"content":"hi"}}]}')}, {done: true}] });
            const parts = ++polls === 1 ? [{status: 200, sse: true}, {data: btoa('data: first\n\n')}]
                : [{data: btoa('data: [DONE]\n\n')}, {done: true}];
            return Response.json({ parts });
        }
        assert.equal(req.headers.get('Authorization'), 'Bearer test-kaggle-pat');
        if (req.url.endsWith('/ListModels')) return Response.json({ models: [{ ref: 'owner/chat', instances: [{ framework: 'MODEL_FRAMEWORK_GGUF', slug: 'q4', versionNumber: 2 }] }] });
        if (req.url.endsWith('/ListModelInstanceVersionFiles')) return Response.json({ files: [{ name: 'chat.gguf' }, { name: '../bad.gguf' }] });
        if (req.url.endsWith('/SaveKernel')) {
            submissions++;
            assert.equal(body.isPrivate, true);
            assert.deepEqual(body.modelDataSources, ['owner/chat/gguf/q4/2']);
            assert.ok(!body.text.includes('test-kaggle-pat'));
            assert.equal(body.enableInternet, true);
            assert.equal(body.enableGpu, true);
            assert.match(body.text, /--list-devices/);
            assert.match(body.text, /if digest.hexdigest\(\) != expected:/);
            script = body.text;
            return Response.json({ ref: body.slug, versionNumber: 1 });
        }
        assert.ok(req.url.endsWith('/GetKernelSessionStatus'));
        assert.equal(body.userName, 'owner');
        return Response.json({ status: remoteStatus });
    },
});
async function call(path, body, role = 'owner', tenant = 'acme', headers = {}) {
    return app.fetch(new Request('https://console.example.com' + path, { method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...(role ? { role, tenant } : {}), ...headers }, body: body && JSON.stringify(body) }));
}
const account = await (await call('/api/edge-providers/', { provider: 'kaggle', name: 'GPU', config: { api_token: 'test-kaggle-pat' } })).json();
const base = '/api/edge-kaggle/' + account.id;
const ref = 'owner/chat/gguf/q4/2';
assert.deepEqual((await (await call(base + '/models?mine=1')).json()).items, [ref]);
assert.deepEqual((await (await call(base + '/files?ref=' + ref)).json()).items, ['chat.gguf']);
const data = { id: crypto.randomUUID(), ref, file: 'chat.gguf', minutes: 60 };
const list = base + '/deployments', run = list + '/' + data.id;
assert.equal((await call(list, data, 'member')).status, 403);
assert.equal((await call(list, data, null)).status, 401);
assert.equal((await call(list, { ...data, file: '../chat.gguf' })).status, 400);
const results = await Promise.all([call(list, data), call(list, data)]);
assert.deepEqual(results.map(r => r.status).sort(), [200, 201]);
assert.equal(submissions, 1);
const credentials = await (await call(run + '/credentials', {})).json();
const [listing] = await (await call(list)).json();
assert.equal(listing.base_url,credentials.base_url);
assert.ok(!JSON.stringify(listing).includes(credentials.api_key));
assert.equal((await call(run + '/test', {}, 'member')).status,403);
assert.equal((await call(run + '/test', {}, 'owner','other')).status,404);
assert.equal((await call(run + '/test', {})).status,503);
const inference = new URL(credentials.base_url).pathname;
const chat = (apiKey = credentials.api_key) => call(inference + '/chat/completions', { model: 'model', stream: true, messages: [] }, null, '', { authorization: 'Bearer ' + apiKey });
assert.equal((await chat()).status, 503);
assert.equal((await chat('wrong')).status, 401);
assert.equal((await chat('fb_llm_' + 'a'.repeat(72))).status, 401);
assert.equal((await call(inference.replace('/acme/', '/different/') + '/models', undefined, null, '', { authorization: 'Bearer ' + credentials.api_key })).status, 401);
assert.equal((await call(run + '/stop', {}, 'owner', 'different')).status, 404);
assert.equal((await call(run + '/status')).status, 200);
const callback = '/api/kaggle-session/acme/' + data.id;
const capability = script.match(/AUTH = .*"Bearer " \+ "([\w-]+)"/)[1];
const preview = await (await call(run + '/source')).json();
assert.equal(preview.files['notebook.py'], script.replace(capability, '<redacted>'));
assert.equal((await call(run + '/source', undefined, 'owner', 'other')).status, 404);
assert.equal((await call(run + '/source', undefined, null)).status, 401);
const key = 'TEST'.repeat(12);
const ready = { phase: 'ready', key, endpoint: 'https://temporary.trycloudflare.com/v1', transport: 'jobs-v1' };
const beat = body => call(callback, body, null, '', { authorization: 'Bearer ' + capability });
assert.equal((await call(callback, ready, null)).status, 403);
assert.equal((await call(callback, ready, null, '', { authorization: 'Bearer ' + 'a'.repeat(72) })).status, 403);
assert.equal((await beat({ ...ready, endpoint: 'https://localhost/v1' })).status, 400);
assert.equal((await beat(ready)).status, 200);
const agentBase='/api/edge-workspace-models';
const catalog=await (await call(agentBase)).json();
const source=catalog.sources.find(s=>s.id==='notebook:'+data.id);
assert.equal(source.kind,'GPU');assert.equal(source.status,'ready');
assert.ok(!JSON.stringify(catalog).includes(credentials.api_key));
const message={source:source.id,model:'model',messages:[{role:'user',content:'Hi'}]};
assert.equal((await call(agentBase+'/chat',message,'owner','other')).status,404);
assert.equal((await call(agentBase+'/chat',message,'member')).status,403);
const completion=await call(agentBase+'/chat',message);
assert.equal(completion.status,200);
assert.match(completion.headers.get('content-type'),/text\/event-stream/);
assert.match(await completion.text(),/first/);
assert.doesNotMatch(script, /read_server_log|event_lock/);
assert.equal((await beat({...ready,events:[{at:time,event:'untrusted raw output'}]})).status,200);
const statusLog = await (await call(run+'/logs')).json();
assert.equal(statusLog.source,'Session status');
assert.equal(statusLog.entries[0].message,'Last recorded session state: ready');
assert.ok(!JSON.stringify(statusLog).includes('untrusted raw output'));
assert.equal((await call(run+'/logs',undefined,'owner','other')).status,404);
const probe = await call(run + '/test', {});
assert.equal(probe.status,200);
assert.deepEqual(Object.keys(await probe.json()).sort(), ['latency_ms','success']);
assert.ok(!(await (await call(list)).text()).includes(key));
const reveal = await call(run + '/credentials', {});
assert.equal(reveal.headers.get('cache-control'), 'no-store');
assert.deepEqual(await reveal.json(), credentials);
assert.notEqual(credentials.api_key, key);
const batch = await call(inference + '/chat/completions', { model: 'model', messages: [] }, null, '', { authorization: 'Bearer ' + credentials.api_key });
assert.deepEqual(await batch.json(), {choices: [{message:{content:'hi'}}]});
const streamed = await chat();
assert.equal(streamed.status, 200);
assert.match(streamed.headers.get('content-type'), /text\/event-stream/);
const reader = streamed.body.getReader();
assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: first\n\n');
assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: [DONE]\n\n');
assert.equal((await reader.read()).done, true);
const cancelled = await chat(); await cancelled.body.cancel();
assert.equal(cancels, 1);
assert.equal((await call(run + '/credentials', {}, 'member')).status, 403);
const stored = await db.query('SELECT config FROM edge_resources');
assert.ok(!JSON.stringify(stored).includes(key) && !JSON.stringify(stored).includes(capability) && !JSON.stringify(stored).includes(credentials.api_key));
time += 100000;
assert.equal((await chat()).status, 503);
assert.deepEqual(await (await call(run + '/credentials', {})).json(), credentials);
assert.equal((await call(run + '/stop', {})).status, 202);
assert.deepEqual(await (await beat(ready)).json(), { stop: true });
await beat({ phase: 'stopped' });
const [saved] = await (await call(list)).json();
assert.equal(saved.status, 'stopped');
assert.equal(saved.file, data.file);
assert.deepEqual(await (await call(run + '/credentials', {})).json(), credentials);
const firstSlug = (await (await call(list)).json())[0].notebook;
const restarted = await Promise.all([call(run + '/restart', {}), call(run + '/restart', {})]);
assert.deepEqual(restarted.map(r => r.status).sort(), [201, 409]);
assert.equal(submissions, 2);
assert.equal((await (await call(list)).json())[0].notebook, firstSlug);
assert.equal((await beat(ready)).status, 403);
const nextCapability = script.match(/AUTH = .*"Bearer " \+ "([\w-]+)"/)[1];
await call(callback, ready, null, '', { authorization: 'Bearer ' + nextCapability });
assert.deepEqual(await (await call(run + '/credentials', {})).json(), credentials);
assert.equal((await call(run + '/rotate', {}, 'member')).status, 403);
assert.equal((await call(run + '/rotate', {})).status, 204);
assert.equal((await chat()).status, 401);
const rotated = await (await call(run + '/credentials', {})).json();
assert.equal(rotated.base_url, credentials.base_url);
assert.notEqual(rotated.api_key, credentials.api_key);
assert.equal((await call(inference + '/models', undefined, null, '', { authorization: 'Bearer ' + rotated.api_key })).status, 200);
const orphan = { ...data, id: crypto.randomUUID() };
assert.equal((await call(list, orphan)).status, 201);
const early = list + '/' + orphan.id + '/restart';
assert.equal((await call(early, {})).status, 409);
remoteStatus = 'ERROR';
assert.equal((await call(early, {})).status, 201);
assert.equal((await call(early, {})).status, 409, 'stale provider status cannot restart the new generation');
const token = script.match(/AUTH = .*"Bearer " \+ "([\w-]+)"/)[1];
await db.exec('DELETE FROM edge_resources WHERE id = ? AND tenant_slug = ?', [account.id, 'acme']);
const detached = await call('/api/kaggle-session/acme/' + orphan.id, { phase: 'starting' }, null, '', { authorization: 'Bearer ' + token });
assert.deepEqual(await detached.json(), { stop: true });
console.log('Native Kaggle lifecycle, persistent notebook identity, key rotation, stream delivery and cancellation passed');

