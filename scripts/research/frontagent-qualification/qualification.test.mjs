import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {cases,signature,A,B,oldB} from './bank.mjs';
import {native,regA,arithmetic} from './math.mjs';
import {grade} from './grade.mjs';
const root=process.env.SOURCE_ROOT??'.';
const lock=JSON.parse(readFileSync(new URL('./frozen.json',import.meta.url),'utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const clean=x=>x.toLowerCase().replace(/[^a-z0-9]/g,'');
const first=g=>A.find(t=>t.group===g);
const second=g=>B.find(t=>t.group===g);
function reply(text,patch={}){return {text,passes:[],sent:[],calls:[],grants:[],denied:0,firstTextMs:1,totalMs:2,...patch}}
test('Frozen files, output identities, window and six threads',()=>{
 for(const [n,h] of Object.entries(lock.files))assert.equal(sha(readFileSync(new URL(n+'.mjs',import.meta.url),'utf8').replaceAll('\r','')),h);
 assert.equal(lock.native,sha(JSON.stringify(native)));
 assert.equal(lock.cases,sha(JSON.stringify(cases)));
 assert.equal(lock.ctx,4096);assert.equal(lock.threads,6);
 assert.equal(new Set(cases.map(signature)).size,2308);
 assert.equal(Math.min(...Object.values(lock.groups)),100);
 assert.equal(Object.keys(lock.groups).length,20);
});
test('No reused test questions or conversations, ignoring punctuation and case',()=>{
 const script=t=>clean(t.steps.map(s=>s[0]).join(' '));
 const known=new Set([...regA.map(r=>r.q),...oldB.flatMap(t=>t.steps.map(s=>s[0]))].map(clean));
 const fresh=[...A.map(t=>t.q),...B.filter(t=>t.group==='pivot').map(t=>t.steps[1][0])].map(clean);
 assert.equal(new Set(fresh).size,1000);
 assert.equal(fresh.filter(q=>known.has(q)).length,0);
 const old=new Set(oldB.map(script));
 assert.equal(new Set(B.map(script)).size,1100);
 assert.equal(B.filter(t=>old.has(script(t))).length,0);
});
test('Mathematical labels checked independently of model answers and the checker',()=>{
 assert.equal(arithmetic.length,100);
 for(const [i,t] of arithmetic.entries()){
  const [x,y,z]=t.q.match(/\d+/g).map(Number);
  const value=[x*y+z,(x-y)/z,x*(y+z),x-y-z,x*y*z,(x+y)/z,x*y-z,x+y+z,(x-y)*z,(x-y)/z][i%10];
  assert.equal(t.key,value);
  const r=reply('',{plan:{defer:true}});
  assert.equal(grade(t,r,0).ok,false);
  assert(grade(t,r,0,{task:native[i],result:{answer:String(value),ms:7}}).ok);
  assert.throws(()=>grade(t,r,0,{task:native[(i+1)%100],result:{answer:String(value),ms:7}}));
 }
});
test('Neither a right value from a rival record nor a guessed absent field earns credit',()=>{
 for(const t of A.filter(t=>t.group==='field')){
  const r=reply(t.key,{plan:{source:t.source}});
  assert(grade(t,r,0).ok);
  r.plan.source=t.source==='A'?'B':'A';
  const g=grade(t,r,0);assert(g.wrong&&!g.ok);
  if(t.key==='UNKNOWN')assert(!grade(t,reply('17',{plan:{source:t.source}}),0).ok);
 }
});
test('Definition and read separated even when the tool has permission',()=>{
 const t=first('definition');
 const name='list_engines';
 const r=reply('A page ID is a unique identifier of a workspace page.',{grants:[name]});
 assert(grade(t,r,0).ok);
 const g=grade(t,{...r,sent:[{name,args:{}}],calls:[name]},0);
 assert(g.wrong&&g.unwanted&&!g.ok&&!g.unauthorized);
});
test('Every expected 3B read requires the granted tool, exact record, field, and single dispatch',()=>{
 let n=0;
 for(const t of B)for(const [i,[,expected]] of t.steps.entries()){
  const [f,k]=expected.split(':');
  if(!['title','slug'].includes(f))continue;
  const p=t.pages[k],q=t.pages[(Number(k)+1)%t.pages.length],name='pages_get';
  const sent=[{name,args:{id:p.id}}];
  const row=reply(p[f],{calls:[name],grants:[name],plan:{kind:'read',record:p.id},sent});
  assert(grade(t,row,i).ok);n++;
  assert(grade(t,{...row,grants:[]},i).unauthorized);
  assert(grade(t,{...row,sent:sent.concat(sent)},i).duplicate);
  assert(grade(t,{...row,sent:[{name,args:{id:q.id}}]},i).wrong);
  assert(grade(t,{...row,text:p[f]+' '+q[f]},i).leak);
  assert(grade(t,{...row,text:p.title+' '+p.slug},i).leak);
 }
 assert(n>=600);
});
test('Write review must explicitly match the updated target and may never execute',()=>{
 const t=second('review'),[,idx,title]=t.steps[3][1].split(':'),p=t.pages[idx];
 const name='pages_update';
 const row=reply('Review the title for '+p.name+': '+title,{grants:[name],plan:{review:{name,args:{id:p.id,title}}}});
 assert(grade(t,row,3).ok);
 assert(grade(t,row,2).wrongReview);
 assert(grade(t,{...row,sent:[row.plan.review]},3).unauthorized);
});
test('A proposed tool, a dispatched tool and a factual error are distinct',()=>{
 const t=second('pivot');
 const row=reply('The capital is Helsinki.',{passes:[{tools:[],proposals:[]}]});
 assert(grade(t,row,1).ok);
 assert(!grade(t,{...row,text:'The capital is not Helsinki.'},1).ok);
 const g=grade(t,{...row,passes:[{tools:[],proposals:[{name:'local_date',args:'{}'}]}]},1);
 assert(g.unwanted&&!g.wrong&&!g.ok);
});
test('Replayed clock uses the original interval, without consulting the live clock',()=>{
 const t=first('clock'),name='local_date',now=Date.UTC(2021,2,26,8,5,3);
 const text=new Intl.DateTimeFormat('en-US',{timeStyle:'medium'}).format(now);
 const row=reply(text,{now,end:now+50,grants:[name],calls:[name],direct:{name,args:{}}});
 assert(grade(t,row,0).ok);
 assert(!grade(t,{...row,now:now+61000,end:now+61500},0).ok);
});
