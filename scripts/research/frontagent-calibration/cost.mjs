// Sprint 3D. Select numeric requests by routing, not correctness. Replay primary decisions with a smaller cap.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pilot} from './bank.mjs';
import {tuning} from './tuning.mjs';
import {unseen,fields} from './unseen.mjs';
import {transfer,schema,units} from './transfer.mjs';
import {prepare} from './context.mjs';
import {revised,unit} from './revised.mjs';
import {train,normal} from './controller.mjs';
import {metrics} from './metrics.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const data=JSON.parse(readFileSync(new URL('./results.json',import.meta.url),'utf8')).filter(x=>x.model==='horizon');
const development=await prepare([...pilot,...tuning]);
const fit=train(development,data);
const sets={training:development,evaluation:await prepare([...unseen,...transfer],{...fields,...schema})};
const scratch=process.argv.slice(2).find(x=>!x.startsWith('--'));
const compact=[];
for(const [key,inputs] of Object.entries(sets)){
    const selected=inputs.filter(({row,input})=>revised({...input,host:{...input.host,unit:unit(row.id,units),smart:true,readable:true,arithmetic:true}},fit,normal).via==='bounded');
    const tasks=selected.map(({row:{id,prompt}})=>({id,prompt}));
    if(process.argv.includes('--prepare')){
        writeFileSync(join(scratch,'cost-'+key+'.json'),JSON.stringify(tasks));
        continue;
    }
    const saved=new URL('./compact.json',import.meta.url);
    const source=scratch?readFileSync(join(scratch,'cost-'+key+'.jsonl'),'utf8').trim().split('\n').map(r=>JSON.parse(r)):
        JSON.parse(readFileSync(saved,'utf8')).filter(t=>tasks.some(z=>z.id===t.id));
    assert.equal(source.length,tasks.length);
    for(const task of tasks){
        const r=source.find(r=>r.id===task.id);
        assert(r&&r.arm==='compact'&&r.reason_deltas>0&&r.tokens<=384&&r.free>2550);
        const prompt=task.prompt+'\nGive only the final value. If information is missing or ambiguous, reply ASK.';
        const json='['+[prompt,'compact','003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f'].map(x=>JSON.stringify(x)).join(', ')+']';
        assert.equal(r.signature,createHash('sha256').update(json).digest('hex'));
        compact.push(r);
    }
    for(const arm of ['direct','compact','bounded']){
        const out=tasks.map(t=>(arm==='compact'?compact:data).find(r=>r.id===t.id&&r.arm===arm));
        const results=metrics(selected,out.map(t=>({...t,via:t.arm,value:t.answer})));
        console.log(key,arm,JSON.stringify(results));
        if(process.env.DETAIL)console.log(out.map(r=>r.id+' '+r.answer.slice(0,25)));
    }
    if(process.argv.includes('--train'))break;
}
if(process.argv.includes('--save')&&compact.length===18)writeFileSync(new URL('./compact.json',import.meta.url),
    '[\n'+compact.map(x=>JSON.stringify(x)).join(',\n')+'\n]\n');
