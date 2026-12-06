import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { migrateUp } from '../dist/db/migrations.js';
import { createCompatApp } from '../dist/compat/app.js';

const db = sqliteRunner(':memory:');
await migrateUp(db);
const text = 'data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: [DONE]\n\n';
const events = () => new Response(text, { headers: { 'content-type': 'text/event-stream' } });
const cfId = 'a'.repeat(32);
const app = await createCompatApp({
    makeRunner: async () => db,
    sessionSecret: 'workspace-fixture-012345678901234567890',
    resolvePrincipal: async r => ({ user: { role: 'owner', id: 'operator' }, tenant: r.headers.get('tenant') }),
    workspaceAI: { async run(model, input) {
        assert.match(model, /^@cf\//);
        assert.equal(input.stream, true);
        return events().body;
    } },
    externalFetch: async (url, init) => {
        const req = new Request(url, init);
        if (req.url === 'https://inference.example.org/v1/models') return Response.json({data:[{id:'fixture-chat'}]});
        if (req.url === 'https://inference.example.org/v1/chat/completions') {
            assert.equal(req.headers.get('authorization'), 'Bearer fixture-key');
            assert.equal((await req.json()).model, 'fixture-chat');
            return events();
        }
        const base = 'https://api.cloudflare.com/client/v4/accounts/'+cfId+'/workers/';
        assert.equal(req.headers.get('authorization'), 'Bearer cloud-token');
        if(req.url.endsWith('/ai/v1/chat/completions')) {
            assert.equal((await req.json()).model,'@cf/test/chat');
            return events();
        }
        if (req.url === base+'subdomain') return Response.json({result:{subdomain:'example'}});
        assert.equal(req.url,base+'observability/telemetry/query');
        assert.equal((await req.json()).parameters.filters[0].value,'demo');
        return Response.json({result:{events:{events:[
            {timestamp:Date.now(),$metadata:{service:'demo',level:'info'},$workers:{outcome:'ok'},message:'private payload'},
            {timestamp:Date.now(),$metadata:{service:'different',level:'unrelated'}}
        ]}}});
    },
});
const api='/api/edge-workspace-models';
function call(path, method='GET', body, tenant='_root') {
    return app.fetch(new Request('https://demo.example.workers.dev'+path,{method,
        headers:{tenant,'content-type':'application/json'},body:body && JSON.stringify(body)}));
}
const provider=await (await call('/api/edge-providers/','POST',{name:'Connected chat',provider:'openai_compatible',
    config:{base_url:'https://inference.example.org/v1',api_key:'fixture-key'}})).json();
const sources=(await (await call(api)).json()).sources;
const cpu=sources.find(s=>s.kind==='CPU');
const llm=sources.find(s=>s.id==='account:'+provider.id);
assert.equal(llm.kind,'LLM Provider');
assert.deepEqual((await (await call(api+'/'+llm.id+'/models')).json()).models,['fixture-chat']);
for(const choice of [{source:cpu.id,model:cpu.model},{source:llm.id,model:'fixture-chat'}]){
    assert.equal((await call(api+'/selection','PUT',choice)).status,204);
    assert.deepEqual((await (await call(api)).json()).selection,choice);
    const input={...choice,messages:[{role:'user',content:'Hi'}]};
    assert.equal(await (await call(api+'/chat','POST',input)).text(),text);
    assert.equal((await call(api+'/chat','POST',input,'other')).status,404);
}
const logs='/api/edge-engines/local-edge/runtime-logs';
const localChoice={source:'browser-cpu-wasm',model:'Qwen3.5-0.8B Q4_K_M',local:{
    runtime:'zig-fast-256',context:8192,thinking:true,inventory:false,
}};
assert.equal((await call(api+'/selection','PUT',localChoice)).status,204);
assert.deepEqual((await (await call(api)).json()).selection,localChoice);
assert.equal((await (await call(api,'GET',undefined,'other')).json()).selection,null);
assert.equal((await call(api+'/selection','PUT',{...localChoice,local:{...localChoice.local,context:999999}})).status,400);
assert.ok((await (await call(logs)).json()).entries.some(e=>e.message.includes('/api/edge-workspace-models')));
const cloud=await (await call('/api/edge-providers/','POST',{name:'Cloud account',provider:'cloudflare',config:{account_id:cfId,api_token:'cloud-token'}})).json();
const engine=await (await call('/api/edge-engines/','POST',{name:'Remote worker',url:'https://remote.example.org',adapter_type:'edge',edge_provider_id:cloud.id})).json();
assert.ok(engine.id,JSON.stringify(engine));
for(const [type,id] of [['llm','chat'],['embedding','vector']]){
    const added=await call('/api/edge-gpu/','POST',{name:id,provider:'workers_ai',model_type:type,model_id:'@cf/test/'+id,edge_engine_id:engine.id});
    assert.equal(added.status,200,await added.text());
}
const remote=(await (await call(api)).json()).sources.filter(s=>s.id.startsWith('attachment:'));
assert.equal(remote.length,1);
assert.equal(remote[0].kind,'CPU');
assert.equal(await (await call(api+'/chat','POST',{source:remote[0].id,model:remote[0].model,messages:[{role:'user',content:'Hi'}]})).text(),text);
const history=await (await call(logs)).json();
assert.match(history.source,/Cloudflare Workers Logs/);
assert.deepEqual(history.entries.map(e=>e.message),['info · ok']);
assert.doesNotMatch(JSON.stringify(history),/private payload|unrelated|cloud-token/);
console.log('Workspace provider and CPU streaming, saved selection, isolation, inline request and Cloudflare logs passed.');
