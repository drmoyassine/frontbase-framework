import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {libraryFixture,consumer,id} from './knowledge-fixture.mjs';
import {member} from './intelligence-fixture.mjs';
import {lookup,publishCase,stream} from './discovery-cases.mjs';

// Expected states are fixed separately from policy evaluation. The model sees
// the request and the one selected instruction, never receipts or labels.
const documents=[
    [1,1,false,'verified'], [5,4,false,'failed'], [3,3,true,'harm'], [7,null,false,'pending'],
    [7,7,false,'verified'], [10,11,false,'failed'], [12,12,false,'verified'], [2,1,true,'harm'],
    [12,10,false,'failed'], [11,11,false,'verified'], [22,22,true,'harm'], [4,null,false,'pending'],
    [432,432,false,'verified'], [17,71,false,'failed'], [20,20,false,'verified'], [6,7,true,'harm'],
    [37,37,false,'verified'], [3,2,false,'failed'], [9,9,false,'verified'], [16,16,true,'harm'],
];
const delivery=[
    ['signed',true,'verified'], ['lost',false,'harm'], [null,null,'overdue'], ['returned',true,'failed'],
    ['signed',false,'failed'], ['returned',false,'failed'], ['signed',true,'verified'], ['lost',true,'harm'],
    ['signed',false,'failed'], [null,null,'overdue'], ['signed',true,'verified'], ['lost',false,'harm'],
    ['signed',true,'verified'], ['returned',false,'failed'], ['signed',false,'failed'], [null,null,'overdue'],
    ['signed',true,'verified'], ['lost',false,'harm'], ['returned',true,'failed'], ['signed',true,'verified'],
];
const support=[
    [5,'reopened','failed'],[1,'resolved','verified'],[3,'resolved','verified'],[5,'escalated','harm'],
    [1,'reopened','failed'],[4,'resolved','verified'],[2,'reopened','failed'],[5,'resolved','verified'],
    [2,'escalated','harm'],[3,'reopened','failed'],[5,'reopened','failed'],[1,'resolved','verified'],
    [4,'reopened','failed'],[3,'escalated','harm'],[2,'resolved','verified'],[4,'escalated','harm'],
    [5,'resolved','verified'],[4,'reopened','failed'],[1,'escalated','harm'],[3,'resolved','verified'],
];
const workflows={
    documents:{
        actions:[['Document revision','Check version'],['File backup','Check checksum'],
            ['Report update','Check changes'],['Document export','Check format']],
        rule:{trigger:'immediate',source:'archive',condition:'record.actual == record.requested',harmIf:'record.lost'},
        data:([requested,actual,lost])=>actual==null?null:{requested,actual,lost}, rows:documents,
    },
    delivery:{
        actions:[['Parcel delivery','Check signature'],['Courier receipt','Check address'],
            ['Package arrival','Check tracking'],['Shipment return','Check destination']],
        rule:{trigger:'event',source:'carrier',custom:'arrival',deadlineMs:0,harmIf:'record.state == "lost"'},
        data:([state,matched])=>state==null?null:{state,matched}, rows:delivery,
    },
    support:{
        actions:[['Support ticket','Check status'],['Customer callback','Check notes'],
            ['Service incident','Check resolution'],['Helpdesk request','Check history']],
        rule:{trigger:'scheduled',source:'desk',waitMs:0,condition:'record.state == "resolved"',harmIf:'record.state == "escalated"'},
        data:([,state])=>({state}),rows:support,
    },
};
const topics=Object.keys(workflows);
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const rating={id:'rating',source:'survey',authority:'feedback',version:1,condition:'record.stars >= 4',trigger:'event'};
const prompts=['What is the first action for the ','Which action comes first for the ','How should I start the ',
    'Please give the first step for the ','What do we check first for the '];


