import {format} from './data.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const src=f=>import(pathToFileURL(resolve(f)));
const {isolate,operation}=await src('scripts/frontagent-selection-policy.mjs');
const {execute}=await src('scripts/frontagent-reasoning-tool.mjs');
const {integerArithmetic}=await src('packages/console/src/components/agent/system1Requests.ts');
const prior=process.env.PREVIOUS_LAB||'../sprint30b';
const read=file=>JSON.parse(readFileSync(resolve(fileURLToPath(new URL('.',import.meta.url)),prior,file+'.json')));
const norm=x=>x.toLowerCase().replace(/\d+/g,'#');
const seen=new Set([...Object.values(read('valid')).filter(Array.isArray).flat(),...['hold','pilot-keys','refine-keys','challenge-keys'].flatMap(read)].map(r=>norm(r.q)));
const ops={
 '+':['add',(a,b)=>a+b],'-':['subtract',(a,b)=>a-b],'*':['multiply',(a,b)=>a*b],'/':['divide',(a,b)=>a/b],
 '*+':['multiply then add',(a,b,c)=>a*b+c],'*-':['multiply then subtract',(a,b,c)=>a*b-c],
 '+*':['add then multiply',(a,b,c)=>(a+b)*c],'-/':['subtract then divide',(a,b,c)=>(a-b)/c],
 '++':['add twice',(a,b,c)=>a+b+c],'**':['multiply twice',(a,b,c)=>a*b*c],
 '--':['subtract twice',(a,b,c)=>a-b-c],'+/':['add then divide',(a,b,c)=>(a+b)/c],'?':['unknown',()=>null]
};
export function freeze(name,banks,domains,seed){
 const draw=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*n);
 const rows=[];
 const batch=banks[0].length;
 for(const [group,g] of banks.entries()){
   assert.equal(g.length,batch);
   for(const [i,[op,query,fact]] of g.entries())for(const [j,[u,z,bundle,team,target,other,place]] of domains.entries()){
     const triple=(query+(fact||'')).includes('{c}');
     // Match the candidate menu across all operations of a given arity.
     const c=3+draw(4),b=triple?c*(2+draw(3)):5+draw(12),a=b*(4+draw(8));
     const fill=(s,x=a)=>s.replace(/\{(\w+)\}/g,(_,k)=>({u,z,bundle,team,target,place,a:x,b,c})[k]??assert.fail(k));
     let text=fill(query),source='';
     if(fact){
       source=draw(2)?'A':'B';
       const matches=[target+': '+fill(fact),other+': '+fill(fact,(i+j)%4===0?a:a+b)];
       if(source==='B')matches.reverse();
       text+='\nA '+matches[0]+'\nB '+matches[1];
     }
     rows.push([name+'-'+group+'-'+i+'-'+j,text,ops[op][1](a,b,c),ops[op][0],source]);
   }
 }
 const scored=format(rows),blind=[];
 let rivals=0,actions=0;
 for(const r of scored){
    const {q,labels,text,source}=r;
    assert(!seen.has(norm(q)),q);seen.add(norm(q));
    const scope=isolate(text);assert.equal(scope.id,source);assert.equal(scope.query,q);
    if(source){
      rivals++;
      const [request,x,y]=text.split('\n');
      assert.deepEqual(isolate([request,y,x].join('\n')),scope);
      assert.equal(isolate([request,x,x].join('\n')),null);
      assert.equal(isolate([request,source==='A'?y:x].join('\n')),null);
      assert.equal(isolate([request,x,y.replace(/B \w+:/,'B '+x.split(' ')[1])].join('\n')),null);
    }
    assert.equal(Object.keys(labels).length,(q.match(/\d+/g).length===3?9:5),q);
    for(const [op,expression] of Object.entries(labels)){
       const o=execute(expression,q,integerArithmetic);
       assert.equal(o.issue,undefined);assert.equal(operation(expression),op);
       if(op===r.key)assert.equal(o.answer,r.value);
       actions++;
    }
    blind.push({q,labels,source:scope.id});
 }
 for(const [suffix,value] of [['',blind],['-keys',scored]]){
   const data=JSON.stringify(value);
   writeFileSync(new URL(name+suffix+'.json',import.meta.url),data);
   console.log(name+suffix,scored.length,rivals,actions,createHash('sha256').update(data).digest('hex'));
 }
}
export const pilot=[
 [
 ['+','The help desk closed {a} chats before lunch and {b} later. Give the number it closed today.'],
 ['-','A florist expects {a} bulbs. So far {b} have sprouted. How many have yet to sprout?'],
 ['*','The lab repeats a run {a} times. Each run creates {b} images. How many images result?'],
 ['/','We rolled {a} towels into lots holding {b} apiece. How many lots did we make?']
 ],[
 ['*-','A machine makes {a} plates per shift over {b} shifts. We reject {c} plates from that output. How many good plates?'],
 ['+/','We have {a} travel bags plus {b} sports bags for {c} teams. In a fair split how many bags will a team get?'],
 ['+*','At a stop the band performs {a} songs and {b} dances. Count all performances across {c} identical stops.'],
 ['--','After loading {a} chairs onto a truck, we remove {b} from it, then another {c}. How many still on board?']
 ],[
 ['+','Combined headcount for {target}?','{a} delegates along with {b} aides'],
 ['*','How many notes were played in {target}?','{a} scales with {b} notes in each'],
 ['/','What is the yield per plot in {target}?','{a} melons from {b} equally productive plots'],
 ['-','Number of vacant stalls in {target}?','{a} stalls with {b} in use']
 ],[
 ['?','The help desk closed {a} chats before lunch and {b} later. How many needed an interpreter?'],
 ['?','A florist expects {a} bulbs. So far {b} have sprouted. How many will flower tomorrow?'],
 ['?','The lab repeats a run {a} times. Each run creates {b} images. How much disk space is used?'],
 ['?','We rolled {a} towels into lots holding {b} apiece. How many towels were blue?']
 ]
];
export const demo=[['','','','','Pax','Paxford','']];
if(process.argv.includes('--pilot'))freeze('trial',pilot,demo,703128);
