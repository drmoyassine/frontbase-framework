import assert from 'node:assert/strict';
import {libraryFixture,consumer,target,id,approval,publish} from './knowledge-fixture.mjs';
import {member,user} from './intelligence-fixture.mjs';
import {publishCase} from './discovery-cases.mjs';

// Same database, user, agent, case, topic, task, run, event IDs and version.
// Both workspaces have legitimate grants and independent evidence resolvers.
const f=await libraryFixture();
try{
    const topic='handover',task='check';
    const west=await publishCase(f,topic,task,['Final inspection','','Check status']);
    const copyToEast=as=>member(as.actor.id,as.actorGrant.access,{...as.scope,workspace:'east'});
    const owner=copyToEast(user);
    const eastTarget={...target,workspace:'east'};
    const writer=await f.host.open(async()=>owner);
    for(const event of west.events)assert.equal(await writer.episodes.capture(task,event),'accepted');
    const book=writer.proposals(west.source.plan);
    const sheet=await book.inspect();
    const selection={...west.ref,basis:sheet.basis};
    assert.equal(await book.submit({op:selection.draft,basis:sheet.basis,origin:'manual',
        advice:sheet.suggestions[0]}),'saved');
    const origin={...west.source,nominated:selection,audience:eastTarget,author:async()=>owner,
        reviewer:async()=>member('director','read',owner.scope)};
    const eastLibrary=as=>f.host.knowledge(f.policy(topic,as,{origin:async()=>origin}));
    const editor=await eastLibrary(member('director','write',eastTarget));
    const decision=approval(selection,await editor.preview(selection));
    assert.equal(await editor.decide(decision),'saved');
    assert.equal(await editor.decide(publish(decision)),'saved');
    const eastConsumer=copyToEast(consumer);
    const east=await eastLibrary(eastConsumer);
    const run=id(),applied=id(),observation=id();
    const spec={task,run,scenario:'e'.repeat(64),revision:1,destination:'browser',correlation:'same',
        policy:{actionSource:'ledger',actionAuthority:'application',rules:[
            {id:'result',version:1,trigger:'event',source:'meter',authority:'tool',condition:'record.ok'}]}};
    async function setup(library,as,who){
        const records=new Map();
        const card=await library.card(as,'browser');
        const v=await library.verification({...spec,resolve:async()=>who,evidence:async key=>records.get(key)??null});
        assert(await v.prepare(card,new AbortController().signal));
        const key=await v.beforeAction();
        assert(key);
        return {v,records,key};
    }
    const person=member('advisor','write');
    const a=await setup(west.reader,consumer,person);
    const b=await setup(east,eastConsumer,copyToEast(person));
    assert.notEqual(a.key.ticket,b.key.ticket);
    const event={...a.key,id:applied,time:Date.now(),source:'ledger',authority:'application',
        kind:'applied',decision:'submit',record:{}};
    a.records.set(applied,event);
    b.records.set(applied,event);
    assert.equal(await a.v.applied(applied),'accepted');
    assert.equal(await b.v.applied(applied),'denied');
    b.records.set(applied,{...event,...b.key});
    assert.equal(await b.v.applied(applied),'accepted');
    const row={...a.key,id:observation,time:Date.now(),source:'meter',authority:'tool',kind:'observation',
        rule:'result',version:1,previous:applied,record:{ok:true},reason:'complete'};
    const hint={rule:'result',id:observation};
    a.records.set(observation,row);
    b.records.set(observation,row);
    assert.equal(await a.v.observe(hint),'accepted');
    assert.equal(await b.v.observe(hint),'denied');
    b.records.set(observation,{...row,...b.key,record:{ok:false}});
    assert.equal(await b.v.observe(hint),'accepted');
    assert.equal((await a.v.read())[0].state,'verified');
    assert.equal((await b.v.read())[0].state,'failed');
    a.records.clear();
    assert.equal(await a.v.read(),null);
    assert.equal((await b.v.read())[0].state,'failed');
    console.log('Same identifiers in two independently authorized workspaces passed');
}finally{await f.db.dispose();}
