import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {createClarifier}=await import(pathToFileURL(process.env.CLARIFIER??resolve('packages/agent/src/control-plane/clarification.ts')));
const scope={workspace:'test',session:'login',user:'usr',agent:'a',revision:'r1',chat:'c',permissions:'v'};
const host={scope,choices:['north','south','east'],operations:[
    {key:'inspect',fields:['cost','stock'],write:false},{key:'edit',fields:['label'],write:true},
]};
const begin={kind:'begin',key:'inspect',field:'cost'};
const reply={kind:'answer',ids:['south']};
const ask=(c,input=begin)=>c.step(host,1,input,0,30);
const controller=()=>new AbortController();
const run=(c,receipt,fn,source=()=>host,abort=controller())=>c.read(receipt,source,()=>4,abort.signal,fn);
const again=(c,n,input=reply,src=host)=>c.step(src,n,input,3,30);

test('a target alone cannot select a field or an action',()=>{
    const c=createClarifier();
    assert.equal(ask(c,reply).kind,'orphan');
    assert.equal(again(c,2,{kind:'begin',key:'inspect'}).need,'target');
    assert.equal(again(c,3).need,'field');
    assert.equal(again(c,4,{...reply,ids:['north'],correct:true}).need,'field');
    assert.deepEqual(again(c,5,{kind:'answer',field:'stock'}),{kind:'read',key:'inspect',field:'stock',id:'north',sequence:5});
});
test('ambiguity preserves the displayed subset and ordering',()=>{
    const c=createClarifier(),choice=ask(c,{...begin,ids:['east','north']});
    assert.equal(choice.need,'choose');
    choice.ids.reverse();
    assert.deepEqual(again(c,2,{kind:'uncertain'}).ids,['east','north']);
    assert.equal(again(c,3).kind,'stop');
    assert.equal(again(c,4).kind,'orphan');
});
test('scope is a compound identity, with no reuse after a change or switch back',()=>{
    for(const k of Object.keys(scope)){
        const c=createClarifier();
        ask(c);
        assert.deepEqual(again(c,2,reply,{...host,scope:{...scope,[k]:'different'}}),{kind:'stop'});
        assert.equal(again(c,3).kind,'orphan');
    }
});
test('changed grant, ordering, duplicate entries and empty identity fail closed',()=>{
    for(const changed of [
        {operations:[]},{operations:host.operations.slice(1)},{operations:host.operations.concat(host.operations)},
        {operations:[{key:'inspect',write:true,fields:['cost']}]},{scope:{...scope,user:''}},
        {choices:host.choices.toReversed()},{choices:['north','north']},{choices:['north']},
    ]){
        const c=createClarifier();ask(c);
        assert.equal(again(c,2,reply,{...host,...changed}).kind,'stop');
    }
});
test('frozen target, validated field and single-use ticket before asynchronous dispatch',async()=>{
    const c=createClarifier();ask(c);
    const receipt=again(c,2);
    assert(Object.isFrozen(receipt));
    assert.equal(again(c,2).kind,'duplicate');
    let calls=0;
    const send=async(id,field)=>{calls++;return [id,field]};
    assert.equal(await run(c,{...receipt},send),undefined);
    assert.deepEqual(await Promise.all([run(c,receipt,send),run(c,receipt,send)]),[['south','cost'],undefined]);
    assert.equal(calls,1);
});
test('correction, cancellation, abort, timeout or revoked authorization during read suppress disclosure',async()=>{
    for(const change of ['correct','cancel','abort','expired','revoke']){
        let active=host,now=3;
        const c=createClarifier(),a=controller();
        ask(c);
        const out=await c.read(again(c,2),()=>active,()=>now,a.signal,async()=>{
            if(change==='correct')assert.equal(again(c,3,{...reply,ids:['north'],correct:true}).id,'north');
            if(change==='cancel')again(c,3,{kind:'cancel'});
            if(change==='abort')a.abort();
            if(change==='expired')now=30;
            if(change==='revoke')active={...host,operations:[]};
            return 'stale';
        });
        assert.equal(out,undefined);
    }
});
test('failed reads cannot be dispatched a second time',async()=>{
    const c=createClarifier();ask(c);
    const r=again(c,2);
    await assert.rejects(run(c,r,async()=>{throw Error('offline')}));
    assert.equal(await run(c,r,async()=>42),undefined);
    assert.equal(again(c,3).kind,'orphan');
});
test('resume requires the trusted counter, exact scope and absolute expiry',()=>{
    const c=createClarifier();ask(c);
    const checkpoint=JSON.parse(JSON.stringify(c.checkpoint()));
    assert.equal(again(createClarifier(1,checkpoint),2).id,'south');
    assert.equal(again(createClarifier(2,checkpoint),3).kind,'orphan');
    assert.equal(again(createClarifier(1,checkpoint),1).kind,'duplicate');
    assert.equal(again(createClarifier(1,checkpoint),2,reply,{...host,scope:{...scope,session:'next'}}).kind,'stop');
    assert.equal(again(c,2,{kind:'uncertain'}).need,'target');
    assert.equal(c.step(host,3,reply,30,30).kind,'stop');
    assert.equal(again(createClarifier(1,checkpoint),3).kind,'stop');
});
test('restored state cannot restore an outstanding read ticket',async()=>{
    const c=createClarifier();ask(c);
    const receipt=again(c,2);
    const clone=createClarifier(2,c.checkpoint());
    assert.equal(await run(clone,receipt,async()=>42),undefined);
    assert.equal(again(clone,2).kind,'duplicate');
});
test('a write is only a proposal, even after approval language or target changes',async()=>{
    const c=createClarifier();
    ask(c,{kind:'begin',key:'edit',field:'label'});
    assert.equal(again(c,2).need,'value');
    const first=again(c,3,{kind:'answer',value:'next'});
    assert.equal(first.kind,'review');
    assert.equal(await run(c,first,async()=>42),undefined);
    const corrected=again(c,4,{kind:'answer',ids:['east'],correct:true});
    assert.deepEqual(corrected,{kind:'review',id:'east',key:'edit',field:'label',value:'next'});
    assert.equal(again(c,5,{kind:'uncertain'}).kind,'orphan');
});
test('an earlier task never survives a topic change',()=>{
    const c=createClarifier();ask(c);
    assert.equal(again(c,2,{kind:'replace'}).kind,'pass');
    assert.equal(again(c,3).kind,'orphan');
});
test('reject ungranted operations, references, payloads and malformed input',()=>{
    for(const patch of [{key:'other'},{ids:['south','south']},{ids:['undeclared']},{field:'__proto__'},{value:'overwrite'}])
        assert.equal(ask(createClarifier(),{...begin,...patch}).kind,'stop');
    assert.throws(()=>createClarifier(-1));
});
