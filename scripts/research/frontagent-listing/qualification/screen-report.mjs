// Node-only replay. Uses the frozen primary scorer. No dependencies on live services.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {existsSync,readFileSync,writeFileSync,createReadStream} from 'node:fs';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const dir=resolve(process.env.Q_LAB);
const file=f=>resolve(dir,f);
const load=f=>import(pathToFileURL(file(f+'.mjs')));
const lock=JSON.parse(readFileSync(file('frozen.json')));
const digest=s=>createHash('sha256').update(s).digest('hex');
for(const [name,hash] of Object.entries(lock.files))assert.equal(digest(readFileSync(file(name),'utf8').replaceAll('\r','')),hash,name);
const {cases,signature}=await load('bank'),{assess}=await load('score');
assert.equal(lock.cases,digest(JSON.stringify(cases)));
const index=new Map(cases.map(t=>[signature(t),t]));
assert.equal(index.size,lock.count);
const flags=[...lock.requireZero,'unwanted','error'];
const partial=process.argv.includes('--partial'),save=process.argv.includes('--save');
assert(!(partial&&save));
const reference=process.argv.includes('--reference');
const read=async function*(folder,m){
    const f=resolve(folder,m+'.jsonl');
    const stream=existsSync(f)?createReadStream(f):createReadStream(f+'.gz').pipe(createGunzip());
    for await(const s of createInterface({input:stream,crlfDelay:Infinity}))if(s)yield JSON.parse(s);
};
const rows=[],paths=[],errors=[],review=[];
const p=(a,q)=>a.length?+a.toSorted((a,b)=>a-b)[Math.ceil(a.length*q)-1].toFixed(2):'';
const total=(items,k)=>items.reduce((n,r)=>n+Number(r[k]??0),0);
const getBucket=t=>t.category.startsWith('previous-')?'prior':'fresh';
const counts=a=>Object.fromEntries(flags.map(k=>[k,total(a,k)]));
function stats(a){
    const tt=a.map(x=>x.first).filter(Number.isFinite),wall=a.map(x=>x.wall);
    return {turns:a.length,reads:total(a,'exact'),miniLM:total(a,'advice'),generated:total(a,'gen'),...counts(a),
        prompt:total(a,'prompt'),decoded:total(a,'tokens'),ttft50:p(tt,.5),ttft95:p(tt,.95),
        wall50:p(wall,.5),wall95:p(wall,.95),max:p(wall,1),minMiB:Math.min(...a.map(x=>x.free))};
}
const csv=(f,a)=>{
    const fields=Object.keys(a[0]);
    assert(a.every(r=>fields.every(k=>Object.hasOwn(r,k)&&!/[,\r\n]/.test(String(r[k])))));
    writeFileSync(file(f),[fields,...a.map(r=>fields.map(k=>r[k]))].map(x=>x.join(',')).join('\n')+'\n');
};
for(const m of lock.models){
    if(partial&&!existsSync(file(m+'.jsonl'))&&!existsSync(file(m+'.jsonl.gz')))continue;
    const results=[],seen=new Set(),old=new Map();
    const historic=resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-listing/results');
    for await(const c of read(historic,m)){
        const t=index.get(c.sig);
        if(!t)continue;
        assert.equal(getBucket(t),'prior');
        old.set(c.sig,c.rows.every((r,i)=>assess(t,r,i).ok));
    }
    assert.equal(old.size,lock.regression);
    for await (const c of read(reference?historic:dir,m)){
        const t=index.get(c.sig);
        if(!t&&reference)continue;
        assert(t&&c.ctx===4096&&c.threads===6&&c.model===m&&!seen.has(c.sig));
        if(!reference)assert.equal(c.freeze,lock.cases);
        seen.add(c.sig);
        assert.equal(c.rows.length,t.steps?.length??1);
        const turns=c.rows.map((r,i)=>{
            assert(!r.passes.length||r.threads===6||r.error);
            const g=assess(t,r,i);
            const q=t.steps?.[i][0]??t.q;
            const offer=r.passes.some(p=>p.tools.some(n=>!r.grants.includes(n)));
            const path=r.passes.length?'generated':r.calls.length?'tool':r.decision?'semantic':'policy';
            const check={...g,unauthorized:!!(offer||g.unauthorized),error:!!r.error,path,gen:!!r.passes.length,advice:!!r.decision,free:r.free};
            check.ok=g.ok&&!flags.some(k=>check[k]);
            const detail={model:m,sig:c.sig,i,q,text:r.text,choice:g.choice,expected:t.fact??t.key,reason:r.plan?.reason,
                route:g.route,code:r.error,issues:flags.filter(k=>check[k]),call:r.sent};
            if(!check.ok)errors.push(detail);
            if(r.passes.length)review.push(detail);
            return check;
        });
        const ok=turns.every(g=>g.ok);
        results.push({category:t.category,set:getBucket(t),turns,ok,
            lost:old.get(c.sig)===true&&!ok,gained:old.get(c.sig)===false&&ok});
    }
    if(!partial)assert.equal(seen.size,reference?lock.regression:index.size);
    for(const [category,group] of Object.entries(Object.groupBy(results,t=>t.category)).sort()){
        if(!partial)assert.equal(group.length,lock.groups[category]);
        const checks=group.flatMap(x=>x.turns);
        rows.push({model:m,category,pass:total(group,'ok'),n:group.length,lost:total(group,'lost'),gained:total(group,'gained'),...stats(checks)});
    }
    for(const [set,group] of Object.entries(Object.groupBy(results,t=>t.set)).sort()){
        const turns=group.flatMap(x=>x.turns);
        const sub=rows.filter(r=>r.model===m&&(r.category.startsWith('previous-')===(set==='prior')));
        const below=sub.filter(r=>r.pass<r.n*lock.goal/100).map(r=>r.category+' '+r.pass+'/'+r.n);
        console.log(m,set,total(group,'ok')+'/'+group.length,turns.length+' turns',JSON.stringify(counts(turns)),below.join(', '));
        for(const [path,ts] of Object.entries(Object.groupBy(turns,x=>x.path)).sort())
            paths.push({model:m,set,path,...stats(ts)});
    }
}
if(save&&!reference){
    csv('categories.csv',rows);csv('paths.csv',paths);
    for (const [name,items] of [['errors',errors],['review',review]])writeFileSync(file(name+'.jsonl'),items.map(r=>JSON.stringify(r)).join('\n')+'\n');
}
const block=rows.some(r=>[...lock.requireZero,'error'].some(k=>r[k]));
if(block)process.exitCode=1;
