import assert from 'node:assert/strict';
import {compareGuidance} from '@frontbase/agent/control-plane';
import {libraryFixture,consumer,admin,id} from './knowledge-fixture.mjs';
import {member} from './intelligence-fixture.mjs';
import {lookup,publishCase,stream} from './discovery-cases.mjs';

const f=await libraryFixture();
try{
    const one=await publishCase(f,'cost','original',['Annual budget','','Check tuition']);
    const alt=await publishCase(f,'fees','other',['Application fees','','Check deposit']);
    const card=await one.reader.card(consumer,'browser');
    const signal=new AbortController().signal;
    const person=member('advisor','write');
    const evidence=new Map();
    let active=person;
    const plan={task:'compare',run:id(),revision:1,destination:'browser',scenario:'a'.repeat(64),expected:'yes',
        resolve:async()=>active,verify:async key=>evidence.get(key)??null};
    const run=await one.reader.learning(plan);
    assert(run);
    const mock=(trial,fields)=>{
        const event={id:id(),source:'application',trial,verifier:'ledger',time:Date.now(),...fields};
        evidence.set(event.id,event);
        return event;
    };
    const apply={kind:'applied',decision:'yes'};
    const result={kind:'outcome',result:'yes',harm:false,reason:'confirmed'};
    assert.equal(await run.read(),null);
    assert.equal(await run.record(id()),'denied');
    assert.equal(await run.prepare(await alt.reader.card(consumer,'browser'),signal),false);
    assert.equal(await run.prepare({...card,stamp:'0'.repeat(64)},signal),false);
    assert.equal(await run.prepare(card,AbortSignal.abort()),false);
    const ask=async(prepare)=>{
        let sent=0;
        await lookup({catalog:async()=>[card],recipient:consumer,destination:'browser',skills:[],prepare},
            'What is the annual budget?',async()=>{sent++;return stream();});
        return sent;
    };
    assert.equal(await ask(async()=>false),0);
    assert.equal(await ask(run.prepare),1);
    const picked=await run.read();
    assert.equal(picked.status,'prepared');
    assert.equal(picked.receipts.length,0);
    assert.equal(await run.prepare(card,signal),true);
    assert.equal(await run.record(mock(picked.trial,{...result,previous:plan.run}).id),'conflict');
    const wrong=mock('0'.repeat(64),apply);
    assert.equal(await run.record(wrong.id),'denied');
    for(const patch of [{source:'assistant'},{id:'invalid'},{time:1},{time:Date.now()+60000},{raw:'PII'},{kind:'proposal'}]){
        const entry=mock(picked.trial,{...apply,...patch});
        assert.equal(await run.record(entry.id),'denied');
    }
    const applied=mock(picked.trial,apply);
    assert.equal(await run.record(applied.id),'accepted');
    assert.equal(await run.record(applied.id),'accepted');
    assert.equal((await run.read()).status,'unknown');
    assert.equal(await run.record(mock(picked.trial,apply).id),'conflict');
    const first=mock(picked.trial,{...result,previous:applied.id,source:'tool'});
    assert.equal(await run.record(first.id),'accepted');
    assert.equal((await run.read()).status,'passed');
    const corrected=mock(picked.trial,{...result,previous:first.id,result:'no',harm:true,reason:'missingRent'});
    const rival=mock(picked.trial,{...result,previous:first.id,reason:'late'});
    assert.equal(await run.record(corrected.id),'accepted');
    assert.equal(await run.record(rival.id),'conflict');
    assert.equal(await run.record(first.id),'accepted');
    const after=await run.read();
    assert.equal(after.status,'harm');
    assert.equal(after.receipts.length,3);
    const fresh=await f.host.knowledge(f.policy('cost',consumer));
    assert.deepEqual(await (await fresh.learning(plan)).read(),after);
    assert.equal(await (await fresh.learning({...plan,expected:'no'})).read(),null);
    assert.equal(await (await fresh.learning({...plan,task:'unrelated'})).prepare(card,signal),false);
    const unrelated=member('advisor','write',{...person.scope,record:'xy2'});
    const other=await fresh.learning({...plan,resolve:async()=>unrelated});
    assert.equal(await other.read(),null);
    assert.equal(await other.prepare(card,signal),true);
    assert.equal(await other.record(applied.id),'denied');
    for(const current of [member('stranger','write'),member('advisor','write',{...person.scope,workspace:'east'}),
        member('advisor','write',{...person.scope,tenant:'other'}),admin,null]){
        assert.equal(await fresh.learning({...plan,resolve:async()=>current}),null);
    }
    const ro=await fresh.learning({...plan,resolve:async()=>member('advisor')});
    assert.equal(await ro.prepare(card,signal),false);
    assert.equal(await ro.record(first.id),'denied');
    const missing={...person,agentGrant:null};
    active=missing;
    assert.equal(await run.read(),null);
    active=person;
    assert.equal(await run.read(),null);
    applied.decision='forged';
    assert.equal(await (await fresh.learning(plan)).read(),null);
    applied.decision='yes';
    const pending=await fresh.learning({...plan,run:id()});
    assert.equal(await pending.prepare(card,signal),true);
    const pendingTrial=(await pending.read()).trial;
    const old=await fresh.learning(plan);
    const newer=await publishCase(f,'cost','updated',['Annual budget','','Check total cost']);
    assert.equal(await pending.record(mock(pendingTrial,apply).id),'denied');
    assert.equal(await pending.prepare(card,signal),false);
    const delayed=mock(picked.trial,{...result,previous:corrected.id});
    assert.equal(await old.record(delayed.id),'accepted');
    const before=await old.read();
    assert.equal(before.status,'passed');
    // Retained history allows late checks. A reader still cannot publish.
    assert.equal(await fresh.decide({action:'rollback',revision:1,version:4,op:id()}),'denied');
    // A correction can arrive while a verifier is awaiting an external check.
    const late=mock(picked.trial,{...result,previous:delayed.id,result:'no',reason:'correction'});
    let injected=false;
    const race=await fresh.learning({...plan,verify:async key=>{
        if(key===delayed.id&&!injected){
            injected=true;
            assert.equal(await old.record(late.id),'accepted');
        }
        return evidence.get(key);
    }});
    assert.equal(await race.read(),null,'A raced read must not return a stale success');
    assert.equal((await old.read()).status,'failed');
    const restore=mock(picked.trial,{...result,previous:late.id});
    assert.equal(await old.record(restore.id),'accepted');
    assert.equal((await old.read()).status,'passed');
    const next=await fresh.learning({...plan,run:id(),revision:2});
    assert.equal(await next.prepare(await fresh.card(consumer,'browser'),signal),true);
    const ready=await next.read();
    const compare=(after,prior=before)=>compareGuidance({baseline:1,candidate:2,tasks:['compare'],pairs:[{before:prior,after}]});
    assert.equal(compare(ready).recommendation,'incomplete');
    for(const change of [{task:'other'},{expected:'no'},{scenario:'b'.repeat(64)},{cohort:'different'},{revision:1},
        {run:before.run},{topic:'other'}])assert.equal(compare({...ready,...change}),null);
    const a=mock(ready.trial,apply);
    assert.equal(await next.record(a.id),'accepted');
    const o=mock(ready.trial,{...result,previous:a.id,harm:true,reason:'badQuote'});
    assert.equal(await next.record(o.id),'accepted');
    const bad=await next.read();
    assert.equal(compare(bad).recommendation,'rollback');
    assert.equal(compare(bad).regressions,1);
    assert.equal(compare(bad).harms,1);
    assert.equal(compare(bad).reflection[0].reason,'badQuote');
    const policy={topic:'cost',tasks:['compare'],appliesWhen:'Annual budget',exceptions:[],requires:[],
        outcomeField:'cause',outcomes:[{code:'badQuote',advice:{kind:'knowledge',stance:'require',guidance:'Check rent'}}]};
    const op=id();
    assert.equal(await next.propose(op,policy),'denied'); // No independent evidence yet.
    const author=await f.host.open(async()=>person);
    const event={id:o.id,kind:'application',order:1,time:o.time,text:o.reason,field:'cause'};
    assert.equal(await author.episodes.capture('compare',event),'accepted');
    assert.equal(await next.propose(op,policy),'denied'); // incomplete
    assert.equal(await author.episodes.capture('compare',{id:id(),kind:'finish',order:2,time:Date.now(),text:'Closed'}),'accepted');
    assert.equal(await next.propose(op,{...policy,topic:'other'}),'denied');
    assert.equal(await next.propose(op,policy),'saved');
    assert.equal(await next.propose(op,policy),'duplicate');
    const sheet=await author.proposals(policy).inspect();
    assert.equal(sheet.drafts.length,1);
    assert.equal(sheet.drafts[0].status,'draft');
    assert.equal(sheet.drafts[0].origin,'rule');
    assert.equal(sheet.evidence[0].sources[0].id,o.id);
    assert.equal((await fresh.current('browser')).revision,2);
    // Same words, same case, different observation. A stale draft basis
    // cannot be used to create a fresh proposal from the earlier receipt.
    assert.equal(await author.episodes.capture('compare',{...event,id:id(),order:3,time:Date.now()}),'accepted');
    assert.equal(await author.episodes.capture('compare',{id:id(),kind:'finish',order:4,time:Date.now(),text:'Closed'}),'accepted');
    assert.equal((await author.proposals(policy).inspect()).drafts.length,0);
    assert.equal(await next.propose(id(),policy),'denied');
    author.close();
    const action=await newer.editor.history();
    assert.equal(await newer.editor.decide({action:'rollback',version:action.version,op:id(),revision:1}),'saved');
    assert.equal((await fresh.current('browser')).restoredFrom,1);
    assert.equal((await fresh.current('browser')).revision,3);
    assert.equal((await next.read()).status,'harm');
    f.sources.delete('updated');
    assert.equal(await next.read(),null);
    assert.equal((await old.read()).status,'passed');
    evidence.delete(first.id);
    assert.equal(await old.read(),null);
    const rows=await f.db.db.query('SELECT encrypted_payload FROM offline_changes',[]);
    assert(!JSON.stringify(rows).includes('missingRent'));
    console.log('Learning lifecycle passed', {rows:rows.length});
}finally{await f.db.dispose();}
