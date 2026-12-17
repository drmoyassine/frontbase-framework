// Private proposal lifecycle. Synthetic data only, never a live knowledge library.
import assert from 'node:assert/strict';
import {setup, user, staff, member, make} from './intelligence-fixture.mjs';

const {db,host,other,writer,create} = await setup();
const task = 'cost';
const advice = {kind:'knowledge',stance:'require',guidance:'Include housing costs.'};
const rule = {
    tasks:[task],topic:'housing',appliesWhen:'Assessing annual costs',
    exceptions:['Housing included','Tuition only'],requires:[{field:'request',equals:'annual'}],
    outcomeField:'result',outcomes:[{code:'overrun',advice}],
};
const copy = await other.open(async()=>user);
const capture = async (event, key=task) =>
    assert.equal(await writer.episodes.capture(key,event),'accepted');
const book = writer.proposals(rule);
const app = (n,field,value,t=n)=>make(n,'application',field,value,t);
const finish = n=>make(n,'finish',null,'closed',n);
const request = app(1,'request','annual');
const result = app(2,'result','overrun');
const save = (sheet, origin='rule', data=advice)=>({basis:sheet.basis,op:crypto.randomUUID(),origin,advice:data});
try {
    await capture(result);
    assert.equal(await book.inspect(), null);
    await capture(request);
    assert.equal(await book.inspect(), null);
    await capture(finish(3));
    const sheet = await book.inspect();
    assert(sheet, "A complete, verified episode must support a proposal");
    assert.deepEqual(sheet.suggestions,[advice]);
    assert.deepEqual(sheet.evidence[0].sources.map(s=>s.id),[request.id,result.id]);
    assert.deepEqual(sheet.exceptions,rule.exceptions);
    const item = save(sheet);
    assert.equal(await book.submit(item),'saved');
    assert.equal(await copy.proposals(rule).submit(item),'duplicate');
    assert.equal(await book.submit({...item,origin:'manual'}),'conflict');
    assert.equal(await book.submit({...item,advice:{...advice,stance:'avoid'},origin:'manual'}),'conflict');
    assert.equal(await book.submit(save(sheet,'agent',{...advice,guidance:'  Include   housing costs. '})),'duplicate');
    assert.equal(await book.submit(save(sheet,'rule',{...advice,stance:'avoid'})),'denied');
    assert.equal(await book.submit({...save(sheet),status:'published'}),'denied');
    const opposite=save(sheet,'manual',{...advice,stance:'avoid'});
    assert.equal(await book.submit(opposite),'saved');
    const steps={kind:'skill',stance:'require',steps:['Check coverage','Compare costs']};
    assert.equal(await book.submit(save(sheet,'agent',{...steps,tool:'write'})),'denied');
    assert.equal(await book.submit(save(sheet,'agent',steps)),'saved');
    const restored=await copy.proposals(rule).inspect();
    assert.equal(restored.drafts.length,3);
    assert.deepEqual(restored.drafts[0].conflictsWith,[opposite.op]);
    assert(restored.drafts.every(d=>d.status==='draft'));
    assert.equal(await writer.summary(),'');
    assert.deepEqual(await writer.search('housing'),[]);
    assert.equal(await writer.get('drafts'),null);
    assert(!(await db.db.query('SELECT * FROM offline_changes')).some(row=>JSON.stringify(row).includes('housing')));
    for (const grant of [staff,member('client','read'),member('client','write',{...user.scope,workspace:'east'}),
        member('client','write',{...user.scope,record:'xy2'})]) {
        const session=await host.open(async()=>grant);
        const view=session.proposals(rule);
        if(grant.actor.id!==user.actor.id || grant.scope!==user.scope)assert.equal((await view.inspect())?.drafts.length??0,0);
        assert.equal(await view.submit(item),'denied');
    }
    const stale=await other.open(async()=>user);
    const changedPlan=stale.proposals({...rule,exceptions:['changed']});
    assert.equal(await changedPlan.submit(item),'denied');
    assert.equal((await changedPlan.inspect()).drafts.length,0);
    const shadow=writer.proposals(rule);
    const poison=await shadow.inspect();
    poison.suggestions[0].guidance='Poisoned';
    poison.exceptions[0]='Poisoned';
    assert.deepEqual(await shadow.inspect(),restored);
    console.log('Draft creation, collisions, typed contradictions, grants and persistence passed.');
    const otherTask='other';
    const both=writer.proposals({...rule,tasks:[task,otherTask]});
    await capture(app(1,'request','annual'),otherTask);
    await capture(app(2,'result','overrun'),otherTask);
    await capture(finish(3),otherTask);
    const combined=await both.inspect();
    assert.equal(combined.evidence.length,2);
    assert.equal(combined.suggestions.length,1);
    // Two complete episodes can give opposing advice. Preserve both source
    // links, even when the same source ID appears in different tasks.
    const counter='counter';
    for(const event of [request,{...result,text:'included'},finish(3)])await capture(event,counter);
    const opposed={...advice,stance:'avoid'};
    const mixed=writer.proposals({...rule,tasks:[counter,task,otherTask],
        outcomes:[...rule.outcomes,{code:'included',advice:opposed}]});
    const pair=await mixed.inspect();
    assert.equal(pair.suggestions.length,2);
    assert.equal(pair.conflict,true);
    for(const proof of pair.evidence){
        assert.deepEqual(pair.suggestions[proof.suggestion],proof.task===counter?opposed:advice);
    }
    assert.equal(await mixed.submit(save(pair)),'saved');
    const linked=(await mixed.inspect()).drafts[0];
    assert.deepEqual(linked.matchingTasks,[task,otherTask]);
    assert.deepEqual(linked.opposingTasks,[counter]);
    assert.equal(await mixed.submit(save(pair,'agent',steps)),'saved');
    assert.deepEqual((await mixed.inspect()).drafts[1].matchingTasks,[]);
    await capture(app(4,'request','tuition'),otherTask);
    await capture(finish(5),otherTask);
    assert.equal(await both.inspect(),null);
    assert.equal(await both.submit(save(combined)),'denied');
    await capture(app(4,'result','overrun'));
    await capture(finish(5));
    assert.equal(await book.submit(item),'denied');
    assert.equal((await book.inspect()).drafts.length,0);
    assert.equal(await writer.intelligence({tasks:[task],fields:[{field:'result',kind:'fact'}]}).forget('result'),'erased');
    assert.equal(await book.inspect(),null);
    assert.equal(await book.submit(item),'denied');
    console.log('Repeated evidence, exceptions, correction, replacement and erasure passed.');
    const full = 'capacity';
    for (const event of [request,result,finish(3)]) await capture(event,full);
    const own = writer.proposals({...rule,tasks:[full]});
    const available = await own.inspect();
    const newIdea = i => save(available,'manual',{...advice,guidance:'Check rate '+i});
    const alt=copy.proposals({...rule,tasks:[full]});
    assert.deepEqual(await Promise.all([own.submit(newIdea(0)),alt.submit(newIdea(1))]),['saved','saved']);
    for (let n=2; n<16; n++) assert.equal(await own.submit(newIdea(n)),'saved');
    assert.equal(await own.submit(newIdea(16)),'full');
    assert.equal(await own.submit(newIdea(15)),'duplicate');
    assert.equal((await own.inspect()).drafts.length,16);
    let current=user;
    const live = await other.open(async()=>current);
    const revoked=live.proposals({...rule,tasks:[full]});
    assert.equal((await revoked.inspect()).drafts.length,16);
    current=null;
    assert.equal(await revoked.inspect(),null);
    assert.equal(await revoked.submit(newIdea(14)),'denied');
    current=user;
    assert.equal(await revoked.inspect(),null);
    const readonly=await host.open(async()=>member('client','read'));
    assert.equal(await readonly.proposals({...rule,tasks:[full]}).submit(newIdea(2)),'denied');
    const readOnlyAgent=await other.open(async()=>({...user,agent:{...user.agent,revision:'3'},
        agentGrant:{...user.agentGrant,agent:{...user.agent,revision:'3'}}}));
    assert.equal((await readOnlyAgent.proposals({...rule,tasks:[full]}).inspect()).drafts.length,0);
    console.log('Concurrent submissions, bounded drafts, replay, publication change and revocation passed.');

    for(const [target,rows] of [
        ['unverified',[request,make(2,'user','result','overrun',2),make(3,'assistant',null,'ok',3,{replyTo:'replace',outcome:'ok'}),finish(4)]],
        ['guess',[request,make(2,'proposal','result','overrun',2),finish(3)]],
        ['expired',[request,{...result,validUntil:100},finish(3)]],
        ['futureclose',[request,result,{...finish(3),time:Date.now()+86400000}]],
        ['futureobs',[request,{...result,time:Date.now()+86400000,validFrom:2},finish(3)]],
    ]) {
        for (const row of rows) {
            if(row.replyTo==='replace')row.replyTo=rows[1].id;
            await capture(row,target);
        }
        assert.equal(await writer.proposals({...rule,tasks:[target]}).inspect(),null,target);
    }
    console.log('Unconfirmed, inferred, expired and future evidence withheld.');
    const changed='changed-during-read';
    for(const e of [request,result,finish(3)]) await capture(e,changed);
    const plan={...rule,tasks:[changed]};
    const stable=writer.proposals(plan);
    assert.equal(await stable.submit(save(await stable.inspect())),'saved');
    let armed=true;
    const interrupted = await create({
        exec:(...args)=>db.db.exec(...args),
        async query(sql,args) {
            const rows=await db.db.query(sql,args);
            if(armed && sql.includes('encrypted_payload,created_at') && rows.length===1) {
                armed=false;
                await capture(app(4,'result','cleared'),changed);
            }
            return rows;
        },
    });
    const handle=await interrupted.open(async()=>user);
    assert.equal(await handle.proposals(plan).inspect(),null);
    assert.equal(armed,false);
    console.log('Source changed during draft read, withheld stale draft.');
} finally { await db.dispose(); }
