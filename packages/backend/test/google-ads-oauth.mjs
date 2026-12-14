import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp } from '../dist/api/app.js';
import { migrateUp } from '../dist/db/migrations.js';
import { createSecretCipher } from '../dist/db/secret-cipher.js';

const origin = 'https://workspace.example';
const base = '/api/provider-oauth/google-ads';
const registry = '/api/mcp-servers';
const profile = '/api/edge-workspace-models/profile';
const secret = 'fixture-session-secret-ads-0123456789';
const scope = 'https://www.googleapis.com/auth/adwords';
const url = 'frontbase://google-ads/0.1.0/1234567890';

async function fixture(manager, target = url) {
    const db = sqliteRunner(':memory:');
    await migrateUp(db);
    const state = { exchanges: [], calls: [], account: '1234567890', expires: 3600 };
    const deps = {
        sessionSecret: secret, makeRunner: () => db,
        providerOAuth: { origin, clients: {}, googleAds: { clientId: 'fixture-id', clientSecret: 'fixture-secret' } },
        resolvePrincipal: async req => ({
            tenant: req.headers.get('tenant') ?? '_root',
            user: { id: req.headers.get('user') ?? 'owner', role: req.headers.get('role') ?? 'owner' },
        }),
        externalFetch: async (input, init) => {
            const request = new Request(input, init);
            if (request.url === 'https://oauth2.googleapis.com/token') {
                const params = new URLSearchParams(await request.text());
                state.exchanges.push(params);
                if (state.refuse) return Response.json({ error: 'private-provider-error' }, { status: 400 });
                if (state.pause) await state.pause();
                const first = params.get('grant_type') === 'authorization_code';
                return Response.json({ token_type: 'Bearer', expires_in: state.expires, scope,
                    access_token: first ? 'private-access' : 'private-renewed',
                    ...(first ? { refresh_token: 'private-refresh' } : {}) });
            }
            if (request.url === 'https://googleads.googleapis.com/v26/customers:listAccessibleCustomers') {
                if (request.headers.get('authorization') !== 'Bearer private-access') throw Error('unexpected token');
                return Response.json({ resourceNames: ['customers/' + state.account] });
            }
            if (request.url === 'https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search') {
                state.login=request.headers.get('login-customer-id');
                return Response.json({results:[{customer:{id:state.client??'1234567890'}}]});
            }
            if (request.url === 'https://googleads.googleapis.com/v26/customers/1234567890:generateKeywordIdeas') {
                state.plannerLogin=request.headers.get('login-customer-id');
                state.calls.push(request.headers.get('authorization'));
                return Response.json({ results: [{ text: 'example' }] });
            }
            throw Error('unexpected endpoint');
        },
    };
    let app = await createApiApp(deps);
    const call = (path, data, headers = {}, method = data ? 'POST' : 'GET') => app.fetch(new Request(origin + path, {
        method, headers: { origin, 'content-type': 'application/json', ...headers },
        body: data ? JSON.stringify(data) : undefined,
    }));
    const install = await call(registry, { name: 'Planner', slug: 'ads', auth_type: 'google_oauth', url:manager?target.replace('/1234567890','/mcc/'+manager+'/1234567890'):target });
    assert.equal(install.status, 201, await install.clone().text());
    const { id } = await install.json();
    const name = 'mcp:' + id + ':generate_keyword_ideas';
    const start = async () => {
        const r = await call(base + '/start', { id });
        assert.equal(r.status, 200, await r.clone().text());
        const cookie = r.headers.get('set-cookie');
        assert.match(cookie, /HttpOnly.*Secure/);
        const auth = new URL((await r.json()).url);
        const body = { state: auth.searchParams.get('state'), code: 'private-code' };
        return { auth, cookie: cookie.split(';')[0], body, finish: (headers = {}) =>
            call(base + '/finish', body, { cookie: cookie.split(';')[0], ...headers }) };
    };
    const cipher = await createSecretCipher(secret);
    const config = async () => (await db.query('SELECT config FROM mcp_servers WHERE id = ?', [id]))[0].config;
    const expire = async field => {
        const parsed = JSON.parse(await cipher.decrypt(await config()));
        parsed[field].expires = 1;
        await db.exec('UPDATE mcp_servers SET config = ? WHERE id = ?', [await cipher.encrypt(JSON.stringify(parsed)), id]);
    };
    const grant = async (tools = [name]) => assert.equal((await call(profile, {
        name: 'Demo', systemPrompt: 'Research', tools, skills: [],
    }, {}, 'PUT')).status, 204);
    const run = () => call(profile + '/tool', { name, args: {
        keywords: ['test'], languageId: '1000', locationIds: ['2414'],
    } });
    return { call, id, state, start, grant, run, expire, config, restart: async () => { app = await createApiApp(deps); } };
}

