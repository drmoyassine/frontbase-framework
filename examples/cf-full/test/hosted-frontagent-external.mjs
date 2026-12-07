// Run from outside the containers against an isolated Compose project.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const [url, fixtureEnv, enrolledSession] = process.argv.slice(2);
assert.ok(url && fixtureEnv, 'Pass the loopback URL and disposable installation environment file.');
const origin = new URL(url).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname));
const env = parseEnv(readFileSync(fixtureEnv, 'utf8'));
let cookie = enrolledSession && readFileSync(enrolledSession, 'utf8').trim();
if (!cookie) {
    const login = await fetch(origin + '/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }),
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
}
const managed = (path, method = 'GET', body) => fetch(origin + path, {
    method, headers: { Cookie: cookie, Origin: origin, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(15_000),
});
const accessResponse = await managed('/api/frontagent/access');
assert.equal(accessResponse.status, 200);
const access = await accessResponse.json();
assert.equal(access.model, 'qwen3.5-0.8b');
const keyPath = '/api/edge-api-keys';
const disposeKeys = [];
async function createKey(scope) {
    const response = await managed(keyPath, 'POST', { name: 'Hosted FrontAgent test ' + randomUUID(), scope });
    assert.equal(response.status, 201);
    const created = await response.json();
    disposeKeys.push(created.id);
    return created;
}
const call = (path, key, init = {}) => fetch(origin + path, {
    ...init, redirect: 'manual', signal: AbortSignal.timeout(90_000),
    headers: { ...(key && { Authorization: 'Bearer ' + key }), ...init.headers },
});

async function chat(key, input) {
    const response = await call(access.apiPath + '/chat/completions', key, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: access.model, max_tokens: 96, ...input }),
    });
    if (response.status !== 200) throw new Error('Unexpected chat status ' + response.status + ': ' + await response.text());
    if (!input.stream) return response.json();
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    const chunks = [];
    let remaining = '';
    let done = false;
    for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
        remaining += text;
        const lines = remaining.split('\n');
        remaining = lines.pop();
        for (const line of lines) {
            if (line === 'data: [DONE]') done = true;
            else if (line.startsWith('data: ')) chunks.push(JSON.parse(line.slice(6)));
        }
    }
    assert.ok(done);
    return chunks;
}

let mcp;
try {
    const normal = await createKey('user');
    const hosted = await createKey('frontagent');
    const listing = await (await managed(keyPath)).text();
    assert.ok(!listing.includes(hosted.key));
    assert.equal((await managed(keyPath + '/' + normal.id, 'PUT', { scope: 'frontagent' })).status, 400);
    assert.equal((await call(access.apiPath + '/models')).status, 401);
    assert.equal((await call(access.apiPath + '/models', normal.key)).status, 401);
    assert.equal((await call(access.apiPath + '/models', undefined, { headers: { Cookie: cookie } })).status, 401);
    assert.equal((await call(access.mcpPath)).status, 401);
    assert.equal((await call(access.mcpPath, hosted.key, { method: 'POST', headers: { Origin: 'https://other.example' } })).status, 403);
    const models = await call(access.apiPath + '/models', hosted.key);
    assert.equal(models.status, 200);
    assert.equal((await models.json()).data[0].id, access.model);
    console.log('PASS scoped keys, no secret in key list, cookie and legacy key denial, MCP origin validation');

    const tool = { type: 'function', function: {
        name: 'get_test_word', description: 'Return the secret code word for this test.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
    } };
    const messages = [{ role: 'user', content: 'Use get_test_word to retrieve the code word, then repeat that exact word.' }];
    const toolStream = await chat(hosted.key, {
        messages, stream: true, tools: [tool],
        tool_choice: { type: 'function', function: { name: 'get_test_word' } },
    });
    const events = toolStream.flatMap(part => part.choices.flatMap(choice => choice.delta?.tool_calls ?? []));
    const id = events.map(event => event.id ?? '').join('');
    const name = events.map(event => event.function?.name ?? '').join('');
    const args = events.map(event => event.function?.arguments ?? '').join('');
    assert.ok(id);
    assert.equal(name, 'get_test_word');
    assert.deepEqual(JSON.parse(args), {});
    assert.ok(toolStream.some(part => part.choices.some(choice => choice.finish_reason === 'tool_calls')));
    const answer = await chat(hosted.key, { stream: true, messages: [
        ...messages, { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: args } }] },
        { role: 'tool', tool_call_id: id, content: 'ORBIT' },
    ], tools: [tool], tool_choice: 'none' });
    const text = answer.flatMap(part => part.choices.map(choice => choice.delta?.content ?? '')).join('');
    assert.match(text, /ORBIT/i);
    const full = await chat(hosted.key, { stream: false, messages: [{ role: 'user', content: 'Say hello briefly.' }] });
    assert.ok(full.choices[0].message.content);
    console.log('PASS streamed function call, client-supplied tool result, streamed follow-up, and JSON chat');

    mcp = new Client({ name: 'external-frontagent-smoke', version: '1.0.0' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(origin + access.mcpPath), {
        requestInit: { headers: { Authorization: 'Bearer ' + hosted.key } },
    }));
    const listed = (await mcp.listTools()).tools.map(tool => tool.name).sort();
    assert.deepEqual(listed, ['frontagent_chat', 'list_engines', 'local_date']);
    const engines = await mcp.callTool({ name: 'list_engines', arguments: {} });
    assert.deepEqual(JSON.parse(engines.content[0].text)[0], { name: 'Self-host Edge', provider: 'node', active: true });
    const clock = await mcp.callTool({ name: 'local_date', arguments: {} });
    assert.ok(JSON.parse(clock.content[0].text).timezone);
    const deltas = [];
    const generated = await mcp.callTool({ name: 'frontagent_chat', arguments: { prompt: 'Say hello in a short sentence.' } }, undefined,
        { onprogress: (event) => deltas.push(event.message) });
    assert.equal(generated.isError, undefined);
    assert.ok(deltas.length > 1);
    assert.equal(generated.content[0].text, deltas.join(''));
    console.log('PASS independent MCP SDK client initialization, tool discovery, workspace and clock calls, and live generation progress');

    assert.equal((await managed(keyPath + '/' + hosted.id, 'PUT', { expires_at: '2000-01-01T00:00:00Z' })).status, 200);
    assert.equal((await call(access.apiPath + '/models', hosted.key)).status, 401);
    assert.equal((await managed(keyPath + '/' + hosted.id, 'PUT', { expires_at: null, is_active: false })).status, 200);
    assert.equal((await call(access.apiPath + '/models', hosted.key)).status, 401);
    await assert.rejects(mcp.listTools(), /401|invalid_api_key|bearer/i);
    assert.equal((await managed(keyPath + '/' + hosted.id, 'PUT', { is_active: true })).status, 200);
    assert.equal((await call(access.apiPath + '/models', hosted.key)).status, 200);
    assert.equal((await managed(keyPath + '/' + hosted.id, 'DELETE')).status, 204);
    assert.equal((await call(access.apiPath + '/models', hosted.key)).status, 401);
    console.log('PASS expiry, disable/enable, and revocation on external requests');
} finally {
    await mcp?.close();
    for (const id of disposeKeys) await managed(keyPath + '/' + id, 'DELETE');
}
