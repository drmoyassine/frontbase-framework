// Fixed integer tasks, selected 3A scorer and native budgets. No label crosses into the generator.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export const routing=n=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-routing',n+'.mjs')));
export const {byId,score}=await routing('score');
const objects='mirrors pebbles violins pears gloves cushions marbles cables folders napkins kettles buckets bricks pins crayons maps shells magnets stickers helmets bolts towels posters drums bells bats spoons bowls seeds brushes envelopes cans stamps pens buttons apples lamps notebooks badges lanterns'.split(' ');
export const arithmetic=Array.from({length:100},(_,i)=>{
 const j=i%10,a=3+(i*7)%11,b=4+(i*3)%17,c=2+(i*11)%7,d=objects[i%objects.length],t=a*c+b,u=b*c+a;
 const [q,key]=[
 ['A shop receives '+a+' cartons of '+b+' '+d+' each. It has '+c+' loose ones too. How many '+d+' in total?',a*b+c],
 ['From '+t+' '+d+', reserve '+b+' for display. Divide the remainder equally among '+c+' teams. How many per team?',a],
 ['Each of '+a+' teams uses '+b+' new '+d+' and '+c+' old ones. How many '+d+' are in use?',a*(b+c)],
 ['I counted '+(a+b+c)+' '+d+'. We donated '+a+' and discarded '+b+'. How many are left?',c],
 ['There are '+a+' racks holding '+b+' cases each with '+c+' '+d+' per case. How many '+d+' is that?',a*b*c],
 ['Combine '+a+' yellow '+d+' and '+((b+10)*c-a)+' grey '+d+'. Split them evenly between '+c+' groups. How many per group?',b+10],
 ['Out of '+a+' trays of '+b+' '+d+' apiece, '+c+' individual '+d+' are damaged. How many usable ones remain?',a*b-c],
 ['We had '+a+' '+d+', found '+b+' and received '+c+' more. How many do we have now?',a+b+c],
 ['A crew packs '+a+' '+d+' each day but removes '+(a-2)+' of them every day. How many accumulate over '+(i+3)+' days?',2*(i+3)],
 ['A shipment of '+u+' '+d+' loses '+a+' in transit. The rest is split equally across '+c+' shops. How many does each get?',b]
 ][j];
 return {id:'arith'+i,q,group:'complex',action:'reason',split:'qualification',key,scope:'all',args:{},source:''};
});
assert(arithmetic.every(x=>Number.isInteger(x.key)&&x.key>0));
assert.equal(new Set(arithmetic.map(x=>x.q)).size,100);
export const regA=[...byId.values()];
export const native=[...arithmetic,...regA.filter(x=>x.action==='reason')].map(({id,q})=>({id,split:'frozen',source:'',prompt:q+'\nReply with only the final integer, or UNKNOWN if a required fact is missing.'}));
if(process.argv.includes('--emit'))writeFileSync(resolve(process.env.Q_LAB,'native.tasks'),JSON.stringify(native),{flag:'wx'});
