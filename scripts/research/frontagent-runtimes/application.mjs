import assert from 'node:assert/strict';
import {recordApplication} from '../../../packages/backend/test/record-application.mjs';
import {sqliteRunner} from '../../../packages/backend/node_modules/@frontbase/edge-infra/dist/index.js';

export const origin='https://app.example.test';
export const prompt='Reply briefly in English.';
export async function application(binding,discovery){
    const db=sqliteRunner(':memory:');
    try {
        const host=await recordApplication(db,binding,undefined,undefined,discovery);
        const auth={cookie:await host.login('primary')};
        const send=(path,body,extra={},method='POST',signal)=>host.app.fetch(new Request(origin+path,{
            method:body?method:'GET',signal,headers:{origin,'content-type':'application/json',...extra},
            body:body?JSON.stringify(body):undefined,
        }));
        const ok=async(...args)=>{
            const res=await send(...args);
            assert(res.ok,args[0]+' '+res.status);
            return res.status===204?null:res.json();
        };
        return {host,auth,send,ok,close:()=>db.close()};
    }catch(e){db.close();throw e;}
}

// A visitor may share the public prompt, never the workspace policy or grants.
export async function publishVisitor({send,ok,auth},runtime,model,clock=false,unavailable=false){
    const root='/api/edge-engines/local-edge/agent-profiles';
    const {id,revisionState}=await ok(root+'?draft=1',{name:'Public assistant',slug:'public-assistant',
        system_prompt:'WORKSPACE_ONLY',visitor_instructions:prompt,visitor_clock:clock,
        visitor_runtime:runtime,...(model&&{visitor_model:model})},auth);
    const endpoint='/api/frontagent/visitor/'+id;
    assert.equal((await send(endpoint)).status,404);
    const revision=await ok(root+'/'+id+'/revisions',{action:'publish',version:revisionState.version},auth);
    if(unavailable){
        assert.equal((await send(endpoint)).status,404);
        return {endpoint};
    }
    const profile=await ok(endpoint);
    assert.deepEqual(profile,{name:'Public assistant',instructions:prompt,runtime,clock,...(model&&{browserModel:model})});
    assert(!JSON.stringify(profile).includes('WORKSPACE_ONLY'));
    assert(revision.revisionState?.activeRevision);
    console.log('Public revision',revision.revisionState.activeRevision,runtime,model??'');
    return {id,profile,endpoint};
}
export async function browserVisitor(model,clock) {
    const app=await application();
    try {return await publishVisitor(app,'browser',model,clock);}
    finally{app.close();}
}
