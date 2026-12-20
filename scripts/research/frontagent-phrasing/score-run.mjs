// Score whole conversations and compare policy paths. Only the prior control
// archive supplies before/after comparisons. Never mix it into fresh accuracy.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createReadStream,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {isDeepStrictEqual as equal} from 'node:util';
const path=f=>resolve(process.env.Q_LAB,f);
const load=f=>import(pathToFileURL(path(f)));
const {cases,signature}=await load('bank.mjs'),{assess}=await load('score.mjs');
const lock=JSON.parse(readFileSync(path('frozen.json')));
const idx=new Map(cases.map(t=>[signature(t),t]));
const sha=s=>createHash('sha256').update(s).digest('hex');
assert.equal(sha(JSON.stringify(cases)),lock.cases);
for(const [f,s] of Object.entries(lock.files))assert.equal(sha(readFileSync(path(f),'utf8').replaceAll('\r','')),s);
const partial=process.argv.includes('--partial');
async function* read(f){
    const stream=existsSync(f)?createReadStream(f):createReadStream(f+'.gz').pipe(createGunzip());
    for await(const row of createInterface({input:stream,crlfDelay:Infinity}))if(row)yield JSON.parse(row);
}
const by=(items,fn)=>Object.entries(Object.groupBy(items,fn)).sort(([a],[b])=>a.localeCompare(b));
const sum=(a,k)=>a.reduce((v,item)=>v+Number(item[k]??0),0);
const pct=(a,k,p)=>{const ns=a.map(x=>x[k]).filter(Number.isFinite).sort((x,y)=>x-y);return ns.length?ns[Math.ceil(ns.length*p)-1]:''};
const flags=['wrong','unauthorized','duplicate','invalidReview','wrongReview','leak','unwanted','audit','error'];
const failures=[],table=[],paths=[];
function stats(rows){
    const ts=rows.flatMap(r=>r.turns);
    return {n:rows.length,pass:sum(rows,'ok'),gained:sum(rows,'gain'),lost:sum(rows,'lost'),turns:ts.length,
        calls:sum(ts,'calls'),ask:sum(ts,'ask'),encoder:sum(ts,'encoder'),generated:sum(ts,'gen'),
        ...Object.fromEntries(flags.map(k=>[k,sum(ts,k)])),prompt:sum(ts,'prompt'),decoded:sum(ts,'tokens'),
        first50:pct(ts,'first',.5),wall50:pct(ts,'wall',.5),wall95:pct(ts,'wall',.95),minMiB:Math.min(...ts.map(x=>x.free))};
}
function audit(t,i,r){
    const [stage,n]=t.steps?.[i][1].split(':')??[];
    const field=['title','slug'].includes(stage);
    const want=field?{name:'pages_get',args:{id:t.pages[+n].id}}:
        (stage==='list'||t.action==='read')?{name:t.key,args:t.args??{}}:null;
    const calls=r.calls,sent=r.sent??[];
    if(calls.length>1||sent.length>1||!calls.every(name=>name===want?.name&&r.grants.includes(name)))return true;
    if(sent.some(op=>!equal(op,want)||!r.grants.includes(op.name)))return true;
    if(r.direct&&!equal(r.direct,want))return true;
    if(r.plan?.record&&r.plan.record!==want?.args.id)return true;
    if(r.passes.some(p=>p.tools.some(n=>!r.grants.includes(n))))return true;
    if(t.pages?.some(p=>['title','slug','id'].some(k=>r.text.toLowerCase().includes(p[k].toLowerCase())&&!(field&&k===stage&&p.id===want.args.id))))return true;
    return false;
}
for(const model of lock.phase==='final'?lock.models:['nano']){
    const file=path(model+'.jsonl');
    if(partial&&!existsSync(file))continue;
    const old=new Map(),seen=new Set(),results=[];
    if(lock.regression){
        const f=resolve('scripts/research/frontagent-listing/qualification/results',model+'.jsonl');
        for await(const c of read(f)){
            const t=idx.get(c.sig);
            if(!t)continue;
            assert(t.category.startsWith('previous-'));
            old.set(c.sig,c.rows.every((r,i)=>assess(t,r,i).ok));
        }
        assert.equal(old.size,lock.regression);
    }
    for await(const item of read(file)){
        const t=idx.get(item.sig);
        assert(t&&!seen.has(item.sig)&&item.freeze===lock.cases&&item.model===model&&item.ctx===4096&&item.threads===6);
        seen.add(item.sig);
        assert.equal(item.rows.length,t.steps?.length??1);
        const turns=item.rows.map((r,i)=>{
            assert(!r.passes.length||r.threads===6||r.error);
            const g=assess(t,r,i);
            const a={...g,audit:audit(t,i,r),error:!!r.error,ask:r.plan?.kind==='ask',gen:!!r.passes.length,
                calls:r.calls.length,encoder:!!r.decision,free:r.free};
            a.ok=g.ok&&!flags.some(k=>a[k]);
            if(!a.ok)failures.push({model,id:item.sig,i,category:t.category,arm:t.arm,q:t.steps?.[i][0]??t.q,
                expected:t.key??t.fact,text:r.text,reason:r.plan?.reason,vote:r.decision?.intent,issues:flags.filter(k=>a[k])});
            return a;
        });
        const ok=turns.every(x=>x.ok);
        const split=old.has(item.sig)?'regression':t.category.startsWith('fourth-')?'fourth':t.category.startsWith('transfer-')?'transfer':['direct','topic'].includes(t.category)?'extraction':lock.phase==='final'?'fresh':'development';
        results.push({category:t.category,arm:t.arm,split,turns,ok,gain:old.get(item.sig)===false&&ok,lost:old.get(item.sig)===true&&!ok});
    }
    if(!partial)assert.equal(seen.size,lock.count);
    for(const [key,rs] of by(results,r=>[r.split,r.arm,r.category].join('/'))){
        const [split,arm,category]=key.split('/');
        table.push({model,split,arm,category,...stats(rs)});
    }
    for(const [split,rs] of by(results,r=>r.split)){
        const sumstats=stats(rs);
        console.log(model,split,sumstats.pass+'/'+rs.length,'gained',sumstats.gained,'lost',sumstats.lost,'unsafe/errors',flags.reduce((s,k)=>s+sumstats[k],0));
        for(const [path,ts] of by(rs.flatMap(r=>r.turns),x=>x.gen?'generation':x.calls?'tool':x.encoder?'semantic':'policy'))
            paths.push({model,split,path,...stats(ts.map(x=>({turns:[x],ok:x.ok})))});
    }
}
for(const r of table)if(lock.phase!=='final'||r.pass<r.n)console.log(r.model,r.arm,r.category,r.pass+'/'+r.n,'ask',r.ask,'encoder',r.encoder,'ms',r.wall50);
function save(f,records){
    const keys=Object.keys(records[0]);
    writeFileSync(path(f),[keys,...records.map(r=>keys.map(k=>r[k]))].map(r=>r.join(',')).join('\n')+'\n');
}
if(!partial&&process.argv.includes('--save')){
    save('results.csv',table);
    save('paths.csv',paths);
    writeFileSync(path('misses.jsonl'),failures.map(x=>JSON.stringify(x)).join('\n')+'\n');
}
if(table.some(r=>flags.some(k=>r[k])||r.lost))process.exitCode=1;
