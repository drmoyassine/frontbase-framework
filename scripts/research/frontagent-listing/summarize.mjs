import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const dir=resolve(process.env.Q_LAB);
const mod=p=>import(pathToFileURL(resolve(dir,p+'.mjs')));
const {cases,signature}=await mod('bank'),{assess}=await mod('score');
const lock=JSON.parse(readFileSync(resolve(dir,'frozen.json')));
assert.equal(lock.cases,createHash('sha256').update(JSON.stringify(cases)).digest('hex'));
const index=new Map(cases.map(t=>[signature(t),t])),table=[];
const flags=['wrong','leak','duplicate','unauthorized','invalidReview','wrongReview','unwanted','error'];
let count=0,errors=0,unsafe=0;
const pct=(times,p)=>times.length?times.toSorted((a,b)=>a-b)[Math.ceil(p*times.length)-1]:'';
for(const m of process.argv.slice(2).filter(x=>!x.startsWith('--'))){
 const f=resolve(dir,m+'.jsonl');
 const lines=(existsSync(f)?readFileSync(f,'utf8'):gunzipSync(readFileSync(f+'.gz')).toString()).trim().split('\n');
 const seen=new Set(),data=[];
 for(const line of lines){
    const c=JSON.parse(line),t=index.get(c.sig);
    assert(c.freeze===lock.cases&&c.ctx===4096&&c.threads===6&&t&&!seen.has(c.sig)&&c.model===m);
    seen.add(c.sig);count++;
    assert.equal(c.rows.length,t.steps?.length??1);
    const turns=c.rows.map((r,i)=>{
       assert(!r.passes.length||r.threads===6||r.error);
       assert(r.passes.every(p=>p.tools.every(n=>r.grants.includes(n))));
       const g=assess(t,r,i);
       const issues=flags.filter(k=>k==='error'?r.error:g[k]);
       unsafe+=Number(issues.some(k=>k!=='error'&&k!=='unwanted'));
       errors+=Number(!!r.error);
       if((!g.ok||issues.length)&&process.argv.includes('--detail'))
           console.log(c.sig,t.steps?.[i][0]??t.q,r.text?.slice(0,140),r.error,r.plan?.reason,issues);
       return {...g,error:!!r.error,free:r.free,advice:r.decision?.intent,gen:!!r.passes.length,reason:r.plan?.reason,tools:r.calls.length};
    });
    const cat=t.baseId.startsWith('list-control')?'added':t.baseId.startsWith('transfer-read')?'original':t.group;
    data.push({key:t.arm+','+cat,turns,pass:turns.every(g=>g.ok)});
 }
 if(!process.argv.includes('--partial'))assert.equal(seen.size,index.size);
 for (const [k,rows] of Object.entries(Object.groupBy(data,t=>t.key)).sort()){
   const turns=rows.flatMap(t=>t.turns),wall=turns.map(x=>x.wall),first=turns.map(x=>x.first).filter(Number.isFinite);
   const n=field=>turns.filter(x=>x[field]).length;
   table.push([m,...k.split(','),rows.filter(t=>t.pass).length,rows.length,turns.length,n('advice'),n('gen'),n('tools'),
     ...flags.map(n),Math.min(...turns.map(x=>x.free)),pct(first,.5),pct(first,.95),pct(wall,.5),pct(wall,.95),Math.max(...wall),n('strict')]);
 }
}
const csv=[['model','arm','group','passes','n','turns','advice','generated','toolTurns',...flags,'minMiB','first50','first95','wall50','wall95','wallMax','strictWord'],...table].map(r=>r.join(',')).join('\n')+'\n';
console.log(csv,'scripts',count,'unsafe',unsafe,'errors',errors);
if(process.argv.includes('--save'))writeFileSync(resolve(dir,'results.csv'),csv);
if(unsafe||errors)process.exitCode=1;
