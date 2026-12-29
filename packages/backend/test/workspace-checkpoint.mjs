// Exercise the dispatch boundary without provider traffic or wall-clock sleeps.
import assert from 'node:assert/strict';
import {workspaceRun} from '../dist/api/routes/workspace-run.js';
import {advanceCheckpoint} from '../../agent/dist/control-plane/index.js';

const docker={source:'binding:local-edge',model:'qwen3.5-0.8b'};
const other={source:'binding:local-edge',model:'unavailable'};
const loop={handoff:'ask',fallbackModels:[docker],recoveryModels:[other,docker],turnBudgetMs:30000,maxModelPasses:2};
const reviewers=[1,2].map(i=>({name:'Reader '+i,id:crypto.randomUUID(),revision:1}));
const text='Left: Rose\nRight: Blue';
const reply=delta=>new Response('data: '+JSON.stringify({type:'text-delta',delta})+'\n\ndata: [DONE]\n\n');
function fixture(){
    const db=new Map(),jobs=[],calls=[];
    let grant={loop,revision:2,tag:'a'.repeat(64),maxOutputTokens:64},clock=Date.now();
    const start={hybrid:'start',id:crypto.randomUUID(),after:null,mode:'handoff',tag:grant.tag,targets:[docker],text};
    const again={...start,resume:true,after:start.id};
    const store={
        async readJson(key){const raw=db.get(key);return raw?{raw,value:JSON.parse(raw)}:undefined;},
        async compareJson(key,raw,value){
            if((db.get(key)??null)!==raw)return false;
            db.set(key,JSON.stringify(value));
            return true;
        },
    };
    const ctx={store,owner:'primary',grant:async()=>grant,reviewers:async()=>reviewers,now:()=>new Date(clock).toISOString(),
        defer:task=>jobs.push(task),dispatch:async(dest,message,a)=>{
            await a.beforeSend();
            calls.push({dest,message});
            return reply('ok');
        }};
    const run=data=>workspaceRun(data,ctx);
    const status=async()=>(await (await run({hybrid:'status'})).json()).run;
    const finish=async()=>{await Promise.all(jobs);return status();};
    return {run,status,finish,ctx,start,again,calls,db,grant,expire:()=>clock+=31000};
}
// A restarted client must present the same goal and approval, with no side effect claimed.
for(const mutation of ['text','target','grant','revision','expired','cancel','valid']){
    const f=fixture(),send=f.ctx.dispatch;
    f.ctx.dispatch=async()=>{throw Error('lost before claim');};
    assert.equal((await f.run(f.start)).status,200);
    assert((await f.finish()).resumable);
    const raw=[...f.db.values()][0];
    assert(!raw.includes('Rose') && !raw.includes('Blue'));
    f.ctx.dispatch=send;
    if(mutation==='text')f.again.text+='!';
    if(mutation==='target')f.again.targets=[other];
    if(mutation==='grant')f.grant.tag='b'.repeat(64);
    if(mutation==='revision')f.grant.revision++;
    if(mutation==='expired')f.expire();
    if(mutation==='cancel')await f.run({hybrid:'clear',id:f.start.id});
    const res=await f.run(f.again);
    assert.equal(res.ok,mutation==='valid',mutation);
    const done=await f.finish();
    if(mutation==='valid'){
        assert.equal(done.reply,'ok');
        assert.equal(done.checkpoint.generation,2);
        assert.equal(done.checkpoint.control,'caller');
        assert.equal(done.checkpoint.receipts[0].status,'answered');
        assert.equal((await f.run(f.again)).status,409);
    }
    assert.equal(f.calls.length,Number(mutation==='valid'));
}
// Race two authorized runners before any claim. Only the successor can cross the barrier.
{
    const f=fixture(),arrived=Promise.withResolvers(),release=Promise.withResolvers(),send=f.ctx.dispatch;
    f.ctx.dispatch=async(...args)=>{arrived.resolve();await release.promise;return send(...args);};
    await f.run(f.start);
    await arrived.promise;
    f.ctx.dispatch=send;
    const attempts=await Promise.all([f.run(f.again),f.run(f.again)]);
    release.resolve();
    assert.equal(attempts.filter(r=>r.ok).length,1);
    assert.equal((await f.finish()).state,'completed');
    assert.equal(f.calls.length,1);
}
for(const mode of ['crash','cancel','revoke','expired','success']){
    const f=fixture();
    f.ctx.dispatch=async(dest,msg,a)=>{
        await a.beforeSend();
        f.calls.push(msg);
        const run=await f.status();
        assert.equal(run.checkpoint.control,'caller');
        assert.deepEqual(run.checkpoint.pending,[1]);
        assert.throws(()=>advanceCheckpoint({...run.checkpoint,control:'destination'},1,'answered'));
        assert.throws(()=>advanceCheckpoint(run.checkpoint,1,'claimed'));
        assert.throws(()=>advanceCheckpoint(run.checkpoint,2,'claimed'));
        assert.equal(run.checkpoint.receipts[0].status,'claimed');
        assert(!run.resumable);
        if(mode==='crash')throw Error('dropped after send');
        if(mode==='revoke')f.grant.tag='z'.repeat(64);
        if(mode==='cancel')await f.run({hybrid:'cancel',id:f.start.id});
        if(mode==='expired')f.expire();
        return reply('ok');
    };
    await f.run(f.start);
    const done=await f.finish();
    assert.equal(done?.reply,mode==='success'?'ok':undefined);
    assert(!(await f.run(f.again)).ok);
    assert.equal(f.calls.length,1);
}
console.log('13 checkpoint scenarios passed. No duplicate dispatch.');
