// Compare wall time on the same 25 requests. Include every recorded timeout.
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {followup} from './lists.mjs';
import {signature} from './bank.mjs';
import {assess} from './score.mjs';
import assert from 'node:assert/strict';
const {prior,extra}=followup();
const folder=process.env.Q_LAB;
const lists=process.env.Q_LISTS??resolve(folder,'lists');
function recorded(dir,model){
    const f=resolve(dir,model+'.jsonl');
    const rows=existsSync(f)?readFileSync(f,'utf8'):gunzipSync(readFileSync(f+'.gz')).toString();
    return new Map(rows.trim().split('\n').map(l=>{const {sig,rows}=JSON.parse(l);return [sig,rows[0]];}));
}
function measures(rows,items){
    const scores=items.map(t=>{
        const row=rows.get(signature(t));
        const g=assess(t,row,0);
        assert(!g.wrong&&!g.leak&&!g.unauthorized&&!g.duplicate&&!g.unwanted);
        return {...g,agreement:row.decision?.intent===t.key,generation:!!row.passes.length,error:!!row.error};
    });
    const times=scores.map(s=>s.wall).sort((a,b)=>a-b);
    const count=key=>scores.filter(s=>s[key]).length;
    return [count('ok'),count('agreement'),count('generation'),count('error'),times[Math.ceil(.5*times.length)-1],
        times[Math.ceil(.95*times.length)-1],times.at(-1)].join(',');
}
console.log('model,run,n,pass,matchingVote,generator,errors,p50Ms,p95Ms,maxMs');
for(const m of ['nano','mini','vision','qwen']){
    const a=recorded(folder,m), b=recorded(lists,m);
    assert.equal(b.size,125);
    console.log(m+',previous,25,'+measures(a,prior));
    console.log(m+',retest,25,'+measures(b,prior));
    console.log(m+',new,100,'+measures(b,extra));
}
