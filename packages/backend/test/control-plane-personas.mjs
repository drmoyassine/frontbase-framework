import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { sqliteRunner } from '@frontbase/edge-infra';
import { emptyDefinition } from '@frontbase/agent/control-plane';
import { createMemoryStore, handleControlPlaneRequest } from '@frontbase/agent/control-plane-api';
import { createCompatApp } from '../dist/compat/app.js';
import { migrateUp } from '../dist/db/migrations.js';

const db = sqliteRunner(':memory:');
await migrateUp(db);
const home = 'https://frontbase.example';
const upstream = 'https://studygram.example/functions/v1/control-plane/control/v1/agents/staging-persona';
const readKey = 'isolated-fixture-read-access';
const anonToken = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url') + '.fixture';
const writerToken = 'isolated-fixture-writer';
const owner = 'fixture-admin';
const browserPath = '/api/edge-workspace-models/profile';
const serverPath = '/api/edge-workspace-models/chat';
const profiles = '/api/edge-engines/local-edge/agent-profiles';
const localProfile = { name: 'Frontbase staging', systemPrompt: 'Frontbase private local prompt', tools: ['engine_status'], skills: [] };
const localVisitor = { name: 'Local visitor', slug: 'local-visitor', visitor_instructions: 'Local public prompt' };
const writer = createMemoryStore({ kind: 'user', userId: owner });
const reader = createMemoryStore({ kind: 'consumer', consumer: 'frontbase', tenant: 'integration-stage', scopes: ['read'] });
reader.agents = writer.agents;
const remoteHandlerPath = process.env.FRONTBASE_STUDYGRAM_TEST_HANDLER;
const studygram = remoteHandlerPath ? (await import(pathToFileURL(remoteHandlerPath).href)).handle : undefined;
let available = true;
let revoked = false;
let override;
let remoteReads = 0;
const requests = [];

const edge = req => studygram
    ? studygram(req, {
        controlPlane: {
            handleControlPlaneRequest,
            toTurnStore: client => client,
            supabaseControlPlaneStore: ({ caller }) => caller.kind === 'user' ? writer.store : reader.store,
        },
        verifiedLogin: async request => request.headers.get('authorization') === 'Bearer ' + writerToken
            ? { userId: owner, token: writerToken }
            : null,
        clientForLogin: () => ({}),
        serviceClient: () => ({
            async rpc(method, args) {
                assert.equal(method, 'control_plane_authenticate');
                assert.equal(args.p_key, readKey);
                return { data: revoked ? [] : [{ consumer: 'frontbase', tenant: 'integration-stage', scopes: ['read'] }], error: null };
            },
        }),
        corsHeaders: {},
    })
    : (
        req.headers.get('x-api-key') === readKey && !revoked
            ? handleControlPlaneRequest(req, { store: reader.store })
            : req.headers.get('authorization') === 'Bearer ' + writerToken
                ? handleControlPlaneRequest(req, { store: writer.store })
                : Promise.resolve(new Response(null, { status: 401 }))
    );

