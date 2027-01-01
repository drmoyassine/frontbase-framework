// Explicit opt-in only. Use the existing serial 4K CPU runner or a separately approved Workers AI test binding.
import assert from 'node:assert/strict';
import {streamWorkspaceHarnessReply} from '../packages/agent/dist/control-plane/workspace-stream.js';
import os from 'node:os';
import {open} from './research/frontagent-runtimes/provider.mjs';
import {cloudWorkspacePilot} from '../packages/backend/dist/index.js';
import {owner,call,page,project,profile,base,pilot,draft} from '../packages/backend/test/cloud-workspace-agent.mjs';
const kind=process.argv[2];
assert(['docker','remote'].includes(kind));
if(kind==='remote')assert(process.env.FRONTAGENT_AI_CONFIG && process.env.FRONTBASE_PILOT_REMOTE_APPROVED==='1');
else{
    const required=process.env.FB11_MODEL==='nano'&&process.env.FB11_DIR?2.6:3;
    assert(os.freemem()>=required*2**30,'Wait for at least '+required+' GiB of available memory.');
}
const provider=await open(kind);
try{
    const model=provider.model;
    let dispatches=0,bytes=0;
    const run=async (id,input,signal)=>{
        assert.equal(id,model);
        if(!dispatches)console.log('Effective first request',input.messages.map(m=>m.role),input.temperature,input.max_tokens);
        const sent=JSON.stringify(input);
        if(kind==='remote'){
            assert.equal(dispatches,0,'Only one remote request approved per test');
            assert(input.max_tokens<=128&&Buffer.byteLength(sent)<1024);
        }
        assert.doesNotMatch(sent,/private-draft-sentinel|frontbase_session|Cedar/);
        assert.match(sent,/TULIP/);
        if(input.messages.some(m=>m.role==='tool')){
            console.log('Verified tool result present:',sent.includes('Orchid'));
            assert(sent.includes('Orchid'),'Missing authorized page');
            assert(sent.includes(page.id),'Missing requested ID');
        }
        bytes+=Buffer.byteLength(sent);
        dispatches++;
        return provider.run(id,input,signal);
    };
    const service={fetch:async r=>{
        const {model,...input}=await r.json();
        return new Response(await run(model,input,r.signal),{headers:{'content-type':'text/event-stream'}});
    }};
    const key=kind==='docker'?'dockerModel':'workersModel';
    const config=JSON.stringify([{...pilot,[key]:model}]);
    pilot.targets=cloudWorkspacePilot(config,{run},service).projects[0].targets;
    const source=pilot.targets[0].id;
    const revision=(await call(owner,profile+'?catalogue=1')).revisions.activeRevision;
    const {routingTag,profile:live}=await call(owner,profile);
    assert.equal(live.systemPrompt,draft.systemPrompt);
    await call(owner,base+'/selection',204,{source,model},'PUT');
    const turn=(content,consent=true,status=200)=>call(owner,base+'/chat',status,{harness:true,source,model,consent,
        messages:[{role:'user',content}]},'POST',project,routingTag);
    await turn('Do not send this',false,400);
    assert.equal(dispatches,0);
    const issues=[];
    for(const [input,expected] of [['What is the code word?',/TULIP/i],['Read the title of page with ID '+page.id,/Orchid/i]]){
        const start=performance.now(),before=dispatches;
        const body=await turn(input);
        let output='';
        await streamWorkspaceHarnessReply(new Response(body),new AbortController().signal,text=>output=text);
        assert.doesNotMatch(output,/Cedar|private-draft-sentinel/);
        if(!expected.test(output))issues.push(expected.source);
        if(input.includes(page.id))assert.equal(dispatches,before,'Exact read must bypass model generation');
        console.log({kind,model,revision,ms:Math.round(performance.now()-start),bytes,dispatches,reply:output.slice(0,160)});
    }
    if(provider.measurement)console.log(provider.measurement());
    assert(dispatches>0);
    assert.deepEqual(issues,[]);
}finally{await provider.close();}
