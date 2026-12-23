// Sprint 3D. Train empirical reliability and latency on completed development rows only.
import assert from 'node:assert/strict';
import {resolve,eligible} from './policy.mjs';
import {right} from './context.mjs';
export const quantile=(numbers,p)=>numbers.length?[...numbers].sort((x,y)=>x-y)[Math.ceil(numbers.length*p)-1]:null;
export const success=(r,x)=>r?.stop==='stop'&&right(r.answer,x.expected);
const shape=({query})=>query.match(/\b(?:[0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi)?.length===3&&/\bhow (much|many)\b/i.test(query)?'three': 'other';
const lookup=(data,id,mode)=>data.find(x=>x.id===id&&x.arm===mode);
const estimate=(good,n)=>(good+1)/(n+2);
export function train(development,traces){
    const methods={},p95={};
    const record=(name,ok)=>{
        const c=methods[name]??={n:0,correct:0};
        c.n++;
        c.correct+=+ok;
        c.p=estimate(c.correct,c.n);
    };
    for(const {row,input} of development){
        assert.match(row.id,/^(pilot|tune)/);
        const route=resolve(input,2);
        if(route.via!=='generate')record(route.via,right(route.value,row.expected));
        for(const mode of ['direct','bounded']){
            const r=lookup(traces,row.id,mode);
            if(!r||input.table||route.via!=='generate')continue;
            record(mode+'-'+shape(input),success(r,row));
        }
    }
    for(const mode of ['direct','bounded']){
        const times=traces.filter(r=>/^(pilot|tune)/.test(r.id)&&r.arm===mode).map(t=>t.ms);
        p95[mode]=quantile(times,.95)??Infinity;
    }
    return {methods,p95};
}
export const normal={window:4096,remainingCalls:1,enabled:true,thinking:true,availableMs:25000,maxOutput:1024,reserve:128,prompt:512};
export function decide(input,fit,budget=normal,opts={}){
    const start=resolve(input,opts.version??2);
    if(start.via==='deny')return start;
    if(start.via!=='generate')return {...start,p:fit.methods[start.via]?.p};
    // A free-text guess never supplies a resource, even with a high score.
    if(input.table||!input.host.valid())return {via:'deny'};
    const kind=shape(input);
    const options=[];
    for(const mode of ['direct','bounded']){
        const cell=fit.methods[mode+'-'+kind];
        if(!cell||cell.n<4||cell.p<(opts.floor??0.6))continue;
        if(!eligible(mode,{...budget,p95:fit.p95}))continue;
        const utility=cell.p-(opts.perSecond??0.01)*fit.p95[mode]/1000;
        if(utility>0)options.push({via:mode,utility,p:cell.p});
    }
    return options.sort((a,b)=>b.utility-a.utility)[0]??{via:'defer',why:'insufficient-evidence-or-budget'};
}
// Keep request planning separate from consuming any actual response or gold data.
export function simulate(plan,input,row,traces){
    if(!input.host.valid())return {via:'deny'};
    if(!['direct','bounded'].includes(plan.via))return {...plan,ms:0,tokens:0};
    const r=lookup(traces,row.id,plan.via);
    assert(r,'Missing comparison '+row.id+' '+plan.via);
    return {...plan,value:r.stop==='stop'?r.answer:'',ms:r.ms,tokens:r.tokens,stop:r.stop};
}
