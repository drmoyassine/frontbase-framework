// Disposable signed sessions. No external requests. Test the production binding adapters.
import assert from 'node:assert/strict';
import {streamWorkspaceHarnessReply} from '@frontbase/agent/control-plane';
import {cloudWorkspacePilot} from '../dist/index.js';
import {cloud,owner,call,page,distractor,project,profile,base,pilot,manager,editor,draft} from './cloud-workspace-agent.mjs';
const model='fixture-model', config=JSON.stringify([{...pilot,workersModel:model,dockerModel:model}]);
assert.equal(cloudWorkspacePilot('{'),undefined);
assert.equal(cloudWorkspacePilot(config).projects[0].targets.length,0);
assert.equal(cloudWorkspacePilot(JSON.stringify([{...pilot,url:'https://invalid.test'}])),undefined);
let invoked=0,change=()=>{},ready;
const generate=async (target,input,signal)=>{
    assert.equal(input.model,model);
    assert(JSON.stringify(input.messages).includes('TULIP'));
    assert(!/private-draft-sentinel|frontbase_session/.test(JSON.stringify(input)));
    invoked++;
    await change(signal);
    const event=target==='workers'?{response:target,finish_reason:'stop'}:{choices:[{index:0,delta:{content:target},finish_reason:'stop'}]};
    return new Response('data: '+JSON.stringify(event)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
};
const docker={fetch:async r=>{
    assert.deepEqual([...r.headers.keys()],['content-type']);
    assert.equal(r.url,'https://inference.internal/v1/chat/completions');
    return generate('docker',await r.json(),r.signal);
}};
const workers={run:async (model,input)=>(await generate('workers',{...input,model})).body};
pilot.targets=cloudWorkspacePilot(config,workers,docker).projects[0].targets;
const tag=async()=>(await call(owner,profile)).routingTag;
const select=(source)=>call(owner,base+'/selection',204,{source,model},'PUT');
const send=(user,body,t,status=200,p=project)=>call(user,base+'/chat',status,body,'POST',p,t);
const turn=source=>({harness:true,source,model,consent:true,messages:[{role:'user',content:'What is the code word?'}]});
const grant=await tag();
let billed=0;
for(const target of ['workers','docker']){
    const source='assigned-'+target;
    const body=turn(source);
    await select(source);
    const before=invoked;
    await send(owner,{...body,consent:false},grant,400);
    await send(owner,{...body,model:'unassigned'},grant,403);
    await send(owner,{...body,system:'override'},grant,400);
    await send(owner,{...body,source:'assigned-other'},grant,403);
    await send(owner,body,'expired',409);
    await send(manager,body,grant,403);
    await send(owner,body,grant,403,'default');
    assert.equal(invoked,before);
    const answer=await send(owner,body,grant);
    let visible='';
    await streamWorkspaceHarnessReply(new Response(answer),new AbortController().signal,text=>visible=text);
    assert.equal(visible,target);
    assert.equal(invoked,before+1);billed++;
    change=async()=>{pilot.generation='revoked'};
    await send(owner,body,grant,409);billed++;
    change=async()=>{};
    pilot.generation='v2';
    assert.equal(invoked,before+2);
    console.log(target,'verified assignment, consent, dispatch and late revocation');
}
const source='assigned-docker',body=turn(source);
const read=id=>({...body,messages:[{role:'user',content:'Read the title of page with ID '+id}]});
assert.match(await send(owner,read(page.id),grant),/Orchid/);billed++;
await send(owner,read(distractor.id),grant,502);billed++;
await send(owner,read(crypto.randomUUID()),grant,502);billed++;
assert.equal(invoked,4,'Exact reads or failures must not be sent to a model');
const cancel=new AbortController();
const started=new Promise(resolve=>ready=resolve);
change=async(signal)=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    ready();
});
const request=new Request('https://example.test'+base+'/chat',{method:'POST',signal:cancel.signal,
    headers:{'content-type':'application/json',origin:'https://example.test',cookie:owner.cookie,'X-Project-Id':project,'x-frontbase-routing-tag':grant},
    body:JSON.stringify(body)});
const pending=cloud.fetch(request);
await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(Error('No dispatch')),5000).unref())]);
cancel.abort();
const aborted=await pending;
assert(!aborted.ok);
assert(!(await aborted.text()).includes('TULIP'));billed++;
change=async()=>{};
for(;billed<12;billed++)await send(owner,body,grant);
await send(owner,body,grant,429);
assert.equal(invoked,9);
pilot.targets=[];
const gone=await call(owner,base);
assert.deepEqual(gone.sources,[]);
assert.equal(gone.selection.source,'unavailable');
assert(!JSON.stringify(gone).includes(model));
await send(owner,body,grant,403);
console.log('Cloud cancellation and shared quota passed.');
