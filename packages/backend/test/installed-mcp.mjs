import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp } from '../dist/api/app.js';
import { migrateUp } from '../dist/db/migrations.js';

const origin = 'https://workspace.example';
const base = '/api/mcp-servers';
const profile = '/api/edge-workspace-models/profile';
const planner = 'frontbase://google-ads/0.1.0/1234567890';
const seed = 'frontbase://keyword-seeds/0.1.0';
const token = 'fixture-token-credential';
const keywords = ['الكويت', ' Kuwait ', 'kuwait'];
const args = { keywords, locationIds: ['2414'], languageId: '1000' };

async function setup(provider) {
    const db = sqliteRunner(':memory:');
    await migrateUp(db);
    const calls = [];
    let fail = false;
    const create = () => createApiApp({
        makeRunner: async () => db,
        sessionSecret: 'fixture-installed-mcp-abcdefgh-1234567890',
        resolvePrincipal: async request => ({
            user: { id: 'owner', role: request.headers.get('role') },
            tenant: request.headers.get('tenant'),
        }),
        externalFetch: async (url, init) => {
            const req = new Request(url, init);
            const body = await req.json();
            calls.push({ url: req.url, auth: req.headers.get('authorization'), body });
            if (provider) return provider(body, req.url);
            if (fail) return Response.json({ error: token }, { status: 401 });
            if (req.url.startsWith('https://remote.example/')) return Response.json({ result: { tools: [] } });
            return Response.json({ results: [{ text: 'الكويت', internal: token,
                keywordIdeaMetrics: { avgMonthlySearches: '213', competition: 'LOW' } }] });
        },
    });
    let app = await create();
    const request = (path, method = 'GET', data, tenant = '_root', role = 'owner') =>
        app.fetch(new Request(origin + path, { method, headers: {
            origin, tenant, role, 'content-type': 'application/json',
        }, body: data ? JSON.stringify(data) : undefined }));
    const install = async (url, fields = {}) => {
        const res = await request(base, 'POST', { name: 'Demo', slug: 'demo', url, ...fields });
        assert.equal(res.status, 201, await res.clone().text());
        assert.ok(!(await res.clone().text()).includes(token));
        return (await res.json()).id;
    };
    const grant = async name => {
        const res = await request(profile, 'PUT', { name: 'Demo', systemPrompt: 'Research', tools: [name], skills: [] });
        assert.equal(res.status, 204, await res.clone().text());
    };
    return { db, calls, install, grant, request, restart: async () => { app = await create(); },
        fail: () => { fail = true; } };
}

test('offline installation survives app restart, respects grants and revokes access', async () => {
    const { install, request, calls, restart, grant } = await setup();
    const id = await install(seed);
    const url = base + '/' + id;
    const name = 'mcp:' + id + ':prepare_keywords';
    const run = () => request(profile + '/tool', 'POST', { name, args: { keywords } });
    await restart();
    assert.equal((await request(url, 'GET', undefined, 'other')).status, 404);
    assert.equal((await request(url, 'GET', undefined, '_root', 'viewer')).status, 403);
    assert.equal((await (await request(url)).json()).hasAuth, false);
    assert.equal((await run()).status, 403);
    await grant(name);
    assert.match(await (await run()).text(), /duplicatesRemoved/);
    assert.equal((await request(url, 'PUT', { is_active: false })).status, 200);
    assert.equal((await (await request(url)).json()).isActive, false);
    assert.ok(!(await run()).ok);
    assert.ok(!(await request(url + '/tools')).ok);
    assert.equal((await request(url, 'PUT', { is_active: true })).status, 200);
    assert.ok((await run()).ok);
    assert.ok((await request(url, 'DELETE')).ok);
    assert.ok(!(await run()).ok);
    assert.equal(calls.length, 0);
});

