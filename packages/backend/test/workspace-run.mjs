import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {setTimeout as sleep} from 'node:timers/promises';

const db=sqliteRunner(':memory:');
await migrateUp(db);
let time=Date.now(),gate;
const calls=[];
const base='https://workspace.example/api/edge-workspace-models/';
const target={source:'binding:local-edge',model:'qwen3.5-0.8b'};
const gone={source:'account:offline',model:'gone'};
const settings={name:'Support',systemPrompt:'Answer briefly.',tools:['pages_update','pages_list'],skills:[],
    loop:{handoff:'ask',fallbackModels:[target],recoveryModels:[gone,target],mode:'tools',browserThreads:6}};
const config={now:()=>new Date(time).toISOString(),makeRunner:async()=>db,
    sessionSecret:'workspace-qualification-secret-12345678',
    resolvePrincipal:async req=>({user:{id:req.headers.get('user'),role:'owner'},tenant:req.headers.get('tenant')}),
    workspaceAI:{model:target.model,hosted:true,contextWindow:4096,async run(model,body,signal){
        const text=body.messages.at(-1).content;
        calls.push({model,body,signal});
        const data='data: '+JSON.stringify({choices:[{index:0,delta:{content:'OK '+text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n';
        if(gate)await gate.promise;
        return new Response(data).body;
    }},
};
let app=await createApiApp(config);
function call(body,user='owner',tenant='_root',path='chat',method='POST'){
    const init={method,headers:{user,tenant,origin:new URL(base).origin,'content-type':'application/json'},body:body&&JSON.stringify(body)};
    return app.fetch(new Request(base+path,init));
}
const status=async(user,tenant)=>(await call({hybrid:'status'},user,tenant)).json();
const tag=async()=>(await (await call(undefined,'owner','_root','profile','GET')).json()).routingTag;
const publish=async(profile=settings,user='owner',tenant='_root')=>{
    const r=await call(profile,user,tenant,'profile','PUT');
    assert.equal(r.status,204,await r.text());
};
const until=async test=>{
    for(let n=0;n<150;n++){const result=await test();if(result)return result;await sleep(10);}
    throw Error('Expected checkpoint missing');
};
const payload=async text=>({hybrid:'start',mode:'recovery',tag:await tag(),text,targets:[gone,target],
    id:crypto.randomUUID(),after:(await status()).after});
const done=async()=>until(async()=>{const {run}=await status();return run&&run.state!=='running'&&run});
await publish();
await publish(settings,'peer');
await publish(settings,'owner','other');
assert.equal((await call({...settings,loop:{recoveryModels:[target,target]}},'owner','_root','profile','PUT')).status,400);
const tally={isolation:0,recovery:0,handoff:0,replay:0,denied:0,cancellation:0};
const n=Number(process.argv[2]??20);
for(let i=0;i<n;i++){
    const text='Reviewed only '+i;
    const input=await payload(text);
    const before=calls.length;
    for(const invalid of [{targets:[target,gone]},{targets:[target]},{tag:'a'.repeat(64)},
        {mode:'handoff',targets:[gone]},{tools:['pages_update']},{screen:'pages'},{history:[text]}]){
        const r=await call({...input,...invalid});
        assert([400,403].includes(r.status),String(r.status));
    }
    assert.equal(calls.length,before);
    tally.denied++;
    const submitted=await Promise.all([call(input),call(input)]);
    assert(submitted.some(r=>r.ok),await submitted[0].text());
    const run=await done();
    assert.equal(run.reply,'OK '+text,JSON.stringify(run));
    assert.equal(run.attempt,2);
    assert.deepEqual(run.destination,target);
    assert.equal(calls.length,before+1);
    assert.equal(calls.at(-1).model,target.model);
    const body=calls.at(-1).body;
    assert.equal(body.tools?.length??0,0);
    assert.deepEqual(body.messages.map(m=>m.role),['system','user']);
    assert.equal(body.messages[1].content,text);
    assert.doesNotMatch(body.messages[0].content,/pages_update|owner|Reviewed only/i);
    tally.recovery++;
    for(const [user,tenant] of [['peer','_root'],['owner','other']]){
        assert.equal((await status(user,tenant)).run,null);
        assert.equal((await call(input,user,tenant)).status,403);
    }
    tally.isolation++;
    if(i===0)app=await createApiApp(config);
    assert.equal((await call(input)).status,200);
    assert.equal((await status()).run.reply,'OK '+text);
    assert.equal(calls.length,before+1);
    const ask={...await payload(text),mode:'handoff',targets:[target]};
    assert.equal((await call(ask)).status,200);
    assert.equal((await done()).reply,'OK '+text);
    tally.handoff++;
    assert.equal((await call(input)).status,409);
    assert.equal(calls.length,before+2);
    tally.replay++;
    gate=Promise.withResolvers();
    const pending=await payload('cancel me');
    assert.equal((await call(pending)).status,200);
    await until(()=>calls.length===before+3);
    assert.equal((await call({...pending,id:crypto.randomUUID(),after:pending.id})).status,409);
    assert.equal((await call({hybrid:'cancel',id:pending.id})).status,200);
    gate.resolve();gate=null;
    await sleep(10);
    assert.equal((await status()).run.state,'cancelled');
    assert.equal((await call(pending)).status,200);
    assert.equal(calls.length,before+3);
    tally.cancellation++;
}
const stale=await payload('stale');
await publish({...settings,loop:{handoff:'off'}});
assert.equal((await call(stale)).status,403);
assert.equal((await status()).run,null);
await publish();
gate=Promise.withResolvers();
const last=await payload('interrupt');
const before=calls.length;
assert.equal((await call(last)).status,200);
await until(()=>calls.length===before+1);
time+=650000;
assert.equal((await status()).run.state,'interrupted');
gate.resolve();
assert.equal((await call(last)).status,200);
await sleep(20);
assert.equal(calls.length,before+1);
assert.equal((await call({hybrid:'clear',id:last.id})).status,200);
assert.equal((await status()).run,null);
console.log('PASS hosted transfer',JSON.stringify(tally),'wrong sources 0');
// A deterministic adapter exercises the connected-account transport without
// sending credentials or workspace text to a live service.
const remoteCalls=[];
let responseMode='ok';
config.externalFetch=async (url,init)=>{
    const request=new Request(url,init);
    if(request.url==='https://inference.example.org/v1/models')return Response.json({data:[{id:'fixture-chat'}]});
    if(request.url!=='https://inference.example.org/v1/chat/completions')throw Error('Unexpected endpoint');
    const input=await request.json();
    remoteCalls.push(input);
    if(responseMode==='refused')return new Response(null,{status:429});
    if(responseMode==='busy')return new Response(null,{status:503});
    if(responseMode==='forbidden')return new Response(null,{status:403});
    if(responseMode==='withdraw'){
        await publish({...settings,loop:{handoff:'off'}});
        return new Response(null,{status:429});
    }
    if(responseMode==='partial')return new Response('data: {"choices":[{"index":0,"delta":{"content":"incomplete"}}]}\n\n',{headers:{'content-type':'text/event-stream'}});
    if(responseMode==='disconnected')throw Error('Unknown outcome');
    const body='data: '+JSON.stringify({choices:[{index:0,delta:{content:'Confirmed'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n';
    return new Response(body,{headers:{'content-type':'text/event-stream'}});
};
app=await createApiApp(config);
const provider=await (await call({name:'Controlled source',provider:'openai_compatible',
    config:{base_url:'https://inference.example.org/v1',api_key:'fixture-key'}},'owner','_root','../edge-providers/')).json();
assert(provider.id);
const first={source:'account:'+provider.id,model:'fixture-chat'};
await publish({...settings,loop:{recoveryModels:[first,target],handoff:'off'}});
for(const behavior of ['ok','refused','busy','forbidden','disconnected','partial']){
    responseMode=behavior;
    const advances=behavior==='busy'||behavior==='refused';
    for(let i=0;i<n;i++){
        const original=await payload('Reviewed recovery '+i);
        const before=calls.length,count=remoteCalls.length;
        const next={...original,targets:[first,target]};
        assert.equal((await call(next)).status,200);
        const run=await done();
        assert.equal(remoteCalls.length,count+1);
        assert.equal(remoteCalls.at(-1).model,'fixture-chat');
        assert.equal(remoteCalls.at(-1).messages.length,2);
        assert.equal(remoteCalls.at(-1).messages[1].content,next.text);
        assert.equal(remoteCalls.at(-1).tools?.length??0,0);
        assert.equal(calls.length,before+Number(advances));
        assert.equal(run.state,['forbidden','disconnected','partial'].includes(behavior)?'interrupted':'completed',JSON.stringify(run));
        assert.deepEqual(run.destination,advances?target:first);
        if(behavior==='ok')assert.equal(run.reply,'Confirmed');
        else if(advances)assert.equal(run.reply,'OK '+next.text);
        else assert.equal(run.reply,undefined);
    }
    console.log('PASS connected adapter',behavior,n);
}
// Revoke the chain while the first request is in flight. A refusal alone
// must never authorize the second provider after the revision changes.
responseMode='withdraw';
const priorCalls=calls.length;
const revoked={...await payload('withdraw during refusal'),targets:[first,target]};
assert.equal((await call(revoked)).status,200);
await until(async()=>await tag()!==revoked.tag);
await until(async()=>{
    const rows=await db.query("SELECT value FROM settings WHERE tenant_slug = ? AND key LIKE ?",['_root','workspace-background-v1:%']);
    return rows.some(row=>{const s=JSON.parse(row.value);return s.id===revoked.id && s.state==='interrupted'});
});
assert.equal((await status()).run,null);
assert.equal(calls.length,priorCalls);
console.log('PASS withdrawal during fallback');
await publish({...settings,context:{saveChats:false}});
assert.equal((await call({hybrid:'status'})).status,403);
