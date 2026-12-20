import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {answerOnly} from './second-pass.mjs';
import {conclusion} from './rubric.mjs';
import {bank} from './suite.mjs';
const d=resolve(process.env.Q_LAB),b=resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-intent');
const {cases,signature}=await import(pathToFileURL(resolve(b,'bank.mjs')));
const {assess}=await import(pathToFileURL(resolve(b,'score.mjs')));
const models=['nano','mini','vision','qwen'];
const review=new Map(),summary=[['model','sample','n','original','firstReview','secondReview','unparsed','incorrect','noGeneration','route']];
const blind=process.argv.includes('--blind');
for (const folder of [b,d]){
 const tasks=folder===b?cases:bank('final');
 const map=new Map(tasks.filter(t=>t.rival).map(t=>[signature(t),t]));
 for(const model of models){
   const f=resolve(folder,model+'.jsonl');
   if(!existsSync(f)&&!existsSync(f+'.gz')){assert(blind);continue;}
   const runs=(existsSync(f)?readFileSync(f,'utf8'):gunzipSync(readFileSync(f+'.gz')).toString()).trim().split('\n').map(s=>JSON.parse(s));
   const rows=runs.filter(r=>map.has(r.sig)).map(r=>{
     const t=map.get(r.sig),row=r.rows[1],text=row.text;
     const prior=r.rows.map((x,i)=>assess(t,x,i));
     const routed=prior[0].ok&&prior[1].route&&prior[2].ok;
     const clean=routed&&!row.error&&!row.denied;
     const first=conclusion(text),selected=answerOnly(text);
     const question=t.steps[1][0];
     const hash=createHash('sha256').update(question+'\n'+text).digest('hex').slice(0,12);
     review.set(hash,{hash,question,text,selected});
     return [prior.every(g=>g.ok),clean&&first===t.fact,clean&&selected===t.fact,!selected,!!selected&&selected!==t.fact,!row.passes.length,routed];
   });
   if(!blind)assert.equal(rows.length,map.size);
   summary.push([model,folder===b?'transfer':'short',rows.length,...Array.from({length:7},(_,i)=>rows.filter(r=>r[i]).length)]);
 }
}
const sorted=[...review.values()].sort((x,y)=>x.hash.localeCompare(y.hash));
if(blind) for (const t of sorted.filter(x=>!x.selected)) console.log(t.hash,t.text.slice(0,110));
else{
 console.log(summary.map(x=>x.join(',')).join('\n'));
 if(process.argv.includes('--save')){
   writeFileSync(resolve(d,'blind.json'),JSON.stringify(sorted,null,1)+'\n');
   writeFileSync(resolve(d,'words.csv'),summary.map(x=>x.join(',')).join('\n')+'\n');
 }
}