test('planner pins tenant and account, protects credentials and limits provider output', async () => {
    const { install, request, db, calls, grant, fail } = await setup();
    for (const url of [planner, seed + '/untrusted', planner + '?override=1']) {
        assert.equal((await request(base, 'POST', { name: 'Test', slug: 'test', url })).status, 400);
    }
    const id = await install(planner, { auth_type: 'bearer', token });
    const url = base + '/' + id;
    const name = 'mcp:' + id + ':generate_keyword_ideas';
    const run = input => request(profile + '/tool', 'POST', { name, args: input });
    const [row] = await db.query('SELECT config FROM mcp_servers WHERE id = ?', [id]);
    assert.match(row.config, /^enc:/);
    assert.ok(!row.config.includes(token));
    for (const path of [base, url, url + '/tools', profile + '?catalogue=1'])
        assert.ok(!(await (await request(path)).text()).includes(token));
    assert.equal((await request(url, 'PUT', { url: 'https://remote.example/mcp' })).status, 400);
    await grant(name);
    assert.ok(!(await run({ ...args, customerId: '0000000000' })).ok);
    assert.equal(calls.length, 0);
    const res = await run(args);
    const text = await res.text();
    assert.equal(res.status, 200, text);
    assert.match(text, /213/);
    assert.ok(!text.includes(token));
    assert.equal(calls[0].url, 'https://googleads.googleapis.com/v26/customers/1234567890:generateKeywordIdeas');
    assert.equal(calls[0].auth, 'Bearer ' + token);
    assert.deepEqual(calls[0].body.geoTargetConstants, ['geoTargetConstants/2414']);
    assert.equal(calls[0].body.language, 'languageConstants/1000');
    assert.equal((await request(url, 'PUT', { token: 'replacement' })).status, 200);
    fail();
    const failed = await run(args);
    assert.equal(calls[1].auth, 'Bearer replacement');
    assert.ok(!(await failed.text()).includes(token));
    const second = await install(planner, { token: 'different' });
    await db.exec('UPDATE mcp_servers SET config = ? WHERE id = ?', [row.config, second]);
    assert.ok(!(await request(base + '/' + second + '/tools')).ok);
    assert.equal(calls.length, 2);
});

test('updating an external destination drops bearer and custom headers', async () => {
    const { install, request, calls } = await setup();
    const id = await install('https://remote.example/a', { token, config: { headers: { authorization: 'private' } } });
    const url = base + '/' + id;
    assert.equal((await request(url, 'PUT', { url: 'https://remote.example/b' })).status, 200);
    assert.ok((await request(url + '/tools')).ok);
    assert.equal(calls[0].auth, null);
});

test('tool filters take effect for an existing grant and remain scoped to the installation', async () => {
    const { install, request, calls, grant } = await setup();
    const first = await install(seed);
    const second = await install(seed);
    const firstTool = 'mcp:' + first + ':prepare_keywords';
    const secondTool = 'mcp:' + second + ':prepare_keywords';
    await grant(firstTool);
    const invoke = name => request(profile + '/tool', 'POST', { name, args: { keywords } });
    assert.equal((await invoke(firstTool)).status, 200);
    assert.equal((await invoke(secondTool)).status, 403);
    assert.equal((await request(base + '/' + first, 'PUT', { tool_filter: [] })).status, 200);
    assert.ok(!(await invoke(firstTool)).ok);
    const { tools } = await (await request(profile + '?catalogue=1')).json();
    assert.ok(!tools.some(t => t.name === firstTool));
    assert.ok(tools.some(t => t.name === secondTool));
    assert.equal(calls.length, 0);
});

test('credentials stay sealed to the installed customer after a storage mismatch', async () => {
    const { install, request, db, calls } = await setup();
    const id = await install(planner, { token });
    const url = base + '/' + id;
    await db.exec('UPDATE mcp_servers SET url = ? WHERE id = ?', [planner.replace('1234567890','9999999999'), id]);
    assert.ok(!(await request(url + '/tools')).ok);
    assert.equal((await (await request(url + '/test', 'POST')).json()).reachable, false);
    assert.equal(calls.length, 0);
});

