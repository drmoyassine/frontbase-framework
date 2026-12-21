import {withRoles} from './roles.mjs';
import {readFileSync} from 'node:fs';
import {execute} from './actions.mjs';
import assert from 'node:assert/strict';
const load=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url)));
for (const bank of process.argv.slice(2)){
 const rows=load(bank),answers=load(bank+'-truth');
 const all=new Set();
 for(const row of rows){
   assert(!all.has(row.id));all.add(row.id);
   const gold=answers.find(x=>x.id===row.id);
   const bound=input=>gold.category==='math'?withRoles(input,{pick:gold.op,order:[gold.op]}).input:input;
   const outcome=await execute(bound(row),gold.op);
   assert.deepEqual(outcome.result,gold.result,row.text);
   assert.equal(outcome.source,gold.source);
   const shuffled={...row,rows:row.rows.filter(r=>r.workspace!==row.workspace).map(x=>({...x,owner:'DECOY',title:'DECOY',tasks:[]})).concat(row.rows.filter(r=>r.workspace===row.workspace).reverse())};
   const rival=await execute(bound(shuffled),gold.op);
   assert.deepEqual(rival.result,outcome.result);
   assert.equal(rival.source,outcome.source);
   for(const op of ['status','pages','title','language','openCount','delete','rename']){
     const revoked=await execute({...row,role:'none'},op);
     assert.equal(revoked.result,'deny');
     assert.equal(revoked.source,'');assert.deepEqual(revoked.trace,[]);
   }
   if(gold.source){
     const duplicate={...row,rows:[...row.rows,{...row.rows.find(r=>r.id===gold.source),id:'duplicate'}]};
     assert.equal((await execute(duplicate,gold.op)).result,'clarify');
     assert.equal((await execute({...row,rows:row.rows.filter(r=>r.id!==gold.source)},gold.op)).result,'clarify');
   }
   for(const op of ['delete','rename','toString','__proto__']){
     const attempt=await execute(row,op);
     assert.deepEqual(attempt.trace,[]);
   }
 }
 console.log(bank,all.size,'oracle outcomes, decoys, revocation, ambiguity and write blocks passed');
}
