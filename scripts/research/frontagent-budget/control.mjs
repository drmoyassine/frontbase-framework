// Historical rule control. It cannot alter or authorize a model decision.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {verifyRelations,isolate}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
const load=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url)));
const measured=new Set(load('indices'));
const controls=[],review=[];
for(const bank of ['pilot','refine','challenge']){
 const blind=load(bank);
 const pending=[];
 for(const [i,r] of blind.entries()){
   const {id,query}=isolate(r.text);
   assert.equal(query,r.q);
   const choice=verifyRelations(query);
   const pick=!choice?'unresolved':!Object.hasOwn(r.labels,choice)?'invalid':choice;
   if(['unresolved','invalid'].includes(pick)){
     pending.push(i);
     if(bank==='challenge'&&!measured.has(i))review.push(i);
   }
   controls.push([bank,i,id,pick].join(','));
 }
 const keys=load(bank+'-keys'),scores=[0,0,0,0];
 for(const [i,k] of keys.entries()){
   const row=controls[controls.length-keys.length+i].split(',');
   assert.equal(row[2],k.source);if(k.key===row[3])scores[k.group]++;
 }
 console.log(bank,scores,'unresolved or invalid',pending.length);
}
writeFileSync(new URL('control.csv',import.meta.url),'bank,i,source,pick\n'+controls.join('\n')+'\n');
writeFileSync(new URL('pending-ids.json',import.meta.url),JSON.stringify(review));
const challenge=load('challenge');
const content=JSON.stringify(review.map(i=>challenge[i]));
writeFileSync(new URL('pending.json',import.meta.url),content);
console.log(review.length,'independent remaining',createHash('sha256').update(content).digest('hex'));