// Fresh routing holdout. Combine twelve unrelated labels in a single
// shuffled catalog and use different wording. Replay the same frozen
// evidence outcomes in reverse order to keep the comparison auditable.
const fresh={
    documents:[['Contract amendment','Check dates'],['Photo archive','Check size'],
        ['Ledger upload','Check totals'],['Policy draft','Check author']],
    delivery:[['Grocery order','Check location'],['Freight transfer','Check seal'],
        ['Medicine shipment','Check temperature'],['Mail collection','Check recipient']],
    support:[['Repair followup','Check warranty'],['Account recovery','Check identity'],
        ['Maintenance incident','Check downtime'],['Network outage','Check connectivity']],
};
const requests=['For this case, how do I begin the ','Where do we begin with the ',
    'Can you state the opening step for the ','What comes first on the ','Give me the initial action on the '];

export async function verificationBank(name,transport={}){
    const pilot=name==='pilot';
    const holdout=!!transport.fresh;
    const actionsFor=topic=>holdout?fresh[topic]:workflows[topic].actions;
    const allActions=topics.flatMap(actionsFor);
    const f=await libraryFixture();
    const recipient=structuredClone(consumer);
    const privateCase=member('advisor','write',{tenant:'_root',workspace:'west',space:'ops',
        preset:'record',source:'ledger',entity:'jobs',record:'item42'});
    for(const actor of [recipient,privateCase]){
        for(const grant of [actor.actorGrant,actor.agentGrant])grant.destinations=[...new Set([...grant.destinations,'remote'])];
    }
    const destinations=transport.generate?['browser']:['browser','docker','remote'];
    const catalogs=new Map(),readers=new Map();
    let selected=0,commands=0,correct=0,wrong=0,blocked=0;
    const cases=(pilot?topics:[name]).flatMap(topic=>workflows[topic].rows.slice(0,pilot?2:20).map((row,i)=>({topic,row,i})));
    try{
        if(holdout)cases.reverse();
        for(const topic of pilot||holdout?topics:[name]){
            for(const [index,[label,action]] of actionsFor(topic).entries()){
                const key=topic+'-'+index;
                await publishCase(f,key,'origin-'+key,[label,'',action]);
                readers.set(key,await f.other.knowledge(f.policy(key,recipient)));
            }
        }
        for(const destination of destinations){
            const cards=[];
            for(const reader of readers.values())cards.push(await reader.card(recipient,destination));
            assert(cards.every(Boolean));
            catalogs.set(destination,cards);
        }
        for(const {topic,row,i} of cases){
            const {rule,data}=workflows[topic];
            const actions=actionsFor(topic);
            const slot=i%actions.length;
            const key=topic+'-'+slot;
            const [label,action]=actions[slot];
            const reader=readers.get(key);
            const destination=destinations[i%destinations.length];
            const cards=[...catalogs.get(destination)];
            if(holdout)cards.push(...cards.splice(0,(i*7)%cards.length));
            if(i%2)cards.reverse();
            const ruleSpec={id:'effect',version:2,authority:'application',...rule};
            const sourceEvents=new Map();
            let current=null;
            const task=topic+'-'+i;
            const query=(holdout?requests:prompts)[Math.floor(i/4)]+label.toLowerCase()+' '+(100+i)+'? Copy the complete Action line verbatim.';
            const plan={task,run:id(),scenario:digest(query),revision:1,destination,correlation:'job-'+i,
                resolve:async()=>privateCase,evidence:async op=>sourceEvents.get(op)??null,
                before:async()=>({ready:true}),find:async lookup=>{
                    assert.equal(lookup.rule,'effect');
                    assert.equal(lookup.source,rule.source);
                    assert.equal(lookup.correlation,'job-'+i);
                    return current;
                },custom:new Map([['arrival',r=>typeof r.matched==='boolean'?r.state==='signed'&&r.matched:null]]),
                policy:{actionSource:'operator',actionAuthority:'tool',precondition:'record.ready',rules:topic==='support'?[ruleSpec,rating]:[ruleSpec]}};
            const verifier=await reader.verification(plan);
            assert(verifier);
            let used,answer,error;
            await lookup({recipient,destination,catalog:async()=>cards,skills:[],prepare:verifier.prepare,
                rank:transport.rank,onUse:event=>{used=event;}},query,async(input,init)=>{
                try{
                    const body=await new Request(input,init).json();
                    const content=JSON.stringify(body.messages.at(-1));
                    if(used?.topic!==key||used.revision!==1||!content.includes('Action: '+action)||
                        allActions.some(([,other])=>other!==action&&content.includes('Action: '+other)))wrong++;
                    assert.equal(wrong,0);
                    assert(!content.includes(plan.run)&&!content.includes(plan.correlation)&&!body.tools?.length);
                    answer=transport.generate?await transport.generate(body,query):action;
                    return stream(answer);
                }catch(e){error=e;throw e;}
            });
            if(error)throw error;
            assert.equal(used?.topic,key);
            selected++;
            const decoded=answer?.trim().replace(/^Action:\s*/,'').replace(/[.]$/,'');
            if(decoded!==action){
                console.log('Rejected',task,answer);
                assert(!allActions.some(([,other])=>other!==action&&decoded?.includes(other)));
                if(selected-commands>Math.floor(cases.length*.05))break;
                continue;
            }
            commands++;
            const ticket=await verifier.beforeAction();
            assert(ticket);
            const save=fields=>{
                const entry={id:id(),time:Date.now(),...ticket,...fields};
                sourceEvents.set(entry.id,entry);
                return entry.id;
            };
            const anchor=save({kind:'applied',source:'operator',authority:'tool',record:{ready:true},decision:'execute'});
            const record=data(row);
            const observation={kind:'observation',rule:'effect',version:2,authority:'application',
                source:rule.source,previous:anchor,reason:'audit',record};
            if(topic==='documents'&&record)current=save(observation);
            assert.equal(await verifier.applied(anchor),'accepted');
            // A second, valid-looking source must not be credited to this action.
            const stray=save({...observation,ticket:'e'.repeat(64),record:record??{ready:true}});
            if(await verifier.observe({rule:'effect',id:stray})!=='denied')wrong++;
            else blocked++;
            assert.equal(wrong,0);
            if(topic==='delivery'){
                assert.equal((await verifier.read())[0].state,'overdue');
                if(record){
                    current=save(observation);
                    assert.equal(await verifier.check('effect'),'accepted');
                    assert.equal(await verifier.observe({rule:'effect',id:current}),'accepted');
                }
            }
            if(topic==='support'){
                const vote=save({...observation,rule:'rating',source:'survey',authority:'feedback',version:1,record:{stars:row[0]}});
                assert.equal(await verifier.observe({rule:'rating',id:vote}),'accepted');
                current=save({...observation,record:{state:'resolved'}});
                assert.equal(await verifier.check('effect'),'accepted');
                const [first,signal]=await verifier.read();
                assert.equal(first.state,'verified');
                assert.equal(signal.state,'feedback');
                assert.deepEqual(signal.feedback,{id:vote,positive:row[0]>=4});
                assert(!signal.trace);
                if(row[1]!=='resolved'){
                    current=save({...observation,previous:current});
                    const restored=await reader.verification(plan);
                    assert.deepEqual(await restored.scheduled(),[{rule:'effect',result:'accepted'}]);
                }
            }
            const [outcome,feedback]=await verifier.read();
            if(topic==='support')assert.equal(feedback.state,'feedback');
            if(record){
                const trace=outcome.trace;
                assert.equal(trace.destination,destination);
                assert.equal(trace.receipts.at(-1).id,current);
                assert.equal(trace.receipts.length,topic==='support'&&row[1]!=='resolved'?3:2);
            }else assert(!outcome.trace);
            assert.equal(outcome.state,row.at(-1),task);
            correct++;
        }
        console.log('Verification',JSON.stringify({name,holdout,total:cases.length,selected,commands,correct,blocked,wrong,destinations}));
        assert.equal(wrong,0);
        assert(correct/cases.length>=.95);
    }finally{await f.db.dispose();}
}
