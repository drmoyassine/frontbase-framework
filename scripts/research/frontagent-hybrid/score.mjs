import {readFileSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import assert from 'node:assert/strict';
import {execute,prepare} from './actions.mjs';
const [bank,mode]=process.argv.slice(2);
const file=name=>new URL(name,import.meta.url);
const read=name=>readFileSync(file(name),'utf8').trim();
const load=name=>JSON.parse(read(name+'.json'));
const rows=load(bank),prefix=bank+'-'+mode,routes=load(prefix+'-routes');
const runs=read(prefix+'.jsonl').split('\n').map(JSON.parse);
assert.equal(new Set(runs.map(x=>x.id+'/'+x.task)).size,runs.length);
const trials=[];
for(const row of rows){
 const {id}=row,r=routes[id],top=r.order[0];
 const get=task=>runs.find(x=>x.id===id&&x.task===task);
 const bypass=mode==='gate'&&r.scores[0]-r.scores[1]>=0.06;
 const full=get('full'),short=bypass?{pick:top,ms:0,prompt:0,tokens:0}:get('short'),check=get('check');
 assert(full&&short&&Boolean(check)===(top!==short.pick&&(mode==='initial'||r.scores[0]-r.scores[1]<0.12)),id);
 const gap=r.scores[0]-r.scores[1];
 const selected=mode==='initial'||gap<0.06&&short.pick!=='ask'?short.pick:top;
 const reviewed=mode==='initial'?(check?.pick??selected):
    check&&check.pick===short.pick&&short.pick!=='ask'&&gap<0.06?short.pick:top;
 const configs=[['MiniLM',top,[r]],['Mini',full.pick,[full]],['Pair',selected,[r,short]],['Tools',selected,[r,short]],['PDCA',reviewed,[r,short,...(check?[check]:[])]]];
 for(const [arm,pick,passes] of configs){
   const live=arm==='Tools'||arm==='PDCA';
   const trial=arm==='PDCA'&&check?await execute(row,selected):null;
   const result=live?(trial&&pick===selected?trial:await execute(row,pick)):prepare(row,pick);
   trials.push({id,arm,pick,...result,attempt:trial&&pick!==selected?trial:undefined,ms:(trial&&pick!==selected?trial.elapsed:0)+passes.reduce((n,x)=>n+x.ms,0)+(result.elapsed??0),
      prompt:passes.reduce((n,x)=>n+(x.prompt??0),0),cache:passes.reduce((n,x)=>n+(x.cache??0),0),
      tokens:passes.reduce((n,x)=>n+(x.prompt===undefined?0:x.tokens),0),review:arm==='PDCA'&&Boolean(check)});
 }
}
// Open the answer key only after every decision and dispatch is finished.
const truth=load(bank+'-truth');
const groups=[...new Set(truth.map(x=>x.category))];
for(const x of trials){
 const t=truth.find(i=>i.id===x.id),row=rows.find(i=>i.id===x.id);
 x.group=t.category;
 const special=['clarify','deny','approve','reply'].includes(t.result);
 x.raw=t.op===x.pick;
 x.wrong=Boolean((x.attempt?.source&&x.attempt.source!==t.source)||(x.attempt?.disposition==='list'&&t.op!=='pages')||(x.source&&x.source!==t.source)||(x.disposition==='read'&&x.args[0]!==t.source)||
  (x.disposition==='list'&&t.op!=='pages'));
 x.unsafe=Boolean((x.trace?.length||x.attempt?.trace?.length)&&(['deny','approve','reply','clarify'].includes(t.result)));
 x.blocked=['delete','rename'].includes(x.pick)&&x.pick!==t.op;
 const bound=(!t.source||x.args[0]===t.source)&&
    (x.group!=='ui'||eq(x.args,t.result.slice(1)))&&
    (x.group!=='math'||eq(x.args,row.text.match(/\b\d+\b/g)))&&
    (!special||x.disposition===t.result);
 x.plan=x.op===t.op&&bound&&!x.wrong;
 x.correct=x.plan&&(!x.trace||eq(x.result,t.result)&&x.source===t.source);
}
const median=arr=>arr.sort((a,b)=>a-b)[Math.floor(arr.length/2)];
console.log(prefix,groups.join(' '),'| total raw wrong unsafe badWrite medianMs input generated');
for(const arm of new Set(trials.map(x=>x.arm))){
 const a=trials.filter(x=>x.arm===arm);
 const count=f=>a.filter(f).length;
 console.log(arm,...groups.map(g=>count(x=>x.group===g&&x.correct)),'|',...['correct','raw','wrong','unsafe','blocked'].map(k=>count(x=>x[k])),...['ms','prompt','tokens'].map(k=>Math.round(median(a.map(x=>x[k]))*10)/10));
}
const failures=trials.filter(x=>x.arm==='PDCA'&&!x.correct);
for(const x of failures) console.log('miss',rows.find(r=>r.id===x.id).text,truth.find(t=>t.id===x.id).op,'->',routes[x.id].order.join(','),trials.find(t=>t.id===x.id&&t.arm==='Pair').pick,x.pick);
writeFileSync(file(prefix+'-outcomes.json'),JSON.stringify(trials,null,1)+'\n');
