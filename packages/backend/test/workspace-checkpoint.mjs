// Exercise the dispatch boundary without provider traffic or wall-clock sleeps.
import assert from 'node:assert/strict';
import {workspaceRun} from '../dist/api/routes/workspace-run.js';
import {advanceCheckpoint,workspaceTransferAllowed} from '../../agent/dist/control-plane/index.js';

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
for(const mutation of ['text','target','ownership','grant','revision','expired','cancel','valid']){
    const f=fixture(),send=f.ctx.dispatch;
    f.ctx.dispatch=async()=>{throw Error('lost before claim');};
    assert.equal((await f.run(f.start)).status,200);
    assert((await f.finish()).resumable);
    const raw=[...f.db.values()][0];
    assert(!raw.includes('Rose') && !raw.includes('Blue'));
    f.ctx.dispatch=send;
    if(mutation==='text')f.again.text+='!';
    if(mutation==='ownership')f.again.transfer=true;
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
        assert.equal(run.checkpoint.control,'destination');
        assert.deepEqual(run.checkpoint.pending,[1]);
        assert.throws(()=>advanceCheckpoint({...run.checkpoint,control:'caller'},1,'answered'));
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
    await f.run({...f.start,transfer:true});
    const done=await f.finish();
    assert.equal(done?.reply,mode==='success'?'ok':undefined);
    assert(!(await f.run({...f.again,transfer:true})).ok);
    assert.equal(f.calls.length,1);
}
assert(!workspaceTransferAllowed({recoveryModels:[docker,docker]},'recovery',[docker,docker]));
for(const n of [1,2])for(const stop of [false,true]){
    const f=fixture();
    const assigned=reviewers.slice(0,n).map(({id,revision})=>({id,revision}));
    const cmd={...f.start,reviewers:assigned,fields:['Left','Right'].slice(0,n)};
    assert(!(await f.run({...cmd,transfer:true})).ok);
    assert(!(await f.run({...cmd,reviewers:[assigned[0],assigned[0]]})).ok);
    assert(!(await f.run({...cmd,secrets:['never'],depth:2})).ok);
    let busy=false;
    f.ctx.dispatch=async(dest,message,attempt)=>{
        assert.equal(busy,false);busy=true;
        await attempt.beforeSend();
        assert.equal(attempt.review.maxOutputTokens,64/n);
        f.calls.push(message);
        busy=false;
        if(stop && f.calls.length===n)throw Error('partial failure');
        return reply(f.calls.length===1?'Rose':'Blue');
    };
    assert((await f.run(cmd)).ok);
    const result=await f.finish();
    assert.equal(result.checkpoint.goal,n===1?'consult':'collaborate');
    assert.equal(result.checkpoint.control,'caller');
    assert.equal(result.checkpoint.receipts.length,n);
    assert.deepEqual(result.checkpoint.pending,stop?[n]:[]);
    assert.deepEqual(result.checkpoint.receipts.map(r=>r.evidence),n===1?[1]:[1,2]);
    assert.equal(result.state,stop?'interrupted':'completed');
    assert.equal(result.reviews.some(r=>r.reply),!stop);
    assert(!result.resumable);
}
{
    const f=fixture();
    f.ctx.dispatch=async(dest,message,a)=>{
        await a.beforeSend();
        f.calls.push(dest);
        if(f.calls.length===1){a.refused();return new Response(null,{status:429});}
        return reply('accepted');
    };
    await f.run({...f.start,mode:'recovery',targets:[other,docker]});
    const result=await f.finish();
    assert.equal(result.checkpoint.goal,'escalate');
    assert.deepEqual(result.checkpoint.receipts.map(r=>r.status),['declined','answered']);
    assert.equal(result.reply,'accepted');
}
console.log('19 checkpoint scenarios passed. No duplicate dispatch or partial result.');
