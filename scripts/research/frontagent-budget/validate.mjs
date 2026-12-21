// Check every available action independently of inference. No model needed.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const load=file=>import(pathToFileURL(resolve(file)));
const {execute}=await load('scripts/frontagent-reasoning-tool.mjs');
const {choices}=await load('scripts/frontagent-reasoning-cases.mjs');
const {operation,isolate}=await load('scripts/frontagent-selection-policy.mjs');
const {integerArithmetic}=await load('packages/console/src/components/agent/system1Requests.ts');
const read=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url)));
const prior=[...Object.values(read('valid')).filter(Array.isArray).flat(),...read('hold')];
const norm=q=>q.toLowerCase().replace(/\d+/g,'#');
const seen=new Set(prior.map(row=>norm(row.q)));
for(const bank of ['pilot','refine','challenge']){
 let menus=0,named=0;
 const x=read(bank),y=read(bank+'-keys');assert.equal(x.length,y.length);
 const unique=new Set(),observed=[];
 for(const [i,r] of x.entries()){
   const {id,query}=isolate(r.text);
   observed.push(id);assert.equal(query,r.q);assert.equal(query,y[i].q);assert.equal(id,y[i].source);
   assert(!seen.has(norm(query)),query);
   assert.deepEqual(Object.keys(r),['text','q','labels']);
   unique.add(norm(query));
   if(id){
     named++;
     const [head,a,b]=r.text.split('\n');
     assert.deepEqual(isolate([head,b,a].join('\n')),{id,query});
     assert.equal(isolate([head,a,a].join('\n')),null);
     const rival=id==='A'?b:a;
     assert.equal(isolate([head,rival].join('\n')),null);
   }
   const allowed=Object.values(choices(query)).filter(x=>!execute(x,query,integerArithmetic).issue);
   assert.deepEqual(Object.values(r.labels),allowed);
   for(const [op,expr] of Object.entries(r.labels)){
     const v=execute(expr,query,integerArithmetic);
     assert.equal(v.issue,undefined);assert.equal(operation(expr),op);
     if(op===y[i].key)assert.equal(v.answer,y[i].value);
     menus++;
   }
   assert(Object.hasOwn(r.labels,y[i].key));
 }
 writeFileSync(new URL(bank+'-scope.json',import.meta.url),JSON.stringify(observed));
 for(const u of unique)seen.add(u);
 console.log(bank,x.length,'rows',unique.size,'unique after masking numbers',menus,'actions',named,'rival checks');
}
