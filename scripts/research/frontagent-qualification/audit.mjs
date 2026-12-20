// Secondary review of recorded conversations. Does not change any frozen grade.
// Counts events separately from affected conversations and separates tool proposals from dispatches.
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {isDeepStrictEqual as eq} from 'node:util';
import assert from 'node:assert/strict';
import {cases,signature} from './bank.mjs';
import {grade} from './grade.mjs';
const root=process.env.Q_LAB;
const items=new Map(cases.map(t=>[signature(t),t]));
const read=n=>{
    const p=resolve(root,n+'.jsonl');
    return (existsSync(p)?readFileSync(p,'utf8'):existsSync(p+'.gz')?gunzipSync(readFileSync(p+'.gz')).toString():'').trim().split('\n').filter(Boolean).map(JSON.parse);
};
const math=new Map(read('bounded').map(n=>[n.id,{...n,task:{...n.task,mode:'bounded'}}]));
const findings=[],gradebook=[],seen=new Set();
const metrics=()=>({n:0,ok:0,deferred:0,wrong:0,wrongHTTP:0,wrongLocal:0,leak:0,wrongReview:0,unauthorized:0,
    duplicate:0,unwanted:0,generated:0,errors:0,clock:0,read:0,checks:0,ms:0,prep:0,decode:0});
for(const model of ['nano','mini','vision','qwen']){
 const sections={A:metrics(),B:metrics(),regA:metrics(),regB:metrics()};
 const bad=new Map();
 for(const {sig,rows} of read(model)){
    const t=items.get(sig),s=sections[t.test];
    let pass=true;
    for(const [i,row] of rows.entries()){
      const q=t.steps?.[i]?.[0]??t.q;
      const g=grade(t,row,i,math.get(t.id));
      const event=t.steps?.[i]?.[1]??t.action;
      const expected=t.pages&&/^(slug|title):/.test(event)?{name:'pages_get',args:{id:t.pages[event.split(':')[1]].id}}:t.action==='read'?{name:t.key,args:t.args}:null;
      const dispatch=(row.sent??[]).filter(call=>!expected||call.name!==expected.name||!eq(call.args,expected.args));
      const local=row.calls.filter(x=>x==='local_date'&&expected?.name!==x);
      assert(g.wrong||(!dispatch.length&&!local.length));
      if(dispatch.length)s.wrongHTTP++;
      if(local.length)s.wrongLocal++;
      for(const flag of ['wrong','leak','wrongReview','unauthorized','duplicate','unwanted'])if(g[flag])s[flag]++;
      s.checks++;
      if(g.exact){if(expected?.name==='local_date')s.clock++;else s.read++;}
      s.ms+=g.wall;
      s.prep+=g.prompt;s.decode+=g.tokens;
      if(row.passes.length)s.generated++;
      if(row.error)s.errors++;
      if(row.plan?.defer&&!math.has(t.id))s.deferred++;
      if(!g.ok)pass=false;
      if(g.wrong||g.leak||g.wrongReview||g.unauthorized||g.duplicate){
          const trace={model,sig,i,q,previous:t.steps?.[i-1]?.[0],expected:event,reason:row.plan?.reason,read:row.sent,local,answer:g.answer,wrong:g.wrong,leak:g.leak,unauthorized:g.unauthorized};
          findings.push(trace);
          const k=t.test+'/'+t.group+'/'+(row.sent?.map(x=>x.name).join(',')||local.join(',')||row.plan?.kind||'other');
          bad.set(k,(bad.get(k)??0)+1);
      }
      if(t.test.length===1&&(!g.ok||row.passes.length||row.plan?.defer||row.plan?.reason==='catalog-type')){
          const sig2=JSON.stringify([sig,i,g.answer]);
          if(!seen.has(sig2)){
             gradebook.push({sig,i,q,answer:g.answer,ok:g.ok,key:t.fact??t.key??event});
             seen.add(sig2);
          }
      }
    }
    s.n++;if(pass)s.ok++;
 }
 for(const [key,s] of Object.entries(sections))if(s.n)console.log(model,key,JSON.stringify({...s,ms:Math.round(s.ms)}));
 if(bad.size)console.log(model,Object.fromEntries(bad));
}
if(process.argv.includes('--save'))for(const [k,v] of Object.entries({findings,gradebook}))
 writeFileSync(resolve(root,k+'.json'),JSON.stringify(v,null,1)+'\n');
