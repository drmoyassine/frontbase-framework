import assert from 'node:assert/strict';
import {setup,user,staff,member,make} from './intelligence-fixture.mjs';
const {db,host,other,writer,reader,create}=await setup();
const fields=[{field:'budget',kind:'fact'},{field:'city',kind:'preference'},
    {field:'admit',kind:'decision'},{field:'goal',kind:'goal'}];
const plan={tasks:['call','account'],fields};
const signal=AbortSignal.timeout(180000);
try{
    const profile=reader.intelligence(plan);
    const admin=writer.intelligence(plan);
    const ref=profile.reference('budget');
    const old=profile.reference('budget',150);
    const oldCity=profile.reference('city');
    const get=(r=ref)=>r.read(staff,'browser',signal);
    const put=async(task,e)=>assert.equal(await writer.episodes.capture(task,e),'accepted');
    const a=make(1,'user','budget','GBP 20000',100);
    const b=make(2,'user','budget','GBP 24000',180,{validFrom:200});
    const city=make(3,'user','city','York',160);
    const guess=make(1,'proposal','city','Oslo',220);
    await put('call',a);
    await put('account',guess);
    assert.equal((await get()).text,a.text);
    assert.equal((await profile.lookup('city')).status,'unknown');
    assert.equal((await profile.history('city'))[0].status,'proposed');
    assert.equal(await get(oldCity),null);
    assert.equal(await reader.episodes.reference('account','city').read(staff,'browser',signal),null);
    assert((await profile.summary()).includes('20000'));
    await put('call',city);
    assert.equal(await get(),null,'missing correction');
    assert.equal(await profile.summary(),null);
    await put('call',b);
    assert.equal((await get()).text,b.text);
    assert.equal((await get(old)).text,a.text);
    assert.equal((await get(oldCity)).text,city.text);
    const [former,current]=await profile.history('budget');
    assert.equal(former.validUntil,200);
    assert.equal(former.status,'superseded');
    assert.equal(current.eventTime,180);
    assert.equal(current.validFrom,200);
    assert.equal(current.basis,'explicit');
    assert.equal(current.status,'current');
    assert(current.recordedAt>1700000000000);
    assert.deepEqual(current.replaces,[{task:'call',id:a.id}]);
    assert.equal(current.author,(await reader.episodes.source('call',b.id)).author);
    assert.equal((await profile.lookup('budget',200)).entry.source.id,b.id);
    assert.equal((await profile.lookup('budget',199)).entry.source.id,a.id);
    assert.equal(await profile.lookup('undeclared'),null);
    assert.equal(await profile.lookup('budget',NaN),null);
    assert.equal(await profile.lookup('budget',Date.now()+600000),null);
    assert.equal(await writer.episodes.capture('call',make(4,'application','budget','invalid',5,{validUntil:5})),'denied');
    assert.equal(await writer.episodes.capture('call',make(4,'user','budget','untrusted',5,{authority:'verified'})),'denied');
    assert.throws(()=>reader.intelligence({...plan,tasks:['call','call']}));
    const crm=make(2,'application','budget','GBP 18500',210);
    await put('account',crm);
    assert.equal((await profile.lookup('budget')).status,'conflict');
    assert.equal(await get(),null);
    assert.equal(await profile.summary(),'city: "York"');
    const verified=make(3,'application','budget','GBP 24000',230);
    await put('account',verified);
    const resolved=await profile.lookup('budget');
    assert.equal(resolved.entry.basis,'observed');
    assert.equal(resolved.entry.source.id,verified.id);
    assert.equal((await profile.lookup('budget',215)).status,'conflict');
    assert.equal((await get()).text,verified.text);
    assert.deepEqual(await ref.read(staff,'docker',signal),{kind:'fact',text:verified.text});
    for(const recipient of [user,{...staff,agent:{...staff.agent,revision:'3'}},
        {...staff,scope:{...staff.scope,workspace:'other'}}])assert.equal(await ref.read(recipient,'browser',signal),null);
    assert.equal(await ref.read(staff,'remote',signal),null);
    await assert.rejects(ref.read(staff,'docker',AbortSignal.abort()),{name:'AbortError'});
    const outside=await other.open(async()=>member('staff','read',{...staff.scope,record:'xy2'}));
    assert.equal(await outside.intelligence(plan).summary(),null);
    assert.equal(await profile.forget('budget'),'denied');
    assert.equal(await admin.forget('unlisted'),'denied');
    await put('call',make(4,'user','goal','Complete application',240));
    await put('call',make(5,'user','admit','Accept offer',241));
    const summary=await profile.summary();
    for(const expected of ['GBP 24000','Complete application','Accept offer','York'])assert(summary.includes(expected));
    assert(!/Oslo|18500|20000/.test(summary));
    console.log('Activity, proposals, valid time, source authority, scoped projection and conflicts passed.');
    // Changing the first task after reading it must invalidate the whole profile.
    let armed=false,count=0;
    const changed=await host.open(async()=>{
        if(armed&&++count===3)await put('call',make(6,'user','goal','Find housing',245));
        return staff;
    });
    armed=true;
    assert.equal(await changed.intelligence(plan).summary(),null);
    assert((await profile.summary()).includes('Find housing'));
    let who=staff;
    const changing=await other.open(async()=>who);
    const later=changing.intelligence(plan);
    assert.equal((await later.lookup('city')).entry.text,'York');
    who=null;
    assert.equal(await later.summary(),null);
    assert.equal(await later.history('city'),null);
    assert.equal(await get(later.reference('city')),null);
    assert.equal(await admin.forget('budget'),'erased');
    assert.equal(await admin.forget('budget'),'erased');
    assert.equal(await get(),null);
    assert.equal(await get(old),null);
    assert.deepEqual(await profile.history('budget'),[]);
    assert.equal((await profile.lookup('budget')).status,'unknown');
    assert.equal(await reader.episodes.source('call',b.id),null);
    assert.equal(await reader.episodes.source('account',verified.id),null);
    assert.equal(await reader.episodes.reference('call','budget').read(staff,'browser',signal),null);
    assert(!(await profile.summary()).includes('GBP'));
    assert.equal((await get(oldCity)).text,'York');
    await put('call',a); // lost ACK after erase, must not restore it
    assert.equal(await writer.episodes.capture('call',make(7,'user','budget','Delayed',201)),'conflict');
    assert.equal(await get(),null);
    for(const event of [a,b,crm,verified]){
        const [row]=await db.db.query('SELECT encrypted_payload,encrypted_embedding FROM offline_changes WHERE op=?',[event.id]);
        assert.equal(row.encrypted_payload,null);
        assert.equal(row.encrypted_embedding,null);
    }
    const again=await other.open(async()=>staff);
    assert.equal(await again.intelligence(plan).summary(),await profile.summary());
    assert.equal((await again.intelligence(plan).lookup('budget',150)).status,'unknown');
    console.log('Erasure, rejection of stale edits, receipt retry, reopen and live revocation passed.');

    // Lose the connection after the retirement was committed but before
    // deleting the bodies. Hide immediately and finish cleanup on retry.
    const batch='long-task';
    const many=Array.from({length:18},(_,i)=>make(i+1,'application','city','Place '+i,40+i));
    for(const event of many)await put(batch,event);
    const enrolled={tasks:[batch],fields};
    let fail=false;
    const runner={
        query:(...args)=>db.db.query(...args),
        exec:async(...args)=>{
            if(fail&&args[0].includes('UPDATE offline_changes SET encrypted_payload=NULL')){
                fail=false;
                throw Error('Interrupted after receipt');
            }
            return db.db.exec(...args);
        },
    };
    const unstable=await (await create(runner)).open(async()=>user);
    const live=reader.intelligence(enrolled);
    const before=live.reference('city');
    assert.equal((await get(before)).text,'Place 17');
    fail=true;
    assert.equal(await unstable.intelligence(enrolled).forget('city'),'retry');
    assert.equal(fail,false);
    assert.equal(await get(before),null);
    assert.equal(await reader.episodes.source(batch,many[17].id),null);
    assert.deepEqual(await live.history('city'),[]);
    assert.equal(await writer.intelligence(enrolled).forget('city'),'erased');
    assert.equal(await live.summary(),'');
    const leftovers=await db.db.query('SELECT op FROM offline_changes WHERE encrypted_payload IS NOT NULL',[]);
    assert(!leftovers.some(row=>many.some(event=>event.id===row.op)));
    console.log('Interrupted erasure, multi-page cleanup and saved reference invalidation passed.');

    // Older event-only references must not bypass a validity interval.
    const expired=make(1,'application','admit','Expired offer',10,{validUntil:100});
    await put('offer',expired);
    const dated=reader.intelligence({tasks:['offer'],fields});
    assert.equal((await dated.lookup('admit',99)).entry.text,expired.text);
    assert.equal((await dated.lookup('admit',100)).status,'unknown');
    assert.equal(await dated.summary(),'');
    const raw=reader.episodes.reference('offer','admit');
    assert.equal(await get(raw),null,'Expired information leaked through the older reference');
    await put('offer',make(2,'application','admit','Live offer',110,{validFrom:110}));
    assert.equal((await get(raw)).text,'Live offer');
    await put('offer',make(3,'application','admit','Future offer',120,{validFrom:Date.now()+600000}));
    assert.equal(await get(raw),null);
    assert.equal((await dated.lookup('admit')).entry.text,'Live offer');
    console.log('Expired decisions blocked through both intelligence and event references.');
}finally{await db.dispose();}
