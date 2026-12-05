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
let studioName, studioKey, gpuOn=false, boots=0, instance=0, endpointAllowed=false;
const studioId='studio-owned', studioBase='https://studio.example.org';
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
        if (req.url === 'https://model.example.org/v1/chat/completions' || req.url===studioBase+'/v1/chat/completions') {
            assert.equal(req.headers.get('authorization'), 'Bearer ' + (req.url.startsWith(studioBase)?studioKey:inferenceKey));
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
        if(req.url===studioBase+'/v1/models'){
            assert.equal(req.headers.get('authorization'),'Bearer '+studioKey);
            return Response.json({data:[{id:'Qwen/Qwen3-1.7B'}]});
        }
        assert.equal(req.headers.get('authorization'), 'Bearer mock-access');
        const route=new URL(req.url).pathname.split('/'+project)[1];

        if(route==='/cloudspaces' && req.method==='POST'){
            const cfg=await req.json();assert.equal(cfg.disableSecrets,true); 
            studioName=cfg.name;return Response.json({id:studioId,name:studioName});
        }
        if(route==='/endpoints' && req.method==='POST'){
            if(!endpointAllowed)return new Response(null,{status:403});
            const endpoint=await req.json();assert.equal(endpoint.auth.enabled,true);assert.equal(endpoint.cloudspace.autoStart,false);
            studioKey=endpoint.auth.token;return Response.json({urls:[studioBase],cloudspace:endpoint.cloudspace});
        }
        if(route?.startsWith('/cloudspaces/'+studioId+'/')){
            switch(route.split('/').pop()){
                case 'runs':return Response.json({});
                case 'start':assert.equal((await req.json()).computeConfig.requestedRunDurationSeconds,'1800');gpuOn=true;instance++;return Response.json({});
                case 'stop':gpuOn=false;return Response.json({});
                case 'execute':boots++;return Response.json({sessionName:'qwen'});
                case 'codestatus':return Response.json({inUse:gpuOn?{phase:'CLOUD_SPACE_INSTANCE_STATE_RUNNING',cloudSpaceInstanceId:String(instance)}:null});
            }
        }
        const base = 'https://platform.lightning.ai/v1/projects/' + project + '/deployments';
        if (req.url === 'https://platform.lightning.ai/v1/memberships?filterByUserId=true')
            return Response.json({memberships:[{name:'GPU lab',projectId:project}],totalCount:'1'});
        if (req.url === 'https://platform.lightning.ai/v1/projects/'+project+'/projectclustersbindings')
            return Response.json({clusters:[{clusterId:cluster,clusterName:'gcp-public',clusterRegion:null,saKey:'private-upstream-field'}]});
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
        assert.deepEqual(result,{success:true,resources:project_id?[{id:cluster,name:'gcp-public',type:'cloud_account'}]:[{id:project,name:'GPU lab',type:'teamspace'}]});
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

const deployStudio=id=>call(path,'POST',{id,studioCloud:cluster});
const studio=crypto.randomUUID(), url=path+'/'+studio;
assert.equal((await deployStudio(studio)).status,502);
assert.equal((await (await call(path)).json()).find(r=>r.id===studio).retryEndpoint,true);
assert.equal(gpuOn,false);
endpointAllowed=true;
assert.equal((await call(url+'/start','POST',{})).status,202);
const refresh=async()=>(await (await call(path)).json()).find(x=>x.id===studio).status;
assert.equal(await refresh(),'loading'); assert.equal(await refresh(),'ready');
const connection=await (await call(url+'/connection')).json();
async function verifyStudioChat(){
    const response=await call(models+'/chat','POST',{source:'lightning:'+studio,model:'Qwen/Qwen3-1.7B',messages:[{role:'user',content:'Hello'}]});
    assert.equal(response.status,200);
    const reader=response.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value),/Hi/);
    stream.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));stream.close();
    assert.match(new TextDecoder().decode((await reader.read()).value),/DONE/);
}
await verifyStudioChat();
assert.deepEqual(connection,{base_url:studioBase+'/v1',api_key:studioKey});
assert.equal((await call(url+'/connection','GET',undefined,'other')).status,404);
for(const action of ['stop','start','stop']){
    assert.equal((await call(url+'/'+action,'POST',{},'other')).status,404);
    assert.ok((await call(url+'/'+action,'POST',{})).ok);
    if(action==='start'){assert.equal(await refresh(),'loading');assert.equal(await refresh(),'ready');
        assert.deepEqual(await (await call(url+'/connection')).json(),connection); await verifyStudioChat();}
    else assert.equal(await refresh(),'stopped');
}
assert.equal(boots,2);assert.equal(gpuOn,false);console.log('Studio access preflight, tenant boundaries, stop/restart and persistent connection passed');
