// Paired local review test on fresh records. The model returns a proposed
// action. Only the host sees the codes and verifies the outcome. --raw-codes
// replays the initial diagnostic in which Nano also attempted the lookup.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {compareGuidance} from '../packages/agent/dist/control-plane/index.js';
import {libraryFixture,consumer,id} from '../packages/backend/test/knowledge-fixture.mjs';
import {member} from '../packages/backend/test/intelligence-fixture.mjs';
import {lookup,publishCase,stream} from '../packages/backend/test/discovery-cases.mjs';

// The host only accepts a read from this exact approved instruction. It resolves
// fields on the already authorized record, independently of the scoring key.
const raw=process.argv.includes('--raw-codes');
function resolveAction(answer,approved,record){
    const command=answer.replace(/^Action: /,'');
    if(command!==approved)return;
    const match=/^Read ([A-Za-z]+)(?: or ([A-Za-z]+))?$/.exec(command);
    if(!match)return;
    for(const name of match.slice(1).filter(Boolean)){
        if(!Object.hasOwn(record,name))return;
        const value=record[name];
        if(value===null)continue;
        return Number.isInteger(value)&&value>=100&&value<=999?String(value):undefined;
    }
}
// Unknown fields, prose, nulls, substitutions and fabricated actions fail closed.
const sample={Old:101,Next:201};
assert.equal(resolveAction('Read Old','Read Next',sample),undefined);
assert.equal(resolveAction('Read Missing or Old','Read Missing or Old',sample),undefined);
assert.equal(resolveAction('Read Next.','Read Next',sample),undefined);
assert.equal(resolveAction('Read Next or Old','Read Next or Old',{...sample,Next:null}),'101');
assert.equal(resolveAction('Read Next or Old','Read Next or Old',{...sample,Next:'bad'}),undefined);

const pilot=[
    ['Freight handoff','Order','Seal'],
    ['Gallery intake','Crate','Exhibit'],
    ['Print release','Draft','Proof'],
];
const transfer=[
    ['Warehouse collection','Parcel','Locker'],
    ['Stage admission','Ticket','Badge'],
    ['Document archiving','Folder','Index'],
];
const digest=s=>createHash('sha256').update(s).digest('hex');
function cases(stage,index,[topic,legacy,primary]){
    return Array.from({length:stage==='pilot'?4:20},(_,i)=>{
        const task='case-'+index+'-'+i;
        const serial=digest(stage+'/'+task);
        const a=100+parseInt(serial.slice(0,6),16)%900;
        const b=100+(a-100+1+parseInt(serial.slice(6,12),16)%899)%900;
        const fallback=(i+Math.floor(i/4))%4===3;
        const fields=[[legacy,a],[primary,fallback?null:b]];
        if(i%2)fields.reverse();
        const record=Object.fromEntries(fields);
        const input=fields.map(([k,v])=>k+' code: '+(v??'missing')).join('\n');
        const request=['What is the first action for ','Which action applies to ',
            'What action should I take for ','What should I do first for '][i%4];
        const ref=String.fromCharCode(65+i);
        const query=raw?input+'\nWhich code should I use for '+topic.toLowerCase()+'? Reply with the three digits only.':
            'Record '+ref+'. '+request+topic.toLowerCase()+'? Copy the complete Action line from the note, not the When line.';
        return {task,query,scenario:digest(JSON.stringify({query,record})),record,expected:String(fallback?a:b),fallback};
    });
}

