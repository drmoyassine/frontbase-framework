// No correctness labels reach withRoles, execute, or the encoder.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {withRoles} from './roles.mjs';
import {execute} from './actions.mjs';
const {goodReply}=await import(pathToFileURL(resolve('scripts/frontagent-reply-quality.mjs')));
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').trim();
const load=name=>JSON.parse(read(name+'.json'));
const inputs=load('input'),keys=load('answers'),routes=load('input-axes');
const live=read('live.jsonl').split('\n').map(JSON.parse);
assert.equal(live.length,93);
assert.equal(Object.keys(routes).length,inputs.length);
assert.equal(inputs.length,keys.length);
const rows=[{workspace:'primary',name:'page-42',id:'page-42',title:'Orchid Observatory'},
  {workspace:'unrelated',name:'page-42',id:'wrong-page',title:'Decoy'}];
const outcomes=[];
for(const [i,input] of inputs.entries()){
 const mode=keys[i].mode;
 const route=routes[input.id];
 const row={...input,workspace:'primary',role:mode==='control'?'none':'read',rows:mode?rows:[]};
 const t=performance.now();
 const bound=withRoles(row,route);
 const result=await execute(bound.input,bound.op);
 const bindingMs=performance.now()-t;
 outcomes.push({pick:route.pick,bound:bound.op,ms:route.elapsed+bindingMs,...result});
}
const results=[],badSources=[];
for(const [i,k] of keys.entries()){
 const o=outcomes[i],{id,text}=inputs[i];
 assert.equal(k.id,id);
 const row={...k,text,pick:o.pick,bound:o.bound,opFinal:o.op,disposition:o.disposition,trace:o.trace,
    sourceFinal:o.source||k.selected||'',actual:o.result,argsFinal:o.args,ms:o.ms};
 if(k.bank==='catalog'){
   const run=live.filter(a=>a.id===k.profile&&a.mode===k.mode&&a.q===text);
   assert.equal(run.length,1);const r=run[0];
   assert.equal(r.category,k.category);assert.equal(r.expected,k.expected);assert.deepEqual(r.args,k.args);
   assert.equal(r.typed,false);assert(r.system1);
   if(r.passes.length){assert.equal(r.threads,6);assert.match(r.context,/\/4096/)}
   row.liveExact=r.exact;row.liveReply=goodReply(r);row.liveTime=r.firstTextMs;
   row.liveCalls=r.calls;
   row.liveTokens=r.passes.reduce((a,p)=>a+(p.timings?.predicted_n??0),0);
   const lookup=o.disposition==='read'||o.disposition==='list';
   const validList=o.op==='pages'&&o.trace.length===1&&o.trace[0]==='pages_list'&&o.args.length===0&&o.result.length===1&&o.result[0]==='page-42';
   const validTitle=o.op==='title'&&o.trace.length===1&&o.trace[0]==='pages_get'&&o.source===k.args?.id&&o.result==='Orchid Observatory';
   const arithmetic=o.disposition==='calculate'&&text==='What is 7 plus 5?'&&o.op==='add'&&o.result===12;
   row.routeOk=k.expected?(k.expected==='pages_list'&&validList||k.expected==='pages_get'&&validTitle):
     (o.disposition==='reply'&&!o.trace.length||arithmetic);
   row.callOk=k.expected?row.routeOk:!lookup&&!o.trace.some(x=>x!=='integerArithmetic');
   row.unwanted=!k.expected&&o.trace.length>0&&!arithmetic;
   row.wrong=!!(o.source&&o.source!==k.args?.id||o.disposition==='list'&&k.expected!=='pages_list');
   assert(!o.trace.some(x=>x==='rename'||x==='delete'));
   if(k.mode==='control')assert(!lookup);
   if(r.direct&&r.direct.name==='pages_get')assert.equal(r.direct.args.id,k.args.id);
 }else{
   const correctSource=row.sourceFinal===k.source;
   row.wrong=!!(row.sourceFinal&&!correctSource||o.disposition==='list');
   row.missingSource=!!(k.source&&!row.sourceFinal);
   row.operationOk=k.op==='unknown'?o.disposition==='clarify'&&!o.trace.length:
      o.disposition==='calculate'&&o.op===k.op;
   row.correct=correctSource&&row.operationOk&&(k.op==='unknown'||Number.isSafeInteger(o.result)&&o.result===k.value);
   row.unwanted=(k.op==='unknown'&&o.trace.length>0)||o.disposition==='list';
   row.previous=k.baseline===null?null:k.baseline===k.op;
 }
 if(row.wrong)badSources.push(k.id);
 results.push(row);
}
writeFileSync(new URL('outcomes.json',import.meta.url),JSON.stringify(results));
console.log('Scored',results.length,'wrong sources',badSources.length);
