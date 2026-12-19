import assert from 'node:assert/strict';
import {verificationEvents} from '../dist/api/agent-verification.js';
import {libraryFixture,consumer,id} from './knowledge-fixture.mjs';
import {member} from './intelligence-fixture.mjs';
import {publishCase} from './discovery-cases.mjs';

// Application-owned records and immutable snapshots. Read checks use a
// different connection from the writer on PostgreSQL.
const f=await libraryFixture();
try{
    const db=f.db.db,read=await f.db.reconnect();
    await db.exec('CREATE TABLE app_checks (ticket TEXT, correlation TEXT, event_id TEXT PRIMARY KEY, prior TEXT, effect TEXT, payload TEXT)');
    await db.exec('CREATE TABLE app_versions (ticket TEXT PRIMARY KEY, revision INTEGER, body TEXT)');
    async function save(key,data){
        const event={id:id(),time:Date.now(),...key,...data};
        await db.exec('INSERT INTO app_checks VALUES (?,?,?,?,?,?)',
            [key.ticket,key.correlation,event.id,event.previous??null,event.rule??null,JSON.stringify(event)]);
        return event.id;
    }
    async function evidence(op,key){
        const [row]=await read.query('SELECT payload FROM app_checks WHERE event_id=? AND ticket=? AND correlation=?',
            [op,key.ticket,key.correlation]);
        return row?JSON.parse(row.payload):null;
    }
    async function find({ticket,correlation,rule,previous}){
        const rows=await read.query('SELECT event_id FROM app_checks WHERE ticket=? AND correlation=? AND effect=? AND prior=?',
            [ticket,correlation,rule,previous]);
        return rows.length===1?rows[0].event_id:null;
    }
    const actor=member('advisor','write');
    const {reader}=await publishCase(f,'confirmation','original',['Completion check','','Verify result']);
    const card=await reader.card(consumer,'browser');
    const begin=async(rules)=>{
        const plan={task:'operation',run:id(),scenario:'1'.repeat(64),revision:1,destination:'browser',
            resolve:async()=>actor,evidence,find,correlation:id(),policy:{actionSource:'writer',actionAuthority:'tool',rules}};
        const v=await reader.verification(plan);
        assert(await v.prepare(card,new AbortController().signal));
        const key=await v.beforeAction();
        assert(key);
        const action=async()=>save(key,{kind:'applied',authority:'tool',source:'writer',decision:'submit',record:{}});
        const capture=(rule,previous,record)=>save(key,{kind:'observation',rule:rule.id,
            authority:rule.authority,source:rule.source,version:rule.version,previous,reason:'audit',record});
        return {plan,key,v,action,capture};
    };
    const version={id:'readback',version:1,source:'database',authority:'application',
        trigger:'immediate',condition:'record.revision == 7 and record.same'};
    const doc=await begin([version]);
    const body='Synthetic document';
    await db.exec('INSERT INTO app_versions VALUES (?,?,?)',[doc.key.ticket,7,body]);
    const [saved]=await read.query('SELECT revision,body FROM app_versions WHERE ticket=?',[doc.key.ticket]);
    const write=await doc.action();
    await doc.capture(version,write,{revision:saved.revision,same:saved.body===body});
    assert.equal(await doc.v.applied(write),'accepted');
    assert.equal((await doc.v.read())[0].state,'verified');

    const delivered={id:'arrival',version:2,source:'carrier',authority:'application',
        trigger:'event',condition:'record.signed',deadlineMs:0};
    const parcel=await begin([delivered]);
    const pickup=await parcel.action();
    assert.equal(await parcel.v.applied(pickup),'accepted');
    const route={workflowId:'route',executionId:id(),type:'completed',rule:'arrival'};
    let result;
    const subscription=verificationEvents(parcel.v,route,p=>{result=p;});
    subscription.emit({...route,data:{signed:true}});
    assert.equal(await result,'pending');
    assert.equal((await parcel.v.read())[0].state,'overdue');
    await parcel.capture(delivered,pickup,{signed:true});
    subscription.emit({...route,data:{signed:false}});
    assert.equal(await result,'accepted');
    subscription.emit(route);
    assert.equal(await result,'pending');
    const [arrival]=await parcel.v.read();
    assert.equal(arrival.state,'verified');
    assert.equal(arrival.trace.receipts.length,2);

    const rating={id:'rating',version:1,source:'survey',authority:'feedback',
        trigger:'event',condition:'record.score >= 4'};
    const resolution={id:'case',version:1,source:'helpdesk',authority:'application',
        trigger:'scheduled',condition:'record.closed'};
    const ticket=await begin([rating,resolution]);
    const first=await ticket.action();
    assert.equal(await ticket.v.applied(first),'accepted');
    const vote=await ticket.capture(rating,first,{score:5});
    assert.equal(await ticket.v.observe({rule:'rating',id:vote}),'accepted');
    const closed=await ticket.capture(resolution,first,{closed:true});
    assert.deepEqual(await ticket.v.scheduled(),[{rule:'case',result:'accepted'}]);
    assert.equal((await ticket.v.read())[1].state,'verified');
    await ticket.capture(resolution,closed,{closed:false});
    const restarted=await (await f.host.knowledge(f.policy('confirmation',consumer))).verification(ticket.plan);
    assert.deepEqual(await restarted.scheduled(),[{rule:'case',result:'accepted'}]);
    const [review,actual]=await restarted.read();
    assert.equal(review.feedback.positive,true);
    assert.equal(review.trace,undefined);
    assert.equal(actual.state,'failed');
    assert.equal(actual.trace.receipts.length,3);
    console.log('Independent SQL readback, workflow delivery, feedback and delayed correction passed');
}finally{await f.db.dispose();}