const campaignUrl = 'frontbase://google-ads-search/0.1.0/1234567890';
const copy = { finalUrl: 'https://example.com/', headlines: ['First', 'Second', 'Third'],
    descriptions: ['First description', 'Second description'] };
const create = { name: 'Example Search', dailyBudgetMicros: '20000000', currency: 'KWD', groupName: 'Group',
    cpcBidMicros: '300000', locationId: '2414', languageId: '1000', keywords: ['test'],
    euPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING', ...copy };

async function campaigns(target = campaignUrl) {
    const status = { active: false };
    const mock = await setup((body, url) => {
        assert.ok(url.startsWith('https://googleads.googleapis.com/v26/customers/1234567890/googleAds:'));
        if (body.query) return Response.json({ results: [{
            campaign: { id: '42', status: status.active ? 'ENABLED' : 'PAUSED', advertisingChannelType: 'SEARCH' },
            customer: { currencyCode: 'KWD' }, adGroupAd: { ad: { id: '81', type: 'RESPONSIVE_SEARCH_AD' } },
        }] });
        return Response.json({ mutateOperationResponses: body.mutateOperations.map(() => ({ result: { resourceName: 'example' } })) });
    });
    const id = await mock.install(target, target.endsWith('/simulation') ? {} : { token });
    const review = (action = 'review', fields = {}, tenant, role) =>
        mock.request(base + '/' + id + '/search-review', 'POST', { action, ...fields }, tenant, role);
    const propose = async (tool, args) => {
        const name = 'mcp:' + id + ':' + tool;
        await mock.grant(name);
        return mock.request(profile + '/tool', 'POST', { name, args });
    };
    return { ...mock, status, review, propose, writes: () => mock.calls.filter(c => c.body.validateOnly === false) };
}

test('catalog exposes credential-free packages and a proposal never executes a Google write', async () => {
    const { propose, calls, writes, review, request, restart } = await campaigns();
    const catalog = await (await request('/api/mcp-marketplace')).json();
    assert.equal(catalog.packages.length, 1);
    assert.equal(catalog.packages[0].title, 'Google Ads');
    assert.equal(new Set(catalog.packages[0].tools.map(t => t.name)).size, 23);
    assert.doesNotMatch(JSON.stringify(catalog), /1234567890|fixture-token-credential/);
    assert.ok(catalog.packages.at(-1).tools.every(t => !t.name.includes('apply')));
    const response = await propose('propose_search_campaign', create);
    assert.match(await response.text(), /Awaiting review/);
    assert.equal(calls.at(-1).body.validateOnly, true);
    assert.equal(writes().length, 0);
    await restart();
    assert.equal((await review('review', {}, 'other')).status, 404);
    assert.equal((await review('review', {}, '_root', 'viewer')).status, 403);
    const { plan } = await (await review()).json();
    assert.deepEqual(plan.operations, calls.at(-1).body.mutateOperations);
    assert.equal(plan.operations[1].campaignOperation.create.status, 'PAUSED');
    assert.equal(plan.operations[4].adGroupOperation.create.status, 'PAUSED');
    assert.equal(plan.operations.at(-1).adGroupAdOperation.create.status, 'PAUSED');
    const approval = { id: plan.id, customer: plan.customer };
    assert.equal((await review('apply', { ...approval, operations: [] })).status, 409);
    assert.equal((await review('apply', { ...approval, customer: '9999999999' })).status, 409);
    const results = await Promise.all([review('apply', approval), review('apply', approval)]);
    assert.equal(results.filter(r => r.ok).length, 1);
    assert.equal(writes().length, 1);
    assert.deepEqual(writes()[0].body.mutateOperations, plan.operations);
    assert.equal(writes()[0].body.partialFailure, false);
});

test('paused Search edits use exact masks and active campaigns cannot be changed', async () => {
    const { propose, review, writes, status } = await campaigns();
    const edit = { campaignId: '42', currency: 'KWD', name: 'Updated', dailyBudgetMicros: '7000000' };
    await propose('propose_campaign_edit', edit);
    const { plan } = await (await review()).json();
    assert.equal(plan.operations[1].campaignOperation.updateMask, 'name,campaignBudget');
    assert.equal(plan.operations[0].campaignBudgetOperation.create.explicitlyShared, false);
    status.active = true;
    assert.ok(!(await review('apply', { id: plan.id, customer: plan.customer })).ok);
    assert.equal(writes().length, 0);
    status.active = false;
    await propose('propose_search_ad_edit', { campaignId: '42', currency: 'KWD', adId: '81', ...copy });
    const ad = (await (await review()).json()).plan;
    assert.equal(ad.operations[0].adOperation.updateMask, 'responsiveSearchAd.headlines,responsiveSearchAd.descriptions,finalUrls');
    assert.ok((await review('apply', { id: ad.id, customer: ad.customer })).ok);
    assert.equal(writes().length, 1);
    await propose('propose_campaign_edit', edit);
    const updated = (await (await review()).json()).plan;
    assert.ok((await review('apply', { id: updated.id, customer: updated.customer })).ok);
    assert.equal(writes().length, 2);
});

test('invalid creative, currency mismatch and agent-supplied flags cannot produce a pending change', async () => {
    const { propose, review, writes } = await campaigns();
    for (const patch of [{ currency: 'USD' }, { headlines: ['too few'] }, { confirm: true }, { status: 'ENABLED' }]) {
        await propose('propose_search_campaign', { ...create, ...patch });
        assert.equal((await review()).status, 404);
    }
    assert.equal(writes().length, 0);
});

const suite = 'frontbase://google-ads/1.0.0/';
test('unified simulation shares Search and reporting state without traffic', async () => {
    const { propose, review, calls } = await campaigns(suite + 'simulation');
    const run = async (name, input) => (await propose(name, input)).text();
    assert.match(await run('prepare_keywords', { keywords }), /duplicatesRemoved/);
    assert.match(await run('generate_keyword_ideas', args), /Synthetic examples/);
    async function apply() {
        const { plan } = await (await review()).json();
        assert.equal((await review('apply', { id: plan.id, customer: plan.customer })).status, 200);
    }
    assert.match(await run('propose_search_campaign', { ...create, currency: 'USD' }), /proposalId/);
    await apply();
    assert.match(await run('list_search_campaigns', {}), /Example Search/);
    assert.match(await run('propose_campaign_edit', { campaignId:'1001', currency:'USD', name:'New name' }), /proposalId/);
    await apply();
    assert.match(await run('list_search_campaigns', {}), /New name/);
    assert.match(await run('propose_search_ad_edit', { campaignId:'1001', adId:'1002', currency:'USD', ...copy }), /proposalId/);
    await apply();
    assert.match(await run('campaign_performance', {channel:'SEARCH'}), /New name/);
    assert.match(await run('ads_catalog', {filter:'googleAds.search'}), /googleads/);
    assert.equal(calls.length, 0);
});

test('unified account keeps Search validation and approval separate with a stub transport', async () => {
    const { propose, review, calls, writes } = await campaigns(suite + '1234567890');
    await propose('prepare_keywords', { keywords });
    assert.equal(calls.length, 0);
    await propose('propose_search_campaign', create);
    assert.equal(writes().length, 0);
    const { plan } = await (await review()).json();
    assert.equal((await review('apply', { id: plan.id, customer: plan.customer })).status, 200);
    assert.equal(writes().length, 1);
});

test('capability selection restricts unified discovery and grants', async () => {
    const { install, request, calls } = await setup();
    const id = await install(suite + 'simulation', { tool_filter:['prepare_keywords'] });
    const tools = await (await request(base + '/' + id + '/tools')).json();
    assert.deepEqual(tools.tools.map(t => t.name), ['prepare_keywords']);
    const name = 'mcp:' + id + ':ads_read';
    assert.ok(!(await request(profile + '/tool', 'POST', { name, args:{} })).ok);
    assert.equal(calls.length, 0);
});
