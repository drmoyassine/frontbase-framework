import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { migrateUp } from '../dist/db/migrations.js';
import { createCompatApp } from '../dist/compat/app.js';
import { testProvider } from '../dist/compat/routes/edge-providers/strategies/index.js';

const db = sqliteRunner(':memory:');
await migrateUp(db);
const project = crypto.randomUUID(),
    cluster = 'lightning-cloud',
    remoteId = crypto.randomUUID();
const credentials = { project_id: project, cluster_id: cluster, api_key: 'fixture-service-secret' };
let remote,
    inferenceKey,
    creates = 0,
    deletes = 0,
    stream;
const app = await createCompatApp({
    makeRunner: async () => db,
    sessionSecret: 'lightning-test-fixture-fake-secret-0123456789',
    resolvePrincipal: async (r) => ({ user: { role: 'owner', id: 'operator' }, tenant: r.headers.get('tenant') }),
    externalFetch: async (url, init) => {
        const req = new Request(url, init);
        if (req.url === 'https://platform.lightning.ai/oidc/token') {
            assert.equal((await req.formData()).get('client_secret'), credentials.api_key);
            return Response.json({ access_token: 'mock-access' });
        }
        if (req.url === 'https://model.example.org/v1/chat/completions') {
            assert.equal(req.headers.get('authorization'), 'Bearer ' + inferenceKey);
            const input = await req.json();
            assert.equal(input.stream, true);
            assert.equal(input.model, 'Qwen/Qwen3-1.7B');
            return new Response(
                new ReadableStream({
                    start(c) {
                        stream = c;
                        c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n'));
                    },
                }),
                { headers: { 'content-type': 'text/event-stream' } },
            );
        }
        assert.equal(req.headers.get('authorization'), 'Bearer mock-access');
        const base = 'https://platform.lightning.ai/v1/projects/' + project + '/deployments';
        if (req.url === 'https://platform.lightning.ai/v1/memberships?filterByUserId=true')
            return Response.json({memberships:[{name:'GPU lab',projectId:project}],totalCount:'1'});
        if (req.url === 'https://platform.lightning.ai/v1/projects/'+project+'/projectclustersbindings')
            return Response.json({clusters:[{clusterId:cluster,clusterName:'Lightning US',clusterRegion:null,saKey:'private-upstream-field'}]});
        if (req.url === base + '?limit=1') return Response.json({ deployments: [] });
        if (req.url === base && req.method === 'POST') {
            creates++;
            const input = await req.json();
            assert.equal(input.clusterId, cluster);
            assert.equal(input.spec.includeCredentials, false);
            assert.equal(input.spec.instanceName, 'lit-l4-1');
            assert.equal(input.replicas, 1);
            assert.equal(input.endpoint.auth.enabled, true);
            inferenceKey = input.endpoint.auth.token;
            remote = {
                id: remoteId,
                name: input.name,
                status: { readyReplicas: 1, urls: ['https://model.example.org'] },
            };
            return Response.json(remote);
        }
        if (req.method === 'GET' && (req.url === base + '/' + remoteId || req.url.endsWith('/getbyname')))
            return remote ? Response.json(remote) : new Response(null, { status: 404 });
        assert.equal(req.url, base + '/' + remoteId);
        assert.equal(req.method, 'DELETE');
        deletes++;
        remote = null;
        return Response.json({});
    },
});
const call = (path, method = 'GET', body, tenant = '_root') =>
    app.fetch(
        new Request('https://frontbase.example.org' + path, {
            method,
            headers: { tenant, 'content-type': 'application/json' },
            body: body && JSON.stringify(body),
        }),
    );
assert.equal((await testProvider('lightning', credentials)).success, true);
assert.equal((await testProvider('lightning',{...credentials,cluster_id:'different-cloud'})).success,false);
const account = await (
    await call('/api/edge-providers/', 'POST', { name: 'GPU', provider: 'lightning', config: credentials })
).json();
assert.ok(account.id);
assert.ok(!JSON.stringify(account).includes(credentials.api_key));
for(const saved of [false,true]){
    for(const project_id of [undefined,project]){
        const path=saved?'/api/edge-providers/discover-by-account/'+account.id:'/api/edge-providers/discover';
        const input=saved?{project_id}:{provider:'lightning',credentials:{api_key:credentials.api_key,project_id}};
        const result=await (await call(path,'POST',input)).json();
        assert.deepEqual(result,{success:true,resources:project_id?[{id:cluster,name:'Lightning US',type:'cloud_account'}]:[{id:project,name:'GPU lab',type:'teamspace'}]});
        if(saved)assert.equal((await call(path,'POST',input,'other')).status,404);
    }
}
const path = '/api/edge-lightning/' + account.id + '/deployments',
    id = crypto.randomUUID();
assert.equal((await call(path, 'POST', { id })).status, 202);
assert.equal((await call(path, 'POST', { id })).status, 200);
assert.equal(creates, 1);
assert.equal((await call(path, 'GET', undefined, 'other')).status, 404);
assert.equal((await call(path + '/' + id + '/stop', 'POST', {}, 'other')).status, 404);
const list = await (await call(path)).json();
assert.deepEqual(list, [{ id, model: 'Qwen/Qwen3-1.7B', status: 'ready' }]);
const models = '/api/edge-workspace-models',
    selection = { source: 'lightning:' + id, model: list[0].model };
assert.equal((await call(models + '/selection', 'PUT', selection)).status, 204);
const chat = () => call(models + '/chat', 'POST', { ...selection, messages: [{ role: 'user', content: 'hello' }] });
const response = await chat();
assert.equal(response.status, 200);
const reader = response.body.getReader();
assert.match(new TextDecoder().decode((await reader.read()).value), /"Hi"/);
stream.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
stream.close();
assert.match(new TextDecoder().decode((await reader.read()).value), /\[DONE\]/);
assert.deepEqual(await (await call(path + '/' + id + '/stop', 'POST', {})).json(), { status: 'stopping' });
assert.equal((await (await call(path)).json())[0].status, 'stopped');
assert.equal(deletes, 1);
assert.notEqual((await chat()).status, 200);
console.log('Lightning account verification, idempotent deploy, tenant isolation, chat streaming and stop passed');
