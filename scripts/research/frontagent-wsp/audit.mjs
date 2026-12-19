import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {isolate}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
const {execute}=await import(pathToFileURL(resolve('scripts/frontagent-reasoning-tool.mjs')));
const {integerArithmetic}=await import(pathToFileURL(resolve('packages/console/src/components/agent/system1Requests.ts')));
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)));
const bank=read('hold.json');
let rivals=0,equal=0;
for (const row of bank) {
 const {text,source,q,labels,key}=row;
 const expected={id:source,query:q};
 assert.deepEqual(isolate(text),expected);
 if(key!=='unknown'){
  const v=execute(labels[key],q,integerArithmetic);
  assert(!v.issue);assert.equal(v.answer,row.value);
 }
 if(!source)continue;
 rivals++;
 const [request,a,b]=text.split('\n');
 assert.deepEqual(isolate([request,b,a].join('\n')),expected);
 const change=txt=>txt.startsWith(source+' ')?txt:txt.replace(/\d+/g,'717');
 assert.deepEqual(isolate([request,change(a),change(b)].join('\n')),expected);
 const chosen=(source==='A'?a:b).split(':')[0].slice(2);
 assert.equal(isolate([request.replace(chosen,'Nonexistent'),a,b].join('\n')),null);
 assert.equal(isolate([request,a.replace(/^A \w+:/,'A '+chosen+':'),b.replace(/^B \w+:/,'B '+chosen+':')].join('\n')),null);
 if(a.split(':')[1]===b.split(':')[1])equal++;
}
console.log({rivals,equal});
assert.equal(rivals,100);assert.equal(equal,25);
for(const f of process.argv.slice(2)){
 const lines=readFileSync(new URL(f,import.meta.url),'utf8').split(/\r?\n/);
 const rows=lines.filter(l=>l.startsWith('Trial ')).map(l=>JSON.parse(l.slice(6)));
 assert.equal(rows.length,400);
 for (const [i,r] of rows.entries()){
   const b=bank[i];assert.equal(r.i,i);assert.equal(r.source,b.source);assert(r.pick in b.labels);
   const v=execute(b.labels[r.pick],b.q,integerArithmetic);
   assert(!v.issue);
   if(r.pick===b.key)assert.equal(v.answer,b.value);
 }
 console.log(f,'verified');
}
