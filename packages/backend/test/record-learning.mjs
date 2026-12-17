// Run after building the backend. All identities and events here are synthetic.
// In an application, resolve roles from live sessions and receipts from the
// authoritative workflow ledger. Never let an agent manufacture either.
import assert from 'node:assert/strict';
import {createHash,randomUUID as id} from 'node:crypto';
import {member,make,setup} from './intelligence-fixture.mjs';

const {db,host,other}=await setup();
try {
    for(const [topic,field] of [['maintenance','service code'],['fulfillment','shipment label'],['projects','release owner']]){
        const group={tenant:'_root',workspace:'west',space:topic,preset:'shared',audience:'operators'};
        const subject={...group,preset:'record',source:topic,entity:'job',record:'sample'};
        delete subject.audience;
        const author=member('operator','write',subject);
        const reviewer=member('reviewer','write',group);
        const recipient=member('operator','read',group);
        const writer=await host.open(async()=>author);
        const sources=new Map();
        const policy={topic,origin:async key=>sources.get(key)??null,retentionMs:86400000,keepRevisions:3};
        const editor=await host.knowledge({...policy,audience:async()=>reviewer});
        const reader=await other.knowledge({...policy,audience:async()=>recipient});

        // Experience and proposal. Only the approved generic instruction
        // may be shared. The event, stored field and author stay private.
        async function propose(task,instruction){
            const advice={kind:'knowledge',stance:'require',guidance:instruction};
            const wording={appliesWhen:'Checking the '+field,exceptions:['Cancelled requests'],advice};
            const plan={topic,tasks:[task],appliesWhen:wording.appliesWhen,exceptions:wording.exceptions,
                requires:[],outcomeField:'outcome',outcomes:[{code:'missing',advice}]};
            for(const event of [make(1,'application','outcome','missing',1),make(2,'finish',null,'Complete',2)]){
                assert.equal(await writer.episodes.capture(task,event),'accepted');
            }
            const proposals=writer.proposals(plan);
            const {basis}=await proposals.inspect();
            const selection={source:task,basis,draft:id(),suggestion:0};
            assert.equal(await proposals.submit({op:selection.draft,basis,origin:'manual',advice}),'saved');
            sources.set(task,{nominated:selection,plan,author:async()=>author,reviewer:async()=>member('reviewer','read',subject),
                audience:group,privateTerms:[],cleared:[wording]});

            // Review and publication are separate decisions with version checks.
            const preview=await editor.preview(selection);
            assert.deepEqual(preview?.candidate,wording);
            assert.equal(await reader.preview(selection),null);
            const approval={op:id(),version:preview.version,action:'approve',ticket:preview.ticket,selection};
            assert.equal(await editor.decide(approval),'saved');
            assert.equal(await editor.decide({op:id(),version:approval.version+1,action:'publish',approval:approval.op}),'saved');
        }
        await propose(topic+'-initial','Confirm the '+field);
        await propose(topic+'-update','Verify the '+field+' before closing');
        const card=await reader.card(recipient,'browser');
        assert.equal((await reader.current('browser')).revision,2);
        assert.equal(await reader.current('remote'),null);
        // Use the exact authorized revision. An independent application check
        // confirms both the action and the outcome. No model self-grading.
        const receipts=new Map();
        const trial=await reader.learning({task:topic+'-check',run:id(),revision:2,destination:'browser',
            scenario:createHash('sha256').update(topic+'-case').digest('hex'),expected:'complete',
            resolve:async()=>author,verify:async key=>receipts.get(key)??null});
        assert.equal(await trial.prepare(card,new AbortController().signal),true);
        const prepared=await trial.read();
        async function record(fields) {
            const entry={id:id(),trial:prepared.trial,source:'application',verifier:'ledger',time:Date.now(),...fields};
            receipts.set(entry.id,entry);
            assert.equal(await trial.record(entry.id),'accepted');
            return entry.id;
        }
        assert.equal(await trial.record(id()),'denied');
        const action=await record({kind:'applied',decision:'complete'});
        const verified=await record({kind:'outcome',previous:action,result:'complete',harm:false,reason:'confirmed'});
        assert.equal((await trial.read()).status,'passed');
        await record({kind:'outcome',previous:verified,result:'incomplete',harm:true,reason:'reopened'});
        assert.equal((await trial.read()).status,'harm');

        // A human chooses to roll back. Revoked sources cannot be restored.
        const history=await editor.history();
        const rollback={op:id(),version:history.version,action:'rollback',revision:1};
        const original=sources.get(topic+'-initial');
        original.author=async()=>null;
        assert.equal(await editor.decide(rollback),'denied');
        original.author=async()=>author;
        assert.equal(await editor.decide(rollback),'saved');
        const active=await reader.current('browser');
        assert.equal(active.revision,3);
        assert.equal(active.restoredFrom,1);
        assert.equal(active.advice.guidance,'Confirm the '+field);
        writer.close();reader.close();editor.close();
        console.log(topic,'review, verification, correction and authorized rollback passed');
    }
} finally {await db.dispose()}