const deps = {
    makeRunner: async () => db,
    sessionSecret: 'cross-app-fixture-session-secret-at-least-32-bytes',
    resolvePrincipal: async req => {
        const user = req.headers.get('user');
        return { user: user && { id: user, role: user === 'viewer' ? 'viewer' : 'owner' }, tenant: req.headers.get('tenant') ?? '_root' };
    },
    workspaceAI: {
        model: 'fixture-qwen', hosted: true,
        async run(_, input) {
            requests.push(input);
            const chunks = [
                { delta: { role: 'assistant', content: 'Fixture reply.' }, finish_reason: null },
                { delta: {}, finish_reason: 'stop' },
            ].map(choice => ({ id: 'fixture', object: 'chat.completion.chunk', model: 'fixture-qwen', created: 1, choices: [{ index: 0, ...choice }] }));
            return new Response(chunks.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') + 'data: [DONE]\n\n').body;
        },
    },
    async externalFetch(input, init) {
        const req = new Request(input, init);
        assert.equal(req.url, upstream);
        assert.equal(req.headers.get('x-api-key'), readKey);
        assert.equal(req.headers.get('authorization'), 'Bearer ' + anonToken);
        assert.equal(req.redirect, 'manual');
        remoteReads++;
        if (!available) return new Response(null, { status: 503 });
        return override ? override() : edge(req);
    },
};

let app = await createCompatApp(deps);
function call(path, { method = 'GET', user = owner, tenant = '_root', body } = {}) {
    return app.fetch(new Request(home + path, {
        method,
        headers: { ...(user && { user }), tenant, origin: home, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    }));
}
const workspaceSeed = await call(browserPath, { method: 'PUT', body: localProfile });
assert.equal(workspaceSeed.status, 204);
for (const [user, tenant] of [['another-admin', '_root'], [owner, 'other-site']]) {
    const seed = await call(browserPath, { method: 'PUT', user, tenant, body: localProfile });
    assert.equal(seed.status, 204);
}
const visitorResponse = await call(profiles, { method: 'POST', body: localVisitor });
assert.equal(visitorResponse.status, 201, await visitorResponse.clone().text());
const { profile: { id } } = await visitorResponse.json();
const visitorUrl = '/api/frontagent/visitor/' + id;
const config = { url: upstream, supabaseAnonKey: anonToken, localTenant: '_root', consumer: 'frontbase', remoteTenant: 'integration-stage', slug: 'staging-persona',
    workspaceSubject: owner, visitor: { profileId: id, bindingKey: 'staging-widget' } };
const connection = { source: JSON.stringify(config), key: readKey };
const elevatedToken = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.fixture';
await assert.rejects(createCompatApp({ ...deps, agentControlPlane: {
    ...connection, source: JSON.stringify({ ...config, supabaseAnonKey: elevatedToken }),
} }), /agent_control_plane_configuration_invalid/);
app = await createCompatApp({ ...deps, agentControlPlane: connection });

let revision = null;
async function publish(privateText, instructions, enabled = true) {
    const def = emptyDefinition({ slug: config.slug, name: 'Private remote name', consumer: config.consumer, tenant: config.remoteTenant });
    def.metadata.revision = revision;
    def.spec.identity.persona = privateText;
    def.spec.bindings = [{ kind: 'frontbase.visitor', key: 'staging-widget', enabled, config: { instructions, name: 'Remote public name', runtime: 'browser' } }];
    const saved = await edge(new Request(upstream, {
        method: 'PUT', headers: { authorization: 'Bearer ' + writerToken, 'content-type': 'application/json' }, body: JSON.stringify(def),
    }));
    assert.ok(saved.ok, await saved.clone().text());
    revision = (await saved.json()).revision;
}

async function profile(options) {
    const response = await call(browserPath, options);
    assert.equal(response.status, 200);
    return (await response.json()).profile;
}
async function visitor() {
    const response = await call(visitorUrl, { user: null });
    assert.equal(response.status, 200);
    return response.json();
}
async function turn(expected) {
    const response = await call(serverPath, {
        method: 'POST', body: { source: 'binding:local-edge', model: 'fixture-qwen', harness: true, messages: [{ role: 'user', content: 'Hello' }] },
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.match(await response.text(), /Fixture reply/);
    const sent = requests.at(-1);
    assert.equal(sent.messages.find(message => message.role === 'system').content, expected);
    assert.equal(sent.tools.length, 1);
    assert.equal(sent.tools[0].function.name, 'engine_status');
}

assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);
await publish('Private persona first', 'Public instructions first');
assert.deepEqual(await profile(), { ...localProfile, systemPrompt: 'Private persona first' });
assert.deepEqual(await visitor(), { name: 'Local visitor', instructions: 'Public instructions first', runtime: 'browser', clock: false });
const docker = await call(profiles + '/' + id, { method: 'PUT', body: { visitor_runtime: 'docker' } });
assert.equal(docker.status, 200);
const dockerReply = await call(visitorUrl, { method: 'POST', user: null, body: { messages: [{ role: 'user', content: 'Hello visitor' }] } });
assert.equal(dockerReply.status, 200);
assert.match(await dockerReply.text(), /Fixture reply/);
assert.equal(requests.at(-1).messages[0].content, 'Public instructions first');
assert.equal(requests.at(-1).tools, undefined);
const browser = await call(profiles + '/' + id, { method: 'PUT', body: { visitor_runtime: 'browser' } });
assert.equal(browser.status, 200);
await turn('Private persona first');
await publish('Private persona second', 'Public instructions second');
await turn('Private persona second');
assert.equal((await profile()).systemPrompt, 'Private persona second');
assert.equal((await visitor()).instructions, 'Public instructions second');
const editor = await call(browserPath + '?catalogue=1');
assert.equal((await editor.json()).profile.systemPrompt, localProfile.systemPrompt);

const reads = remoteReads;
assert.equal((await profile({ user: 'another-admin' })).systemPrompt, localProfile.systemPrompt);
assert.equal((await profile({ tenant: 'other-site' })).systemPrompt, localProfile.systemPrompt);
const denied = await call(visitorUrl + '?tenant=other-site', { user: null });
assert.equal(denied.status, 404);
assert.equal(remoteReads, reads, 'Other accounts and tenants do not contact the remote reader');

const cached = await db.query("SELECT value FROM settings WHERE key LIKE 'agent-control-plane:last-good:v1:%' AND tenant_slug = ?", ['_root']);
assert.equal(cached.length, 1);
assert.doesNotMatch(String(cached[0].value), /Private persona second|Public instructions second|isolated-fixture-read-access/);

available = false;
app = await createCompatApp({ ...deps, agentControlPlane: connection });
await turn('Private persona second');
assert.equal((await visitor()).instructions, 'Public instructions second');

available = true;
await publish('Private persona third', 'Removed visitor instructions', false);
assert.equal((await profile()).systemPrompt, 'Private persona third');
assert.equal((await visitor()).instructions, localVisitor.visitor_instructions);
writer.agents.delete(config.slug);
assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);
available = false;
assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);
assert.equal((await visitor()).instructions, localVisitor.visitor_instructions);

available = true;
revision = null;
await publish('Before revoke', 'Public before revoke');
assert.equal((await profile()).systemPrompt, 'Before revoke');
revoked = true;
assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);
available = false;
assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);

revoked = false;
available = true;
assert.equal((await profile()).systemPrompt, 'Before revoke');
override = () => {
    const wrongScope = emptyDefinition({ slug: config.slug, name: 'Wrong scope', consumer: 'frontbase', tenant: 'other-site' });
    wrongScope.metadata.revision = revision;
    return Response.json({ definition: wrongScope });
};
assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);
available = false;
assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);
app = await createCompatApp(deps);
assert.equal((await profile()).systemPrompt, localProfile.systemPrompt);

console.log('Cross-app persona acceptance passed for workspace turns, visitor reload, cache isolation, outage, removal and revocation.'
    + (studygram ? ' Used the Studygram Edge Function handler.' : ' Used the shared control-plane router.'));
