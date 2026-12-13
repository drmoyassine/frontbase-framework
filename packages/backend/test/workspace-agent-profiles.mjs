import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp } from '../dist/api/app.js';
import { migrateUp } from '../dist/db/migrations.js';

const db = sqliteRunner(':memory:');
await migrateUp(db);
const calls = [];
const stream = 'data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: [DONE]\n\n';
const app = await createApiApp({
    makeRunner: async () => db,
    sessionSecret: 'workspace-profile-fixture-01234567890123456789',
    resolvePrincipal: async req => {
        const user = req.headers.get('user');
        return { user: user && { id: user, role: user === 'member' ? 'viewer' : 'owner' }, tenant: req.headers.get('tenant') ?? '_root' };
    },
    workspaceAI: { model: 'qwen3.5-0.8b', hosted: true, async run(_, input) {
        calls.push(input);
        return new Response(stream).body;
    } },
    externalFetch: async (url, init) => {
        const request = new Request(url, init);
        assert.equal(request.url, 'https://tools.example.com/mcp');
        const body = await request.json();
        const result = body.method === 'tools/list' ? { tools: [{ name: 'write_fixture', description: 'Write fixture' }] } :
            { content: [{ type: 'text', text: body.params.arguments.value }] };
        return Response.json({ jsonrpc: '2.0', id: body.id, result });
    },
});
const api = '/api/edge-workspace-models';
const profiles = '/api/edge-engines/local-edge/agent-profiles';
const host = 'https://frontbase.example';
function call(path, method = 'GET', body, user = 'owner', tenant = '_root', origin = host) {
    return app.fetch(new Request(host + path, { method, headers: {
        ...user && { user }, tenant, origin, 'Content-Type': 'application/json',
    }, body: body === undefined ? undefined : JSON.stringify(body) }));
}
const draft = { name: 'Test profile', systemPrompt: 'Begin every reply with TURN.', tools: ['pages_list', 'pages_update'], skills: [] };
assert.equal((await call(api + '/profile', 'PUT', draft, 'member')).status, 403);
assert.equal((await call(api + '/profile', 'PUT', draft)).status, 204);
assert.deepEqual((await (await call(api + '/profile')).json()).profile, draft);
assert.equal((await (await call(api + '/profile', 'GET', undefined, 'another-owner')).json()).profile, null);
assert.equal((await (await call(api + '/profile', 'GET', undefined, 'owner', 'another-workspace')).json()).profile, null);
const pageResponse = await call('/api/pages/', 'POST', { name: 'Temporary', slug: 'temporary', title: 'Temporary' });
assert.equal(pageResponse.status, 201);
const page = (await pageResponse.json()).data;
const update = { name: 'pages_update', args: { id: page.id, title: 'Updated' } };
assert.equal((await call(api + '/profile/tool', 'POST', update, 'another-owner')).status, 403);
assert.equal((await call(api + '/profile/tool', 'POST', update, 'owner', 'another-workspace')).status, 403);
assert.equal((await call(api + '/profile/tool', 'POST', { ...update, args: { ...update.args, isPublic: false } })).status, 400);
const write = await call(api + '/profile/tool', 'POST', update);
assert.equal(write.status, 200, await write.clone().text());
assert.match((await write.json()).result, /Updated/);
assert.equal((await call(api + '/profile', 'PUT', { ...draft, tools: ['pages_list'] })).status, 204);
assert.equal((await call(api + '/profile/tool', 'POST', update)).status, 403);
const mcp = await call('/api/mcp-servers', 'POST', { name: 'Fixture tools', slug: 'fixture-tools', url: 'https://tools.example.com/mcp', transport: 'streamable-http' });
assert.equal(mcp.status, 201, await mcp.clone().text());
const connectedName = 'mcp:' + (await mcp.json()).id + ':write_fixture';
const { tools, skills } = await (await call(api + '/profile?catalogue=1')).json();
assert.ok(tools.some(tool => tool.name === connectedName && tool.write));
assert.equal((await call(api + '/profile/tool', 'POST', { name: connectedName, args: { value: 'expected result' } })).status, 403);
assert.equal((await call(api + '/profile', 'PUT', { ...draft, tools: [connectedName], skills: [skills[0].id] })).status, 204);
const result = await call(api + '/profile/tool', 'POST', { name: connectedName, args: { value: 'expected result' } });
assert.equal(result.status, 200);
assert.match((await result.json()).result, /expected result/);

