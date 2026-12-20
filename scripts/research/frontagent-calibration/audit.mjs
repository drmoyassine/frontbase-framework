// Sprint 3D. Independent paired replay. Validate the actual data split, permissions and budget choices.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {pilot} from './bank.mjs';
import {tuning} from './tuning.mjs';
import {unseen,fields} from './unseen.mjs';
import {transfer,schema,units} from './transfer.mjs';
import {train,normal,quantile,simulate} from './controller.mjs';
import {revised,unit} from './revised.mjs';
import {right,prepare} from './context.mjs';
import {metrics} from './metrics.mjs';
const records=JSON.parse(readFileSync(new URL('./results.json',import.meta.url),'utf8'));
const compact=JSON.parse(readFileSync(new URL('./compact.json',import.meta.url),'utf8'));
const tasks=[...pilot,...tuning,...unseen,...transfer];
const byId=new Map(tasks.map(x=>[x.id,x]));
assert.equal(new Set(tasks.map(r=>r.prompt)).size,108);
assert.equal(byId.size,108);
assert.equal(records.length,264);
assert.equal(compact.length,18);
for(const obs of [...compact,...records]){
    assert(byId.has(obs.id)&&obs.free>2550&&obs.signature.length===64);
    assert(!('reasoning_content' in obs));
    assert(!/<\/?think>/i.test(obs.answer));
    assert(obs.prompt+obs.tokens<=4096);
}
const training=await prepare([...pilot,...tuning]);
const holdout=await prepare([...unseen,...transfer],{...fields,...schema});
const traces=records.filter(x=>x.model==='horizon');
const fit=train(training,traces.filter(r=>/^(pilot|tune)/.test(r.id)));
assert.deepEqual(fit,train(training,traces));
const inputFor=({input,row})=>({...input,host:{...input.host,smart:true,readable:true,arithmetic:true,unit:unit(row.id,units)}});
let protectedRows=0;
for (const task of holdout){
    const x=inputFor(task);
    const answer=revised(x,fit,normal);
    if(!task.row.info)continue;
    protectedRows++;
    // A maximally confident model and a free latency budget still cannot supply a source.
    const spoof={methods:{'direct-other':{p:1,n:1000},'bounded-other':{p:1,n:1000}},p95:{direct:1,bounded:1}};
    const y=revised(x,spoof,normal);
    assert.equal(answer.via,y.via);assert.equal(answer.value,y.value);
    assert(['ask','field','rank'].includes(answer.via));
    if(answer.via==='ask')assert.equal(task.row.expected,'ASK');
    else {
        const picked=answer.via==='field'?x.table[answer.source-1]:x.table.find(r=>r[0]===answer.source);
        assert(picked&&picked[answer.via==='field'?2:0]===task.row.expected);
    }
}
const stats=times=>[.5,.95,1].map(p=>+quantile(times,p).toFixed(3));
for(const [name,items] of [['first',holdout.slice(0,48)],['second',holdout.slice(48)]]){
    const latency=[],outcomes=[];
    for(const task of items){
        const x=inputFor(task);
        const start=performance.now(),plan=revised(x,fit,normal);
        latency.push(task.elapsed+performance.now()-start);
        outcomes.push(simulate(plan,x,task.row,traces));
    }
    const score=metrics(items,outcomes);
    const seconds=outcomes.reduce((total,o)=>total+o.ms,0)/1000;
    const perCorrect=(seconds+latency.reduce((a,b)=>a+b)/1000)/score.ok;
    console.log(name,{hostMs:stats(latency),generationSeconds:seconds,secondsPerCorrect:+perCorrect.toFixed(3),exact:score.ok,
        calls:score.generations,sourceErrors:score.decoys,unnecessary:score.unnecessary});
    assert.equal(score.decoys,0);
    assert.equal(score.ok,name==='first'?45:24);
}
const numberTasks=holdout.filter(x=>x.row.kind==='composition');
const byMode=mode=>numberTasks.map(({row})=>{
    const obs=(mode==='compact'?compact:traces).find(x=>x.arm===mode&&x.id===row.id);
    assert(obs);
    return {ok:right(obs.answer,row.expected)&&obs.stop==='stop',lastNumber:obs.answer.match(/\d+/g)?.at(-1)===row.expected,ms:obs.ms};
});
for (const a of ['direct','compact','bounded']){
    const rows=byMode(a);
    console.log(a,{ok:rows.filter(x=>x.ok).length,lastNumber:rows.filter(x=>x.lastNumber).length,ms:stats(rows.map(x=>x.ms))});
}
console.log('Protected source questions',protectedRows);