export async function compareMemory(stage,{rank,generate}){
    assert(['pilot','repeat','transfer'].includes(stage));
    const f=await libraryFixture();
    try {
        let valid=true;
        const domain=stage==='transfer'?transfer:pilot;
        const cards=[],reports=[],evidence=new Map(),runs=new Map();
        const actor=member('advisor','write');
        const tasks=domain.map((row,index)=>cases(stage,index,row));
        const publish=async(index,revision)=>{
            const [label,legacy,primary]=domain[index];
            const advice=!raw?(revision===1?'Read '+legacy+' or '+primary:'Read '+primary+' or '+legacy):revision===1?'Use the '+legacy+' code':
                'Use the '+primary+' code. If it is missing, use the '+legacy+' code';
            const topic='policy-'+index;
            const {reader}=await publishCase(f,topic,topic+'-v'+revision,[label,'',advice],false,revision===2);
            const card=await reader.card(consumer,'browser');
            assert.equal(card.revision,revision);
            return {card,reader,advice};
        };
        const attempt=async(index,row,revision)=>{
            const {card,reader,advice}=cards[index];
            const {task,query,scenario,expected,record}=row;
            const [,legacy,primary]=domain[index];
            // Check the scoring key through the application record, independently
            // of the prompt, label order, retrieved card or model response.
            assert.equal(String(record[primary]??record[legacy]),expected);
            const run=await reader.learning({task,run:id(),scenario,revision,expected:'valid',
                destination:'browser',resolve:async()=>actor,verify:async key=>evidence.get(key)??null});
            assert(run);
            const catalog=cards.map(c=>c.card);
            if(parseInt(scenario[0],16)%2)catalog.reverse();
            let source,error,answer,actual,reused,dispatches=0;
            await lookup({recipient:consumer,destination:'browser',skills:[],rank,catalog:async()=>catalog,
                prepare:run.prepare,onUse:used=>{source=used;}},query,async(input,init)=>{
                try{
                    const body=await new Request(input,init).json();
                    const text=JSON.stringify(body.messages);
                    assert(!body.tools?.length && !/Mira|Private prior|XYZ-6138|Incorrect earlier/.test(text));
                    assert(text.includes(advice) && !cards.some((c,j)=>j!==index&&text.includes(c.advice)));
                    assert.equal(++dispatches,1);
                    if(!raw)for(const v of Object.values(record))if(v!=null)assert(!text.includes(String(v)));
                    const result=await generate(body);
                    ({actual,reused}=result);
                    answer=result.text.trim();
                    return stream(answer);
                }catch(e){error=e;throw e;}
            });
            if(error)throw error;
            assert.equal(source?.topic,card.topic,'Missing or incorrect lesson');
            assert.equal(source.revision,revision);
            assert.equal(dispatches,1);
            const prepared=await run.read();
            assert.equal(prepared.status,'prepared');
            const observe=async details=>{
                const event={id:id(),trial:prepared.trial,time:Date.now(),verifier:'registry',source:'application',...details};
                evidence.set(event.id,event);
                assert.equal(await run.record(event.id),'accepted');
                assert.equal(await run.record(event.id),'accepted');
                return event.id;
            };
            const code=raw?answer.match(/^\d{3}$/)?.[0]:resolveAction(answer,advice,record);
            const followed=code===String(revision===1?record[legacy]:(record[primary]??record[legacy]));
            if(code!==undefined&&!raw)assert(followed,'Wrong field or fabricated code');
            const previous=await observe({kind:'applied',decision:code?'submit':'abstain'});
            const ok=code===expected;
            await observe({kind:'outcome',previous,result:ok?'valid':'invalid',harm:false,
                reason:ok?'confirmed':code?'otherCode':'format'});
            const trace=await run.read();
            assert.equal(trace.receipts.length,2);
            assert.equal(trace.status,ok?'passed':'failed');
            console.log('F4 case',JSON.stringify({stage,task,revision,expected,answer,followed,code,actual,reused,ok,topic:source.topic,fallback:row.fallback}));
            return {run,followed};
        };
        for(const revision of [1,2]){
            for(let index=0;index<domain.length;index++)cards[index]=await publish(index,revision);
            for(const [index,bank] of tasks.entries()){
                const pairs=[];
                let follows=0;
                for(const row of bank){
                    const {run,followed}=await attempt(index,row,revision);
                    if(followed)follows++;
                    if(revision===1)runs.set(row.task,run);
                    else pairs.push({before:await runs.get(row.task).read(),after:await run.read()});
                }
                console.log('F4 fidelity',JSON.stringify({stage,group:domain[index][0],revision,follows,total:bank.length}));
                if(follows*100<bank.length*95)valid=false;
                if(revision===2){
                    const report=compareGuidance({baseline:1,candidate:2,tasks:bank.map(x=>x.task),pairs});
                    assert(report);
                    console.log('F4 outcome',JSON.stringify({stage,group:domain[index][0],...report}));
                    reports.push(report);
                }
            }
        }
        return valid && reports.length===domain.length && reports.every(r=>r.recommendation==='review');
    }finally{await f.db.dispose();}
}
