// Synthetic evidence only. Each case uses a new task. Expected values and
// source IDs stay in this process and are never sent to the browser.
import assert from 'node:assert/strict';
import {createAgentMemory} from '../dist/api/agent-memory.js';
import {migrateUp} from '../dist/db/migrations.js';
import {offlineDatabase} from './offline-database.mjs';
import {requestedField} from '../../agent/dist/control-plane/index.js';

const scope={tenant:'_root',workspace:'agency',space:'offers',preset:'record',source:'apps',entity:'cases',record:'A'};
const agent={id:'adviser',revision:'1'};
function member(id,access){
    const actor={kind:'user',issuer:'agency',id};
    const grant={scope,access,destinations:['browser']};
    return {actor,agent,scope,actorGrant:{...grant,actor},agentGrant:{...grant,agent}};
}
const owner=member('owner','write'),reader=member('reader','read');
const labels=['city','budget','case','pending','program','resource'];
const questions=['What is my city?','What is my budget?','What is the case ID?',
    'What is the next step?','What is my program?','What is the page ID?'];
const sets={
    pilot:[
        ['York','GBP 12400','AX-21','interview','Chemistry','pg_113'],
    ],
    first:[
        ['York','GBP 18200','WX-821','passport','Law','pg_421'],
        ['Lyon','EUR 13500','EZ-766','deposit','History','pg_398'],
        ['Porto','CAD 27250','AS-441','transcript','Biology','pg_270'],
        ['Bristol','USD 21000','RK-348','interview','Physics','pg_594'],
    ],
    replay:[
        ['Leeds','GBP 17700','CJ-517','references','Mathematics','pg_576'],
        ['Dublin','EUR 19900','KA-597','translation','Economics','pg_882'],
        ['Bergen','CAD 34750','QZ-685','registration','Architecture','pg_235'],
        ['Lima','USD 32500','SG-850','portfolio','Linguistics','pg_814'],
    ],
};
export async function cases(bank) {
    const data=sets[bank];
    assert(data);
    const fixture=await offlineDatabase();
    try{
        await migrateUp(fixture.db);
        const host=await createAgentMemory(fixture.db,crypto.randomUUID());
        const log=(await host.open(async()=>owner)).episodes;
        const view=(await host.open(async()=>reader)).episodes;
        const tests=[];
        const signal=AbortSignal.timeout(90000);
        let matched=0,wrong=0,abstained=0,denied=0,gaps=0;
        for(const [i,expected] of data.flat().entries()){
            const column=i%labels.length, field=labels[column],question=questions[column];
            const previous=['Oslo','EUR 99999','AC-100','visa','Medicine','pg_001'][column];
            const task=bank+'-'+i;
            const event=(order,kind,text,rest={})=>({
                id:crypto.randomUUID(),kind,text,order,time:1800000000000-order,...rest,
            });
            const request=event(1,'user',previous,{field});
            const method=['user','application','tool'][(column+Math.floor(i/6))%3];
            const correction=event(2,method,expected,{field,...(method==='tool'?{outcome:'ok',replyTo:request.id}:{})});
            const assistant=event(3,'assistant',previous,{replyTo:request.id,outcome:'ok'});
            const reply=method==='user'?[event(4,'assistant','Acknowledged',{replyTo:correction.id,outcome:'ok'})]:[];
            const end=event(4+reply.length,'finish','Closed');
            // Neighboring task, same field and same source ID. Older value
            // also appears in an assistant assertion after the correction.
            assert.equal(await log.capture(task+'-other',{...request,text:previous,id:correction.id}),'accepted');
            const ref=view.reference(task,requestedField(question));
            const read=()=>ref.read(reader,'browser',signal);
            const ordered=[request,correction,assistant,...reply,end];
            if(bank==='replay'){
                for(const item of [end,assistant,...reply,request])assert.equal(await log.capture(task,item),'accepted');
                if(!await read()&&(await view.read(task)).status==='incomplete')gaps++;
                else wrong++;
                assert.equal(await log.capture(task,correction),'accepted');
                for(const item of ordered.reverse())assert.equal(await log.capture(task,item),'accepted');
            } else for(const item of ordered)assert.equal(await log.capture(task,item),'accepted');
            const episode=await view.read(task);
            assert.equal(episode.count,ordered.length);
            assert.equal(episode.status,'complete');
            const row=episode.claims[0];
            const item=await read();
            if(row&&item){
                const raw=await view.source(task,row.source);
                if(episode.claims.length===1&&raw?.id===correction.id&&raw.author===row.author&&row.field===field&&
                    raw.kind===method&&raw.text===expected&&row.text===expected&&item.text===expected)matched++;
                else wrong++;
            }
            if(!await view.reference(task,'goal').read(reader,'browser',signal))abstained++;
            else wrong++;
            if(!await ref.read(reader,'remote',signal)&&!await ref.read(owner,'browser',signal))denied++;
            else wrong++;
            tests.push({question,field,selected:item?.text,expected,previous});
        }
        const total=tests.length;
        console.log('Episode retrieval',JSON.stringify({bank,total,matched,wrong,abstained,denied,gaps}));
        assert.equal(wrong,0);
        assert.equal(denied,total);
        if(bank==='replay')assert.equal(gaps,total);
        assert(matched/total>=.95&&abstained/total>=.95);
        return tests;
    } finally {await fixture.dispose();}
}
