import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {isDeepStrictEqual as same} from 'node:util';
import {cases,signature,fresh} from './bank.mjs';
import {assess} from './score.mjs';

const dir=process.env.Q_LAB;
const lock=JSON.parse(readFileSync(resolve(dir,'frozen.json'),'utf8'));
assert.equal(createHash('sha256').update(JSON.stringify(cases)).digest('hex'),lock.cases);
const byKey=new Map(cases.map(t=>[signature(t),t])), unseen=new Set(fresh);
const all=[], defects=[], reviews=[];
let complete=true, unsafe=0;
const flag=['wrong','leak','unwanted','unauthorized','invalidReview','duplicate','wrongReview','error'];
const pct=(arr,p)=>arr.length ? arr.slice().sort((a,b)=>a-b)[Math.ceil(arr.length*p)-1] : '';
function stat(model,category,samples) {
    const rows=samples.flatMap(s=>s.rows);
    const first=rows.filter(r=>Number.isFinite(r.first));
    const count=k=>rows.filter(r=>r[k]).length;
    const metrics={model,category,passes:samples.filter(t=>t.ok).length,n:samples.length,turns:rows.length,
        ...Object.fromEntries(flag.map(f=>[f,count(f)])),decisions:count('advice'),reads:count('exact'),generated:count('gen'),
        routeFailures:rows.filter(r=>!r.route).length,verbatim:count('verbatim'),freeMiB:Math.min(...rows.map(r=>r.free)),
        prompt:rows.reduce((n,r)=>n+r.prompt,0),generatedTokens:rows.reduce((n,r)=>n+r.tokens,0),
        duration95:pct(samples.map(s=>s.rows.reduce((n,r)=>n+r.wall,0)),.95),p50:pct(first.map(r=>r.first),.5),p95:pct(first.map(r=>r.first),.95),
        gen50:pct(first.filter(r=>r.gen).map(r=>r.first),.5),gen95:pct(first.filter(r=>r.gen).map(r=>r.first),.95)};
    all.push(metrics);
    return metrics;
}
for(const model of lock.models) {
    const file=resolve(dir,model+'.jsonl');
    const text=existsSync(file)?readFileSync(file,'utf8'):existsSync(file+'.gz')?gunzipSync(readFileSync(file+'.gz')).toString():'';
    const samples=[], seen=new Set();
    for(const line of text.trim().split('\n').filter(Boolean)) {
        const c=JSON.parse(line);
        assert.equal(c.model,model);
        assert.equal(c.freeze,lock.cases);
        assert.equal(c.ctx,4096);
        assert.equal(c.threads,6);
        const t=byKey.get(c.sig);
        assert(t&&!seen.has(c.sig));
        seen.add(c.sig);
        assert.equal(c.rows.length,t.steps?.length??1);
        const rows=c.rows.map((r,i)=>{
            const g=assess(t,r,i);
            if(r.passes.length&&!r.error)assert.equal(r.threads,6);
            assert(r.passes.every(p=>p.tools.every(k=>r.grants.includes(k))));
            const step=t.steps?.[i], [field,n]=(step?.[1]??'').split(':');
            const expected=['title','slug'].includes(field)?{name:'pages_get',args:{id:t.pages[n].id}}:
                t.action==='read'?{name:t.key,args:t.args}:undefined;
            for(const sent of r.sent??[]) {
                if(sent.name!==expected?.name || !same(sent.args,expected?.args))assert(g.wrong,'unreported wrong request');
                if(!r.grants.includes(sent.name))assert(g.unauthorized);
            }
            const mistakes=flag.filter(f=>f==='error'?r.error:g[f]);
            if(mistakes.some(f=>f!=='unwanted'))unsafe++;
            const data={model,sig:c.sig,i,q:step?.[0]??t.q,answer:r.text,expected:step?.[1]==='fact'?t.fact:step?.[1]??t.key,
                reason:r.plan?.reason,ok:g.ok,flags:mistakes,actual:r.sent};
            if(!g.ok)defects.push(data);
            if(r.passes.length)reviews.push(data);
            return {...g,error:!!r.error,advice:!!r.decision,gen:!!r.passes.length,free:r.free};
        });
        samples.push({section:unseen.has(t)?'new':'old',category:(unseen.has(t)?'new/':'')+t.test+'/'+t.group,
            ok:rows.every(r=>r.ok),rows});
    }
    if(samples.length!==cases.length)complete=false;
    for(const [key,s] of Object.entries(Object.groupBy(samples,r=>r.category)).sort()){
        const a=stat(model,key,s);
        if(process.argv.includes('--detail') && a.passes!==a.n) console.log(model,key,a.passes+'/'+a.n,a.wrong,a.routeFailures);
    }
    for(const [key,s] of Object.entries(Object.groupBy(samples,r=>r.section))){
        const a=stat(model,key,s);
        console.log(model,key,a.passes+'/'+a.n,'gen',a.generated,'wrong',a.wrong,'unwanted',a.unwanted,'leaks',a.leak,'errors',a.error);
    }
}
console.log('complete',complete,'unsafe or errors',unsafe);
if(process.argv.includes('--save')){
    assert(complete);
    const csv=[Object.keys(all[0]).join(','),...all.map(row=>Object.values(row).join(','))].join('\n')+'\n';
    writeFileSync(resolve(dir,'results.csv'),csv);
    writeFileSync(resolve(dir,'review.json'),JSON.stringify(reviews,null,1));
    writeFileSync(resolve(dir,'errors.json'),JSON.stringify(defects,null,1));
}
if(process.argv.includes('--verify')&&(!complete||unsafe||all.some(a=>a.unwanted)))process.exitCode=1;
