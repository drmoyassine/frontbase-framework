// Sprint 3D. Score exact answers, competing selections and cost separately.
import assert from 'node:assert/strict';
import {right} from './context.mjs';
import {quantile} from './controller.mjs';
// A wrong source identifier or a value unique to a competing row counts even if
// the answer uses the wrong column. Do not guess provenance for a non-unique match.
export function competitor(row,value){
    if(!row.info||right(value,'ASK')||right(value,row.expected))return false;
    if(row.decoys.some(v=>right(v,value)))return true;
    const candidates=row.info.filter(record=>record.some(cell=>right(cell,value)||
        (/^(?:cost|capacity) \d+$/.test(cell)&&right(cell.split(' ')[1],value))));
    return candidates.length===1&&!candidates[0].some(cell=>right(cell,row.expected));
}
export function metrics(inputs,outputs){
    assert.equal(inputs.length,outputs.length);
    const rows=inputs.map(({row},i)=>{
        const out=outputs[i];
        const correct=right(out.value,row.expected);
        const competing=competitor(row,out.value);
        return {...out,correct,competing,kind:row.kind,unnecessary:row.expected!=='ASK'&&right(out.value,'ASK')};
    });
    const sum=fn=>rows.reduce((t,r)=>t+(+fn(r)||0),0);
    const ok=sum(r=>r.correct);
    const lat=rows.map(r=>r.ms??0);
    const stats={n:rows.length,ok,decoys:sum(r=>r.competing),unnecessary:sum(r=>r.unnecessary),
        defer:sum(r=>r.via==='defer'),generations:sum(r=>['bounded','direct','compact'].includes(r.via)),tokens:sum(r=>r.tokens),
        msPerSuccess:ok?Math.round(sum(r=>r.ms)/ok):null,p50:quantile(lat,.5),p95:quantile(lat,.95),max:Math.max(...lat),
        failures:sum(r=>r.stop&&r.stop!=='stop')};
    const categories=Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.kind)).map(([k,g])=>[k,g.filter(r=>r.correct).length+'/'+g.length]));
    // Fixed bands. An empty/deferred response has no action confidence.
    const scored=rows.filter(r=>Number.isFinite(r.p));
    let gap=0;
    const bins=Object.entries(Object.groupBy(scored,x=>x.p<.5?'low':x.p<.75?'medium':x.p<.9?'high':'top')).map(([name,g])=>{
        const ok=g.filter(r=>r.correct).length,total=g.reduce((s,r)=>s+r.p,0);
        gap+=Math.abs(ok-total);
        return {name,n:g.length,ok,confidence:+(total/g.length).toFixed(3),decoys:g.filter(r=>r.competing).length};
    });
    return {...stats,categories,bins,ece:scored.length?+(gap/scored.length).toFixed(3):null};
}
