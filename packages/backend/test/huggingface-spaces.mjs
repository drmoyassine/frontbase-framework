import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { migrateUp } from '../dist/db/migrations.js';
import { createApiApp } from '../dist/api/app.js';
import { testProvider } from '../dist/api/routes/edge-providers/strategies/index.js';

const db=sqliteRunner(':memory:');
await migrateUp(db);
let harness=false;
let repo, creates=0, stage='BUILDING', stream, writes=0;
const id=crypto.randomUUID(), token='fixture-hub-write', scoped='fixture-space-jwt';
const app=await createApiApp({
    makeRunner:async()=>db, sessionSecret:'hf-test-fixture-01234567890123456789',
    resolvePrincipal:async r=>({user:{role:'owner',id:'tester'},tenant:r.headers.get('tenant')}),
    externalFetch:async(url,init)=>{
        const req=new Request(url,init), path=new URL(req.url).pathname;
        if(new URL(req.url).origin==='https://owner-test.hf.space'){
            assert.equal(req.headers.get('authorization'),'Bearer '+scoped);
            if(req.method==='POST'){assert.equal(path,'/gradio_api/call/chat');return Response.json({event_id:'case1'});}
            assert.equal(path,'/gradio_api/call/chat/case1');
            if(harness)return new Response('event: complete\ndata: ["Preset result"]\n\n',{headers:{'content-type':'text/event-stream'}});
            return new Response(new ReadableStream({start(c){stream=c;for(const chunk of ['event: genera','ting\r\ndata: ["Hello"]\r\n','\r\n']) c.enqueue(new TextEncoder().encode(chunk));}}),
                {headers:{'content-type':'text/event-stream'}});
        }
        assert.equal(new URL(req.url).origin,'https://huggingface.co');
        assert.equal(req.headers.get('authorization'),'Bearer '+token);
        if(path==='/api/whoami-v2')return Response.json({name:'Owner',auth:{accessToken:{role:'write'}}});
        if(path==='/api/repos/create'){
            const data=await req.json();assert.equal(data.hardware,'zero-a10g');assert.equal(data.visibility,'private');assert.equal(data.sdk,'gradio');
            creates++;repo='Owner/'+data.name;return Response.json({});
        }
        if(path==='/api/spaces/'+repo+'/commit/main'){
            const records=(await req.text()).trim().split('\n').map(JSON.parse);assert.equal(records.length,4);
            assert.ok(records.some(r=>r.value.path==='app.py' && Buffer.from(r.value.content,'base64').toString().includes('@spaces.GPU')));
            writes++;return Response.json({});
        }
        if(path==='/api/spaces/'+repo+'/jwt')return Response.json({token:scoped});
        if(path==='/api/spaces/'+repo+'/pause'){stage='PAUSED';return Response.json({stage});}
        assert.equal(path,'/api/spaces/'+repo);
        return Response.json({id:repo,_id:'remote-owned',private:true,host:'https://owner-test.hf.space',runtime:{stage,hardware:{current:'zero-a10g'}}});
    },
});
const call=(path,method='GET',body,tenant='_root')=>app.fetch(new Request('https://fb.test'+path,{
    method,headers:{tenant,'content-type':'application/json'},body:body && JSON.stringify(body)}));
assert.equal((await testProvider('huggingface',{api_token:token})).success,true);
const acct=await (await call('/api/edge-providers/','POST',{name:'HF',provider:'huggingface',config:{api_token:token}})).json();
assert.ok(acct.id);assert.ok(!JSON.stringify(acct).includes(token));
const path='/api/edge-huggingface/'+acct.id+'/deployments';
assert.equal((await call(path,'POST',{id})).status,202);assert.equal((await call(path,'POST',{id})).status,200);
assert.equal(creates,1);assert.equal(writes,1);
assert.equal((await call(path,'GET',undefined,'different')).status,404);
stage='RUNNING';
const model='Qwen/Qwen3-1.7B', source='space:'+id, workspace='/api/edge-workspace-models';
const inventory=await (await call(workspace)).json();
assert.equal(inventory.sources.find(s=>s.id===source).status,'ready');
assert.equal((await call(workspace+'/selection','PUT',{source,model})).status,204);
const chat=()=>call(workspace+'/chat','POST',{source,model,messages:[{role:'user',content:'test'}]});
const reply=await chat();assert.equal(reply.status,200);
const reader=reply.body.getReader(),decoder=new TextDecoder();
assert.match(decoder.decode((await reader.read()).value),/"content":"Hello"/);
stream.enqueue(new TextEncoder().encode('event: complete\ndata: ["Hello world"]\n\n'));stream.close();
assert.match(decoder.decode((await reader.read()).value),/"content":" world"/);
assert.match(decoder.decode((await reader.read()).value),/\[DONE\]/);
harness=true;
const profile={name:'Space',systemPrompt:'Answer briefly.',tools:['pages_list'],skills:[],
    generation:{maxOutputTokens:73,temperature:0.2,topP:0.7},loop:{mode:'tools',toolGuidance:'Use a tool.'}};
assert.equal((await call(workspace+'/profile','PUT',profile)).status,204);
const turn=await app.fetch(new Request('https://fb.test'+workspace+'/chat',{method:'POST',
    headers:{tenant:'_root','content-type':'application/json','x-frontbase-inspection':'1'},
    body:JSON.stringify({source,model,harness:true,messages:[{role:'user',content:'test'}]})}));
assert.equal(turn.status,200);
assert.match(await turn.text(),/Preset result/);
const report=JSON.parse(turn.headers.get('x-frontbase-inspection'));
assert.equal(report.output,512);
assert.equal(report.offered,0);
assert.deepEqual(report.blocks,['instructions']);
assert.equal((await (await call(workspace+'/profile')).json()).profile.generation.maxOutputTokens,73);
assert.equal((await call(path+'/'+id+'/stop','POST',{},'different')).status,404);
assert.deepEqual(await (await call(path+'/'+id+'/stop','POST',{})).json(),{status:'stopped'});
assert.equal((await chat()).status,409);
console.log('Spaces account, private ZeroGPU deployment, duplicate suppression, tenant isolation, streamed chat, pause and offline chat passed');
