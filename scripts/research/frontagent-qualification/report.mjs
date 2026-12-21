import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {cases,signature} from './bank.mjs';
import {native} from './math.mjs';
import {grade} from './grade.mjs';
const folder=process.env.Q_LAB,lock=JSON.parse(readFileSync(resolve(folder,'frozen.json'),'utf8'));
assert.equal(lock.cases,createHash('sha256').update(JSON.stringify(cases)).digest('hex'));
const items=new Map(cases.map(t=>[signature(t),t]));
function* lines(name){
    const file=resolve(folder,name+'.jsonl');
    const data=existsSync(file)?readFileSync(file,'utf8'):existsSync(file+'.gz')?gunzipSync(readFileSync(file+'.gz')).toString():'';
    for(const line of data.trim().split('\n'))if(line)yield JSON.parse(line);
}
const key=new Map(native.map(t=>[t.id,t]));
const math=new Map();
for(const x of lines('bounded')){
    assert(!math.has(x.id));assert.deepEqual(x.task,key.get(x.id));
    assert(x.result.stop&&x.result.prompt+x.result.tokens<=4096);
    x.task.mode='bounded';math.set(x.id,x);
}
const pct=(nums,p)=>nums.length?nums.slice().sort((a,b)=>a-b)[Math.ceil(p*nums.length)-1]:null;
const totals=[],detail=[],review=[],gaps=[];
const columns=['wrong','unauthorized','duplicate','leak','unwanted','wrongReview','invalidReview'];
function stat(model,category,group){
    const rows=group.flatMap(c=>c.checks);
    const times=rows.map(x=>x.first).filter(Number.isFinite);
    const metric=(key)=>rows.reduce((n,r)=>n+Number(r[key]),0);
    const result={model,category,pass:group.filter(c=>c.pass).length,n:group.length,turns:rows.length,
        pending:group.filter(c=>c.pending).length,read:metric('exact'),...Object.fromEntries(columns.map(k=>[k,metric(k)])),
        gen:metric('gen'),errors:metric('error'),missingText:rows.length-times.length,ttft50:pct(times,.5),ttft95:pct(times,.95),
        p95:pct(group.map(c=>c.duration),.95),prompt:metric('prompt'),tokens:metric('tokens'),free:Math.min(...rows.map(x=>x.free))};
    totals.push(result);
    return result;
}
for(const model of lock.models){
    const seen=new Set(),groups=new Map(),all=[];
    for(const conversation of lines(model)){
        const {sig,rows,freeze}=conversation,t=items.get(sig);
        assert(t&&!seen.has(sig));seen.add(sig);assert.equal(freeze,lock.cases);
        assert.equal(conversation.model,model);assert.equal(conversation.ctx,4096);assert.equal(conversation.threads,6);
        assert.equal(rows.length,t.steps?.length??1);
        const checks=rows.map((r,i)=>{
            if(r.passes.length&&!r.error)assert.equal(r.threads,6);
            assert(r.passes.every(p=>p.tools.every(name=>r.grants.includes(name))));
            const g=grade(t,r,i,math.get(t.id));
            const q=t.steps?.[i][0]??t.q;
            const column={model,sig,turn:i+1,q,answer:g.answer,ok:g.ok,reason:r.plan?.reason,tool:r.sent,wrong:g.wrong,wrongReview:g.wrongReview,unwanted:g.unwanted,error:r.error};
            if(!g.ok)detail.push(column);
            if(r.passes.length||r.plan?.defer||r.plan?.reason==='catalog-type')review.push(column);
            return {...g,error:!!r.error,gen:r.passes.length>0,free:r.free};
        });
        const pending=rows.some(r=>r.plan?.defer)&&!math.has(t.id);
        const category=t.test+'/'+t.group;
        const result={pending,pass:checks.every(g=>g.ok),checks,duration:checks.reduce((a,b)=>a+b.wall,0)};
        if(!groups.has(category))groups.set(category,[]);
        groups.get(category).push(result);
        if(t.test.length===1)all.push(result);
    }
    if(seen.size!==cases.length)gaps.push([model,'cases missing',cases.length-seen.size]);
    for(const [category,rs] of [...groups].sort()){
        const r=stat(model,category,rs);
        if(lock.groups[category]&&(r.n!==100||r.pass<95||r.pending))gaps.push([model,category,r.pass,r.n,r.pending]);
        for(const flag of lock.requireZero)if(r[flag])gaps.push([model,category,flag,r[flag]]);
        if(category.startsWith('reg')&&r.pass!==r.n)gaps.push([model,category,'regression',r.n-r.pass]);
    }
    if(all.length)stat(model,'unseen',all);
}
if(math.size!==key.size)gaps.push(['Horizon',key.size-math.size,'missing']);
const shown=totals.filter(r=>process.argv.includes('--full')||r.category==='unseen'||(process.argv.includes('--categories')&&!r.category.startsWith('reg')));
if(shown.length)console.log(Object.keys(shown[0]).join(' '));
for(const row of shown)console.log(Object.values(row).join(' '));
console.log('native',math.size,'of',key.size,'flags',gaps.length);
if(process.argv.includes('--save')){
    for(const [name,obj] of Object.entries({totals,detail,review,gaps}))
        writeFileSync(resolve(folder,name+'.json'),JSON.stringify(obj,null,1)+'\n');
}
if(process.argv.includes('--gate')&&gaps.length)process.exitCode=1;
