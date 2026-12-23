// Sprint 3C. Usage: node report.mjs [directory with native logs and inputs]
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {grade} from './score.mjs';
const folder=process.argv[2];
const summary=[];
if(!folder){
    const saved=JSON.parse(readFileSync(new URL('results.json',import.meta.url),'utf8'));
    for(const x of saved){
        const {question,expected,decoys,draft,raw,ok,decoy,calculations,...row}=x;
        assert.deepEqual(grade(row,{question,expected,decoys,draft}),{raw,ok,decoy,calculations});
    }
    summary.push(...saved);
}else{
    for(const bank of ['pilot','develop','depth','revise','fresh','native','repeat','adjust','reverse','second','direction','transfer','mirror']){
        for(const model of ['stock','horizon']){
            const path=join(folder,bank+'-'+model+'.jsonl');
            if(!existsSync(path))continue;
            const items=JSON.parse(readFileSync(join(folder,bank+'.json')));
            for(const record of readFileSync(path,'utf8').trim().split('\n').filter(Boolean)){
                const row=JSON.parse(record);
                const item=items.find(t=>t.id===row.id);
                assert(item&&row.model===model);
                const {question,expected,decoys=[]}=item;
                const draft=item.draft??(row.id.endsWith('-cue')&&item.kind==='calculation');
                const score=grade(row,{question,expected,decoys,draft});
                assert.equal(row.correct,score.raw);
                const {hash,correct,...metrics}=row;
                summary.push({bank,...metrics,question,expected,decoys,draft,...score});
            }
        }
    }

}
const keys=new Set();
for(const row of summary){
    const id=[row.bank,row.model,row.arm,row.id].join('/');
    assert(!keys.has(id));keys.add(id);
    assert(row.stop!=='stop'||(row.prompt+row.tokens<=4096&&(row.reason_deltas>0)===(row.arm!=='direct')));
}
if(folder&&process.argv.includes('--save')){
    assert.equal(summary.length,588,'Export only the complete study, including the timeout replay');
    writeFileSync(fileURLToPath(new URL('results.json',import.meta.url)),
        '[\n'+summary.map(r=>JSON.stringify(r)).join(',\n')+'\n]\n');
}
const pct=(items,field,q)=>items.map(r=>r[field]).filter(Number.isFinite).sort((a,b)=>a-b)[Math.ceil(q*items.filter(r=>Number.isFinite(r[field])).length)-1]??'-';
const count=(items,k)=>items.filter(r=>r[k]).length;
const rows=summary.filter(r=>!process.env.BANK||process.env.BANK===r.bank);
const groups=Object.groupBy(rows,r=>[r.bank,r.model,r.arm,r.id.split('-')[1]||'base',...(process.env.DETAIL?[r.kind]:[])].join('/'));
console.log('bank/model/arm/path,correct,n,raw,decoys,errors,ms50,ms95,tokens50,minimumFreeMiB,calculatorOps');
for(const [k,g] of Object.entries(groups)){
    console.log([k,count(g,'ok'),g.length,count(g,'raw'),count(g,'decoy'),g.filter(r=>r.stop!=='stop').length,
        pct(g,'ms',.5),pct(g,'ms',.95),pct(g,'tokens',.5),Math.min(...g.map(r=>r.low)),g.reduce((s,t)=>s+t.calculations,0)].join(','));
}
if(process.env.MISSES)for(const r of rows.filter(r=>!r.ok)) console.log([r.model,r.arm,r.id,r.expected,JSON.stringify(r.answer.slice(0,70))].join(' '));