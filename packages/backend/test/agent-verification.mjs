import assert from 'node:assert/strict';
import {verificationEvents} from '../dist/api/agent-verification.js';
import {libraryFixture,consumer,id} from './knowledge-fixture.mjs';
import {member} from './intelligence-fixture.mjs';
import {publishCase} from './discovery-cases.mjs';

const f=await libraryFixture();
try {
    const {reader}=await publishCase(f,'operation','original',['Final checks','','Check revision']);
    const card=await reader.card(consumer,'browser');
    const signal=new AbortController().signal;
    const person=member('advisor','write');
    const db=new Map();
    const rule={id:'stored',source:'archive',authority:'application',version:3,trigger:'event',
        condition:'record.version == record.target',harmIf:'record.lost == true'};
    let active=person,ready=false,next=null;
    const plan={task:'completion',run:id(),revision:1,destination:'browser',scenario:'a'.repeat(64),
        resolve:async()=>active,correlation:'job-42',policy:{actionSource:'worker',actionAuthority:'tool',precondition:'record.ready',rules:[rule]},
        before:async()=>({ready}),evidence:async key=>db.get(key)??null,find:async()=>next};
    const changed=(patch,extra={})=>reader.verification({...plan,...extra,policy:{...plan.policy,rules:[{...rule,...patch}]}});
    for(const patch of [{condition:'user.id'},{condition:'true'},{condition:'record.?'},{custom:'void'},
        {condition:undefined,custom:'unknown'},{waitMs:10},{trigger:'scheduled',waitMs:3,deadlineMs:2},
        {authority:'feedback'},{authority:'assistant'},{trigger:'arbitrary'}])assert.equal(await changed(patch),null);
    assert.equal(await reader.verification({...plan,policy:{...plan.policy,rules:[rule,rule]}}),null);
    const v=await reader.verification(plan);
    assert(v);
    assert.equal(await v.beforeAction(),null);
    assert(await v.prepare(card,signal));
    assert.equal(await v.beforeAction(),null);
    ready=true;
    const key=await v.beforeAction();
    assert(key?.ticket);
    const save=props=>{
        const row={...key,id:id(),time:Date.now(),...props};
        db.set(row.id,row);
        return row.id;
    };
    const action={kind:'applied',authority:'tool',source:'worker',record:{ready:true},decision:'write'};
    const applied=save(action);
    const observe=op=>v.observe({rule:'stored',id:op});
    assert.equal(await observe(applied),'denied');
    for(const patch of [{source:'other'},{authority:'application'},{record:{ready:false}},{authority:'feedback'}])
        assert.equal(await v.applied(save({...action,...patch})),'denied');
    assert.equal(await v.applied(applied),'accepted');
    assert.equal(await v.applied(applied),'accepted');
    assert.equal(await v.beforeAction(),null);
    assert.equal(await v.check('stored'),'pending');
    assert.equal((await v.read())[0].state,'pending');
    const valid={kind:'observation',rule:'stored',version:3,authority:'application',source:'archive',
        record:{version:2,target:2,lost:false},previous:applied,reason:'readback'};
    for(const patch of [{rule:'other'},{version:2},{authority:'tool'},{authority:'feedback'},{source:'outside'},
        {source:'assistant'},{correlation:'job-43'},{ticket:'0'.repeat(64)},{extra:true},{time:1},
        {record:{version:2,target:2}},{record:{target:2,lost:false}},{record:{version:null,target:2,lost:false}}])
        assert.equal(await observe(save({...valid,...patch})),'denied',JSON.stringify(patch));
    assert.equal(await observe(save({...valid,previous:id()})),'conflict');
    const real=save(valid);
    assert.equal(await v.observe({id:real,rule:'stored',result:'successful'}),'denied');
    assert.equal(await v.applied(real),'denied');
    const pending=[];
    const event={type:'completed',workflowId:'upload',executionId:'42'};
    const bus=verificationEvents(v,{...event,rule:'stored'},p=>pending.push(p));
    for(const patch of [{type:'started'},{workflowId:'wrong'},{executionId:'other'}])bus.emit({...event,...patch});
    assert.equal(pending.length,0);
    bus.emit({...event,data:db.get(real)});
    assert.equal(await pending.shift(),'pending');
    next=real;
    bus.emit(event);
    assert.equal(await pending.shift(),'accepted');
    assert.equal(await observe(real),'accepted');
    const [ok]=await v.read();
    assert.equal(ok.state,'verified');
    assert.equal(ok.trace.receipts.length,2);
    assert(!JSON.stringify(ok).includes(key.ticket));
    assert(!JSON.stringify(ok).includes(plan.correlation));
    assert.equal(await v.applied(real),'denied');
    const fresh=await f.host.knowledge(f.policy('operation',consumer));
    const restart=await fresh.verification(plan);
    assert.deepEqual(await restart.read(),[ok]);
    for(const other of [await changed({version:4}),await changed({condition:'record.version == 2'}),
        await changed({},{correlation:'different'}),await changed({},{resolve:async()=>member('advisor','write',{...person.scope,record:'xy2'})})])
        assert.equal(await other.read(),null);
    const changedRecord=db.get(real).record;
    db.get(real).record={...changedRecord,unrelated:true};
    assert.equal(await v.read(),null);
    db.get(real).record=changedRecord;
    const correction=save({...valid,record:{...changedRecord,lost:true},previous:real,reason:'removed'});
    assert.equal(await restart.observe({id:correction,rule:'stored'}),'accepted');
    assert.equal((await v.read())[0].state,'harm');
    assert.equal(await observe(save({...valid,previous:real})),'conflict');
    active=null;
    assert.equal(await v.check('stored'),'denied');
    assert.equal(await restart.read(),null);
    active=person;
    assert.equal(await v.read(),null);
    const queued=await changed({trigger:'scheduled',waitMs:60000},{run:id()});
    assert(await queued.prepare(card,signal));
    const scheduled=await queued.beforeAction();
    const anchor=save({...action,...scheduled});
    assert.equal(await queued.applied(anchor),'accepted');
    next=save({...valid,previous:anchor,...scheduled});
    assert.equal(await queued.check('stored'),'pending');
    assert.equal(await queued.observe({id:next,rule:'stored'}),'denied');
    assert((await queued.read())[0].dueAt>Date.now());
    // A valid grant for the same local record ID in another workspace
    // must not make this action visible, even with the same run and correlation.
    const east=member('advisor','write',{...person.scope,workspace:'east'});
    assert.equal(await changed({},{resolve:async()=>east}),null);
    const alternate=member('advisor','write',{...person.scope,record:'alternate'});
    const other=await changed({},{resolve:async()=>alternate});
    assert(await other.prepare(card,signal));
    const otherKey=await other.beforeAction();
    assert.notEqual(otherKey.ticket,key.ticket);
    assert.equal(await other.applied(applied),'denied');
    assert.equal(await other.applied(save({...action,...otherKey})),'accepted');
    assert.equal(await other.observe({rule:'stored',id:real}),'denied');
    const later=await changed({trigger:'scheduled',waitMs:0},{run:id()});
    assert(await later.prepare(card,signal));
    const laterKey=await later.beforeAction();
    const start=save({...action,...laterKey});
    assert.equal(await later.applied(start),'accepted');
    next=save({...valid,...laterKey,previous:start});
    assert.deepEqual(await later.scheduled(),[{rule:'stored',result:'accepted'}]);
    assert.equal((await later.read())[0].state,'verified');
    assert.deepEqual(await queued.scheduled(),[]);
    // Revoke during evidence lookup. No stale write on the second connection.
    let live=person;
    const race={...plan,run:id(),resolve:async()=>live,evidence:async op=>{
        const row=db.get(op);
        if(row?.kind==='observation')live=null;
        return row;
    }};
    const handle=await reader.verification(race);
    assert(await handle.prepare(card,signal));
    const bound=await handle.beforeAction();
    const first=save({...action,...bound});
    assert.equal(await handle.applied(first),'accepted');
    assert.notEqual(await handle.observe({rule:'stored',id:save({...valid,...bound,previous:first})}),'accepted');
    const reopened=await fresh.verification({...race,resolve:async()=>person,evidence:plan.evidence});
    assert.equal((await reopened.read())[0].state,'pending');
    // Retrying a partial action after an interruption completes the other
    // rules with the same evidence. Two unrelated successes cannot be joined.
    let failed=false;
    const multi={...plan,run:id(),policy:{...plan.policy,rules:[rule,{...rule,id:'independent'}]},
        evidence:async op=>{if(failed)return null;return db.get(op);}};
    const both=await fresh.verification(multi);
    assert(await both.prepare(card,signal));
    const multiKey=await both.beforeAction();
    const common=save({...action,...multiKey});
    let reads=0;
    const interrupted=await fresh.verification({...multi,evidence:async op=>{
        if(++reads>2)failed=true;
        return multi.evidence(op);
    }});
    assert.notEqual(await interrupted.applied(common),'accepted');
    failed=false;
    assert.equal(await both.read(),null);
    assert.equal(await both.applied(common),'accepted');
    assert.deepEqual((await both.read()).map(row=>row.state),['pending','pending']);
    console.log('Verification lifecycle and isolation passed');
} finally {await f.db.dispose();}