test('consent binds state, actor, tenant, cookie, origin and PKCE, then refreshes server-side', async () => {
    const { call, id, state, start, grant, run, expire, config, restart } = await fixture();
    assert.equal((await call(base + '/available')).status, 200);
    assert.match(await (await call(base + '/callback')).text(), /callback.js/);
    assert.match(await (await call('/api/provider-oauth/callback.js')).text(), /finish/);
    assert.equal((await call(base + '/start', { id }, { role: 'viewer' })).status, 403);
    const flow = await start();
    assert.equal(flow.auth.origin, 'https://accounts.google.com');
    for (const [key, value] of Object.entries({ client_id: 'fixture-id', scope, access_type: 'offline',
        redirect_uri: origin + base + '/callback', code_challenge_method: 'S256' }))
        assert.equal(flow.auth.searchParams.get(key), value);
    assert.ok(!flow.auth.href.includes('fixture-secret'));
    for (const headers of [{ user: 'other' }, { tenant: 'other' }, { origin: 'https://other.example' },
        { cookie: '' }, { cookie: flow.cookie + '; ' + flow.cookie }]) assert.equal((await flow.finish(headers)).status, 403);
    assert.equal(state.exchanges.length, 0);
    const results = await Promise.all([flow.finish(), flow.finish()]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 403]);
    assert.equal(state.exchanges.length, 1);
    const verifier = state.exchanges[0].get('code_verifier');
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    assert.equal(Buffer.from(hash).toString('base64url'), flow.auth.searchParams.get('code_challenge'));
    assert.equal(state.exchanges[0].get('client_secret'), 'fixture-secret');
    await restart();
    await grant();
    assert.equal((await run()).status, 200);
    assert.deepEqual(state.calls, ['Bearer private-access']);
    await expire('googleGrant');
    assert.equal((await run()).status, 200);
    assert.equal(state.exchanges[1].get('refresh_token'), 'private-refresh');
    assert.equal(state.calls.at(-1), 'Bearer private-renewed');
    assert.match(await config(), /^enc:/);
    for (const result of [await config(), await (await call(registry)).text(), await (await call(profile + '?catalogue=1')).text(),
        ...await Promise.all(results.map(r => r.text()))]) assert.doesNotMatch(result, /private-|fixture-secret/);
    assert.equal((await call(registry + '/' + id, { token: 'other' }, {}, 'PUT')).status, 400);
    const pending = await start();
    assert.ok((await call(base + '/disconnect', { id })).ok);
    assert.equal((await pending.finish()).status, 403);
    assert.equal((await (await call(registry + '/' + id)).json()).hasAuth, false);
    assert.ok(!(await run()).ok);
    assert.equal(state.calls.length, 2);
});

test('local cleanup on a unified account skips renewal even with expired Google authorization', async () => {
    const { start, id, grant, expire, state, call, run } = await fixture(undefined, url.replace('0.1.0', '1.0.0'));
    await (await start()).finish();
    const name = 'mcp:' + id + ':prepare_keywords';
    await grant([name, 'mcp:' + id + ':generate_keyword_ideas']);
    await expire('googleGrant');
    const before = state.calls.length;
    const result = await call(profile + '/tool', {name, args: {keywords:[' Red   Shoes ', 'red shoes']}});
    assert.match(await result.text(), /duplicatesRemoved/);
    assert.equal(state.exchanges.length, 1);
    assert.equal(state.calls.length, before);
    assert.equal((await run()).status, 200);
    assert.equal(state.exchanges.length, 2);
});

test('expired and wrong-account attempts cannot activate an installation', async () => {
    const { start, expire, state, call, id } = await fixture();
    const flow = await start();
    await expire('googlePending');
    assert.equal((await flow.finish()).status, 403);
    assert.equal(state.exchanges.length, 0);
    state.account = '9999999999';
    assert.equal((await (await start()).finish()).status, 403);
    assert.ok(!(await call(registry + '/' + id + '/tools')).ok);
});

test('disconnect wins against a pending refresh and provider failures stay private', async () => {
    const { start, expire, state, call, id, grant, run } = await fixture();
    assert.ok((await (await start()).finish()).ok);
    await grant();
    await expire('googleGrant');
    state.refuse = true;
    const failure = await run();
    assert.ok(!failure.ok);
    assert.doesNotMatch(await failure.text(), /private-/);
    state.refuse = false;
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    state.pause = () => { started.resolve(); return resume.promise; };
    const task = run();
    await started.promise;
    const res = await call(base + '/disconnect', { id });
    resume.resolve();
    assert.ok(res.ok);
    assert.ok(!(await task).ok);
    assert.deepEqual(state.calls, []);
    assert.equal((await (await call(registry + '/' + id)).json()).hasAuth, false);
});

test('manager OAuth requires a visible manager and access to the installed client, including after token renewal',async()=>{
    const manager='9876543210';
    const {state,start,grant,run,expire}=await fixture(manager);
    assert.equal((await (await start()).finish()).status,403);
    state.account=manager;
    state.client='7777777777';
    assert.equal((await (await start()).finish()).status,403);
    state.client='1234567890';
    assert.equal((await (await start()).finish()).status,200);
    assert.equal(state.login,manager);
    await grant();
    await expire('googleGrant');
    assert.equal((await run()).status,200);
    assert.equal(state.plannerLogin,manager);
    assert.equal(state.calls.at(-1),'Bearer private-renewed');
});