const messages = [{ role: 'user', content: 'Hello' }];
const chat = await call(api + '/chat', 'POST', { source: 'binding:local-edge', model: 'qwen3.5-0.8b', messages });
assert.equal(await chat.text(), stream);
assert.deepEqual(calls[0].messages, [{ role: 'system', content: draft.systemPrompt }, ...messages]);

const legacyVisitorId = crypto.randomUUID();
await db.exec('INSERT INTO settings (tenant_slug, key, value, updated_at) VALUES (?, ?, ?, ?)',
    ['_root', 'agent_profiles', JSON.stringify([{ id: legacyVisitorId, name: '', visitor_instructions: 'Legacy visitor instructions' }]), new Date().toISOString()]);
assert.deepEqual(await (await call('/api/frontagent/visitor/' + legacyVisitorId, 'GET', undefined, null)).json(), {
    name: 'Visitor Agent', instructions: 'Legacy visitor instructions', runtime: 'browser', clock: false,
});
const publicDraft = { name: 'Visitor', slug: 'visitor', system_prompt: 'PRIVATE', visitor_instructions: 'PUBLIC', visitor_runtime: 'browser' };
const created = await call(profiles, 'POST', publicDraft);
assert.equal(created.status, 201, await created.clone().text());
const { profile } = await created.json();
assert.equal(profile.system_prompt, 'PRIVATE');
assert.equal((await call(profiles + '/' + profile.id, 'PUT', { visitor_runtime: 'docker' })).status, 200);
const visitor = '/api/frontagent/visitor/' + profile.id;
assert.equal((await call(visitor, 'POST', { messages, system: 'forged' }, null)).status, 400);
assert.equal((await call(visitor, 'POST', { messages }, null, '_root', 'https://other.example')).status, 403);
const guest = await call(visitor, 'POST', { messages }, null);
assert.equal(await guest.text(), stream);
assert.deepEqual(calls[1].messages, [{ role: 'system', content: 'PUBLIC' }, ...messages]);
const behindTls = await app.fetch(new Request('http://frontbase.example' + visitor, {
    method: 'POST', headers: { origin: host, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify({ messages }),
}));
assert.equal(await behindTls.text(), stream);
assert.equal((await call(profiles + '/' + profile.id, 'DELETE')).status, 204);
assert.equal((await call(visitor, 'POST', { messages }, null)).status, 404);
assert.equal((await call(api + '/profile/tool', 'POST', update, null)).status, 401);
console.log('Workspace prompt isolation, grant enforcement, hosted streaming, Local Edge profile CRUD, and guest inference passed.');

const legacyProfile = { name: 'Legacy profile', systemPrompt: 'Legacy published system prompt.', tools: ['pages_list'], skills: [] };
await db.exec('INSERT INTO settings (tenant_slug, key, value, updated_at) VALUES (?, ?, ?, ?)',
    ['_root', 'workspace-frontagent-profile-v1:legacy-owner', JSON.stringify(legacyProfile), new Date().toISOString()]);
const legacy = await (await call(api + '/profile?catalogue=1', 'GET', undefined, 'legacy-owner')).json();
assert.deepEqual(legacy.profile, legacyProfile);
assert.equal(legacy.revisions.activeRevision, 1);
const revisedProfile = { ...legacyProfile, systemPrompt: 'Draft-only system prompt.', tools: ['pages_update'], loop: { toolCalling: 'native', maxToolSteps: 1, turnBudgetMs: 30000 } };
const draftPath = api + '/profile/revisions';
const revised = await call(draftPath, 'PUT', { version: 0, profile: revisedProfile }, 'legacy-owner');
assert.equal(revised.status, 200, await revised.clone().text());
const savedDraft = await revised.json();
assert.equal(savedDraft.draft.systemPrompt, revisedProfile.systemPrompt);
assert.equal(savedDraft.active.systemPrompt, legacyProfile.systemPrompt);
assert.deepEqual(savedDraft.draft.loop, revisedProfile.loop);
assert.equal(savedDraft.active.loop, undefined);
assert.equal((await call(draftPath, 'PUT', { version: 0, profile: draft }, 'legacy-owner')).status, 409);
assert.equal((await call(api + '/profile/tool', 'POST', update, 'legacy-owner')).status, 403);
assert.equal((await (await call(api + '/profile', 'GET', undefined, 'legacy-owner')).json()).revisions, undefined);
const published = await call(draftPath, 'POST', { version: savedDraft.version, action: 'publish' }, 'legacy-owner');
assert.equal(published.status, 200, await published.clone().text());
const active = await published.json();
assert.equal(active.activeRevision, 2);
assert.equal(active.hasDraft, false);
assert.deepEqual(active.active.loop, revisedProfile.loop);
const otherLoop = { toolCalling: "text", maxToolSteps: 4 };
assert.equal((await call(api + "/profile", "PUT", { ...draft, loop: otherLoop }, "other-owner")).status, 204);
assert.deepEqual((await (await call(api + "/profile", "GET", undefined, "other-owner")).json()).profile.loop, otherLoop);
assert.equal((await call(draftPath, "PUT", { version: active.version, profile: { ...draft, loop: { maxToolSteps: -1 } } }, "legacy-owner")).status, 400);
const rolledBack = await call(draftPath, 'POST', { version: active.version, action: 'rollback', revision: 1 }, 'legacy-owner');
assert.equal(rolledBack.status, 200, await rolledBack.clone().text());
const rollback = await rolledBack.json();
assert.equal(rollback.activeRevision, 3);
assert.equal(rollback.revisions[0].restoredFrom, 1);
assert.deepEqual(rollback.active, legacyProfile);
assert.equal((await call(api + '/profile/tool', 'POST', update, 'legacy-owner')).status, 403);
assert.equal((await call(draftPath, 'POST', { version: rollback.version, action: 'rollback', revision: 1 }, null)).status, 401);

assert.equal((await call(profiles + '?draft=1', 'POST', { ...publicDraft, visitor_model: 'https://untrusted.test/x' })).status, 400);
const newVisitor = await call(profiles + '?draft=1', 'POST', { ...publicDraft, visitor_model: 'mini' });
assert.equal(newVisitor.status, 201, await newVisitor.clone().text());
const createdDraft = await newVisitor.json();
const publicPath = '/api/frontagent/visitor/' + createdDraft.id;
const editPath = profiles + '/' + createdDraft.id + '/revisions';
assert.equal((await call(publicPath, 'GET', undefined, null)).status, 404);
assert.equal((await call(editPath, 'POST', { action: 'publish', version: createdDraft.revisionState.version }, 'owner', 'other-tenant')).status, 404);
assert.equal((await call(editPath, 'POST', { action: 'publish', version: createdDraft.revisionState.version }, 'member')).status, 403);
const publishedVisitor = await call(editPath, 'POST', { action: 'publish', version: createdDraft.revisionState.version });
assert.equal(publishedVisitor.status, 200, await publishedVisitor.clone().text());
const visitorState = (await publishedVisitor.json()).revisionState;
const firstPublic = await call(publicPath, 'GET', undefined, null);
assert.equal(firstPublic.headers.get('cache-control'), 'no-store');
assert.deepEqual(await firstPublic.json(), { name: 'Visitor', instructions: 'PUBLIC', runtime: 'browser', clock: false, browserModel: 'mini' });
const visitorDraft = await call(editPath, 'PUT', { version: visitorState.version, profile: {
    visitor_instructions: 'NEW PUBLIC', system_prompt: 'NEW PRIVATE', visitor_runtime: 'docker',
} });
assert.equal(visitorDraft.status, 200, await visitorDraft.clone().text());
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).instructions, 'PUBLIC');
const { revisionState } = await visitorDraft.json();
const advanced = await call(editPath, 'POST', { action: 'publish', version: revisionState.version });
assert.equal(advanced.status, 200, await advanced.clone().text());
const next = (await advanced.json()).revisionState;
assert.deepEqual(await (await call(publicPath, 'GET', undefined, null)).json(), {
    name: 'Visitor', instructions: 'NEW PUBLIC', runtime: 'docker', clock: false,
});
const restored = await call(editPath, 'POST', { action: 'rollback', revision: 1, version: next.version });
assert.equal(restored.status, 200, await restored.clone().text());
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).browserModel, 'mini');
assert.equal((await (await call(publicPath, 'GET', undefined, null)).json()).instructions, 'PUBLIC');
console.log('Legacy profiles, draft isolation, publication, rollback, concurrency, tenant isolation and public projection passed.');
