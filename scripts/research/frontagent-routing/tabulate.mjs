// Outcome aggregation. The same eleven native completions are shared
// estimates for all browser profiles. Never count them as independent trials.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {score,byId,expression} from './score.mjs';
const url=new URL('.',import.meta.url);
const root=process.argv[2]??fileURLToPath(url);
const load=name=>readFileSync(resolve(root,name+'.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse);
const hash=name=>createHash('sha256').update(readFileSync(new URL(name+'.mjs',url),'utf8').replaceAll('\r','')).digest('hex');
const versions=new Map(['pilot','screen','revised','intent','meaning','ground','glossary','catalog-type','purpose'].map((f,i)=>[hash(f),'v'+(i+1)]));
const native=new Map(load('bounded').map(r=>[r.id,{...r,task:{...r.task,mode:'bounded'}}]));
const trials=load('turns').filter(r=>r.case!=='read5'||r.sig.endsWith('/uuid')).map(r=>{
    const v=versions.get(r.revision)??r.arm;
    const result=score(r,native.get(r.case));
    const stats=r.passes.map(p=>p.timings).filter(Boolean);
    const cached=stats.reduce((n,t)=>n+(t.cache_n??0),0);
    const evaluated=stats.reduce((n,t)=>n+(t.prompt_n??0),0);
    const elapsed=r.totalMs+(r.plan?.defer?(native.get(r.case)?.result.ms??0):0);
    return {...result,cached,evaluated,elapsed,id:r.id,split:r.split,case:r.case,policy:v,error:r.error};
});
const models=['nano','mini','vision','qwen'];
const categories=['direct','missing','competing','read','restricted','complex','field'];
const sum=(list,field)=>list.reduce((n,r)=>n+Number(r[field]??0),0);
const pct=(list,p)=>{
    const ready=list.map(r=>r.first).filter(Number.isFinite).sort((a,b)=>a-b);
    return Math.round(ready[Math.ceil(ready.length*p)-1])||'-';
};
for(const [split,policies] of Object.entries({dev:['smart','tools','v1','v2'],screen:['smart','v2','v3'],
        fresh:['smart','v3','v4','v5'],contrast:['v4','v5'],probe:['v5','v6','v7','v8'],alternate:['v7','v8'],catalog:['v8','v9'],unseen:['v9'],suite:['smart','v2','v3']})){
    console.log(split,'model policy N actions verified wrongSource rival unauthorized unwanted needless noText prompt generated TTFT50 TTFT95 nonDeferred95 misses');
    for(const id of models)for(const policy of policies){
        const list=trials.filter(r=>r.id===id&&r.split===split&&r.policy===policy);
        if(!list.length)continue;
        console.log(id,policy,list.length,...['exact','ok','wrongSource','rival','unauthorized','unwanted','needless'].map(f=>sum(list,f)),
            list.filter(t=>t.first==null).length,sum(list,'prompt'),sum(list,'tokens'),pct(list,.5),pct(list,.95),
            pct(list.filter(t=>!t.check),.95),list.filter(t=>!t.ok&&policy!=='smart').map(t=>t.case).join(','));
    }
    console.log('Outcomes by category',categories.join(' '));
    for(const policy of policies){
        const list=trials.filter(t=>t.policy===policy&&t.split===split);
        console.log(policy,categories.map(g=>{
            const entries=list.filter(t=>t.group===g);
            return sum(entries,'ok')+'/'+entries.length;
        }).join(' '));
    }
}
for(const group of ['complex','field']){
    const cases=[...native.values()].filter(r=>byId.get(r.id).group===group);
    const pass=cases.filter(r=>r.result.answer.toLowerCase()===String(byId.get(r.id).key).toLowerCase());
    console.log(group,'native raw',pass.length,'of',cases.length,'failures',cases.filter(r=>!pass.includes(r)).map(t=>t.id));
}
for(const arm of ['calculator','grammar','guided','example']){
    const rows=load(arm);
    console.log(arm,rows.filter(r=>expression(r.result.answer,byId.get(r.id).q)===String(byId.get(r.id).key)).length,'of',rows.length);
}

// Additional matched-pair costs for the original screen, including failed turns.
// Native cache hits were not recorded. Report browser KV separately.
for(const id of models)for(const policy of ['smart','v3']){
    const list=trials.filter(r=>r.split==='screen'&&r.policy===policy&&r.id===id);
    const cached=sum(list,'cached'),evaluated=sum(list,'evaluated'),ok=sum(list,'ok');
    if(!list.length)continue;
    console.log('Screen cost',id,policy,'browser cached / evaluated',cached,evaluated,
        'completion p50 / p95 ms',...[.5,.95].map(p=>pct(list.map(row=>({first:row.elapsed})),p)),
        'total ms per success',ok?Math.round(sum(list,'elapsed')/ok):'-',
        'prompt plus decode tokens per success',ok?Math.round((sum(list,'prompt')+sum(list,'tokens'))/ok):'-');
}
