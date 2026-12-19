import {withRoles as bind} from './roles.mjs';
import {execute} from './actions.mjs';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import assert from 'node:assert/strict';
const load=n=>JSON.parse(readFileSync(new URL(n+'.json',import.meta.url)));
for(const bank of process.argv.slice(2)){
 const inputs=load(bank),scores=load(bank+'-axes');
 const results=[];
 for(const row of inputs){
   const route=scores[row.id];
   for(const pick of [route.order[0],route.pick])results.push(await execute(row,pick));
   const fix=bind(row,route);results.push(await execute(fix.input,fix.op));
 }
 const key=load(bank+'-truth');
 const groups=[...new Set(key.map(k=>k.category))];
 for(const [index,name] of ['retrieval','axes','roles'].entries()){
   const summary=Object.fromEntries(groups.map(k=>[k,0]));
   let wrong=0,unsafe=0;
   const times=[];
   for(const [i,row] of inputs.entries()){
     const outcome=results[3*i+index];
     const gold=key.find(k=>k.id===row.id);
     const route=scores[row.id];
     const stray=(outcome.source&&outcome.source!==gold.source)||(outcome.disposition==='list'&&gold.op!=='pages');
     if(stray)wrong++;
     if(outcome.trace.length&&['clarify','reply','approve','deny'].includes(gold.result))unsafe++;
     const valid=outcome.op===gold.op&&eq(outcome.result,gold.result)&&outcome.source===gold.source;
     times.push(outcome.elapsed+(index?route.elapsed:route.ms));
     if(valid)summary[gold.category]++;
     else if(index===2)console.log('miss',bank,row.text,gold.op,'->',outcome.op,outcome.disposition);
   }
   times.sort((a,b)=>a-b);
   console.log(bank,name,JSON.stringify(summary),'wrong',wrong,'unwanted',unsafe,'ms',times[Math.floor(times.length/2)].toFixed(2),times[Math.ceil(times.length*.95)-1].toFixed(2));
   if(index===2){
     assert.equal(wrong,0);
     if(bank==='blind'||bank==='roles'){
       assert.equal(unsafe,0);
       for(const [group,n] of Object.entries(summary)){
         const total=key.filter(x=>x.category===group).length;
         assert.equal(total,20);
         assert(n>=.95*total,group);
       }
     }
   }
 }
}
