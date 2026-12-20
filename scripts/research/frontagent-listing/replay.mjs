// Offline delta replay. Use the newer recordings for each changed prompt.
// Reuse a previous trace only when no new list branch applies to any turn.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {bank} from './suite.mjs';
import {decideList} from './list-route.mjs';
import {conclusion} from './rubric.mjs';
const root=process.env.SOURCE_ROOT??'.',lab=resolve(process.env.Q_LAB);
const a=resolve(root,'scripts/research/frontagent-qualification'),b=resolve(root,'scripts/research/frontagent-intent');
const load=(d,f)=>import(pathToFileURL(resolve(d,f+'.mjs')));
const {cases,signature}=await load(a,'bank'),before=await load(b,'bank');
const {grade}=await load(a,'grade'),{assess}=await load(b,'score');
const {native}=await load(a,'math'),{route}=await load(b,'intent');
const {parseRead}=await import(pathToFileURL(resolve(root,'packages/console/src/components/agent/system1Requests.ts')));
const all=[...cases,...before.fresh];
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
assert.equal(all.length,3108);
assert.equal(new Set(all.map(signature)).size,all.length);
const catalog=['pages_list','styles_list','list_engines'].map(name=>({name,write:false}));
catalog.push(...['page','theme','edge engine'].map((label,i)=>({name:['pages_get','styles_get','engine_info'][i],label:'Get '+label,write:false})));
const registry={profile:{systemPrompt:'test',tools:catalog.map(t=>t.name),skills:[]},defaultPrompt:'test',tools:catalog};
const changed=new Set();
for(const t of all)for(const [q] of t.steps??[[t.q]]){
    if(decideList(q,catalog,registry,parseRead,'parser'))changed.add(signature(t));
}
console.log('affected',changed.size,[...changed].slice(0,3));
const tasks=bank('final');
assert.deepEqual(changed,new Set(tasks.filter(t=>t.arm==='parser'&&t.baseId.startsWith('transfer-read')).map(t=>t.test+'/'+t.baseId)));
const replacement=new Set(tasks.filter(t=>t.test==='regA').map(t=>t.test+'/'+t.baseId));
assert.equal(replacement.size,38);
function rows(d,m){
 const p=resolve(d,m+'.jsonl');
 return (existsSync(p)?readFileSync(p,'utf8'):gunzipSync(readFileSync(p+'.gz')).toString()).trim().split('\n').map(s=>JSON.parse(s));
}
function read(d,m,bank){
 const expected=digest(bank),signatures=new Set(bank.map(signature));
 assert.equal(expected,JSON.parse(readFileSync(resolve(d,'frozen.json'))).cases);
 const map=new Map();
 for(const r of rows(d,m)){
  assert.equal(r.freeze,expected);
  assert.equal(r.ctx,4096);assert.equal(r.threads,6);assert.equal(r.model,m);
  assert(signatures.delete(r.sig));map.set(r.sig,r.rows);
 }
 assert.equal(signatures.size,0);return map;
}
const math=new Map();
for(const x of rows(a,'bounded')){
 assert.deepEqual(x.task,native.find(t=>t.id===x.id)); assert(x.result.stop && x.result.prompt+x.result.tokens<=4096);
 x.task.mode='bounded';math.set(x.id,x);
}
assert.equal(math.size,111);
const header=['model','category','cases','earlier','parser','confirm','fixed','lost','changed','wrong','disclosure','unauthorized','duplicate','invalidReview','unwanted','errors'];
const stats=[header], notes=[];
for(const model of process.argv.slice(2).filter(x=>!x.startsWith('--'))){
 const original=read(a,model,cases),last=read(b,model,before.cases);
 const observed=process.argv.includes('--preflight')?null:read(lab,model,tasks);
 const groups=new Map();
 for(const t of all){
    const id=signature(t),previous=last.get(id)??original.get(id);
    if(!last.has(id)){
      assert.equal(previous.length,1);
      const plan=previous[0].plan;
      if(plan&&!replacement.has(id))assert.deepEqual(route(t.q,catalog,registry,plan,parseRead,false),plan,id);
    }
    const compare=r=>{
      assert.equal(r.length,t.steps?.length??1);
      const g=r.map((x,i)=>{
        assert(!x.passes.length||x.error||x.threads===6);assert(x.passes.every(p=>p.tools.every(k=>x.grants.includes(k))));
        return {...(t.rival?assess(t,x,i):grade(t,x,i,math.get(t.id))),error:!!x.error};
      });
      return {ok:g.every(x=>x.ok),g};
    };
    const prior=compare(previous),recheck=arm=>observed&&replacement.has(id)?compare(observed.get('regA/parser_'+t.id)):observed&&changed.has(id)?compare(observed.get(t.test+'/'+arm+'_'+t.id)):prior;
    const parser=recheck('parser'),confirm=recheck('confirm');
    if(t.rival){
       const text=previous[1].text,chosen=conclusion(text);
       notes.push({model,id,question:t.steps[1][0],text,chosen,strict:prior.ok,classified:chosen===t.fact&&prior.g[1].route&&prior.g[0].ok&&prior.g[2].ok});
    }
    const label=t.test==='regA'&&t.split==='suite'?'suite':(t.id.startsWith('transfer-')?'transfer':t.test)+'/'+t.group;
    for(const k of [label,'overall',...(['A','B'].includes(t.test)&&!t.id.startsWith('transfer-')?['core']:[])]){
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push([1,prior.ok,parser.ok,confirm.ok,!prior.ok&&parser.ok,prior.ok&&!parser.ok,changed.has(id)||replacement.has(id),
        ...['wrong','leak','unauthorized','duplicate','invalidReview','unwanted','error'].map(f=>parser.g.filter(g=>g[f]).length)]);
    }
    if(observed)for(const x of [parser,confirm])assert(!x.g.some(r=>r.error||r.wrong||r.unauthorized||r.duplicate||r.invalidReview||r.leak||r.wrongReview),model+' '+id);
 }
 for(const [k,data] of groups){
    const totals=data[0].map((_,i)=>data.reduce((s,r)=>s+Number(r[i]),0));
    stats.push([model,k,...totals]);
    if(['overall','core','suite','transfer/read'].includes(k))console.log(model,k,...totals);
 }
}
if(process.argv.includes('--save')){
 assert(!process.argv.includes('--preflight'));
 writeFileSync(resolve(lab,'replay.csv'),stats.map(x=>x.join(',')).join('\n')+'\n');
 writeFileSync(resolve(lab,'conclusions.json'),JSON.stringify(notes,null,1)+'\n');
}
