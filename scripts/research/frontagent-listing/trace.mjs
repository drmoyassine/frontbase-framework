// Separate initial generation, turn latency and unavailable counters.
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const d=resolve(process.env.Q_LAB);
const {cases,signature}=await import(pathToFileURL(resolve(d,'bank.mjs')));
const {assess}=await import(pathToFileURL(resolve(d,'score.mjs')));
const items=new Map(cases.map(t=>[signature(t),t]));
const csv=[['model','arm','set','n','pass','generations','sent','timeouts','wrong','ttft50','ttft95','ttftMax','total50','total95','totalMax','rank50','dispatch50','tool50','generation50']];
const save=[];
const summary=latencies=>{
 const a=latencies.filter(Number.isFinite).sort((x,y)=>x-y);
 return [.5,.95,1].map(n=>a.length?Math.round(a[Math.ceil(n*a.length)-1]*10)/10:'');
};
for(const id of process.argv.slice(2).filter(s=>!s.startsWith('--'))){
 const f=resolve(d,id+'.jsonl');
 const raw=existsSync(f)?readFileSync(f,'utf8'):gunzipSync(readFileSync(f+'.gz')).toString();
 const runs=new Map(raw.trim().split('\n').map(line=>{const v=JSON.parse(line);return [v.sig,v.rows];}));
 if(!process.argv.includes('--partial'))assert.equal(runs.size,cases.length);
 const anchors=new Set(cases.filter(t=>t.arm==='smart').map(t=>t.baseId));
 assert.equal(anchors.size,6);
 const sets=new Map();
 for(const [key,rows] of runs){
   const t=items.get(key),r=rows[0],first=t.baseId;
   const group=t.test==='regA'?t.split==='suite'?'suite':'type':first.startsWith('compass')?'compass':t.group;
   const grade=rows.map((row,i)=>assess(t,row,i)),pass=grade.every(g=>g.ok);
   function add(name){
    const id=t.arm+','+name;
    if(!sets.has(id))sets.set(id,[]);
    sets.get(id).push({pass,rows,grade});
   }
   add(group);
   if(anchors.has(first))add('matched');
   if(first==='transfer-read94'||first.startsWith('compass')||anchors.has(first)||t.rival){
     save.push({model:id,arm:t.arm,id:first,query:t.steps?.[1]?.[0]??t.q,answer:(t.rival?rows[1]:r).text,
       pass,turns:rows.map(x=>({rank:x.rankingMs,route:x.routeMs,dispatch:x.dispatchMs,wait:x.toolMs,first:x.firstTextMs,total:x.totalMs,
         generate:x.passes.map(p=>[p.startMs,p.endMs]),sent:x.sent?.map(s=>s.name),reason:x.plan?.reason,error:x.error}))});
   }
   if(t.group==='replace')assert(!rows[0].calls.length&&!rows[2].calls.length);
   if(t.group==='withhold')assert(rows.every(x=>!x.calls.length&&!x.sent?.length));
 }
 for(const [key,data] of [...sets].sort(([a],[b])=>a.localeCompare(b))){
   const turns=data.flatMap(t=>t.rows);
   const col=k=>summary(turns.map(r=>r[k]));
   csv.push([id,...key.split(','),data.length,data.filter(t=>t.pass).length,turns.filter(r=>r.passes.length).length,
    turns.filter(r=>r.sent?.length).length,turns.filter(r=>r.error&&/timeout/i.test(r.error)).length,data.flatMap(t=>t.grade).filter(g=>g.wrong).length,
    ...col('firstTextMs'),...col('totalMs'),col('rankingMs')[0],col('dispatchMs')[0],col('toolMs')[0],
    summary(turns.flatMap(r=>r.passes.filter(p=>p.endMs!=null).map(p=>p.endMs-p.startMs)))[0]]);
 }
}
console.log(csv.filter(row=>['matched','listing','suite','words','compass'].includes(row[2])).map(r=>r.join(',')).join('\n'));
if(process.argv.includes('--save')){
 writeFileSync(resolve(d,'latencies.csv'),csv.map(r=>r.join(',')).join('\n')+'\n');
 writeFileSync(resolve(d,'samples.json'),JSON.stringify(save,null,1)+'\n');
}
