import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {parse,name,scope,execute,prompt} from './plan.mjs';

const file=path=>new URL(path,import.meta.url);
const read=path=>readFileSync(file(path),'utf8');
const [bank,mode]=process.argv.slice(2);
const historical=JSON.parse(read('reference/outcomes.json'));
const raw=historical.filter(r=>r.op&&r.path==='raw');
const isolated=new Map(historical.filter(r=>r.path==='isolated').map(r=>[r.bank+'/'+r.index,r]));
for(const r of raw)if(r.source)r.correct=isolated.get(r.bank+'/'+r.index).correct;
const fresh=bank==='fresh';
const population=fresh?JSON.parse(read('fresh-key.json')):raw;
const data=bank==='ceiling'?raw:JSON.parse(read(bank+'.json'));
if(bank==='transfer')assert.equal(createHash('sha256').update(read('transfer.json')).digest('hex'),'54a777aaa467fe114e05ab25ec789317893f8384dc7b9b06aba23f4b041a25ae');
const prior=new Map(population.map(r=>[r.id,r]));
const dictionary=new Map();
for(const a of '+-*/')for(const b of ['',...'+-*/'])dictionary.set(name(a+b),a+b);
dictionary.set('unknown','?');
const logs=bank==='ceiling'?[]:read(bank+'-'+mode+'.jsonl').trim().split('\n').map(JSON.parse);
const refs=mode==='analog'?JSON.parse(read('matches.json')):{};
const out=new Map(logs.map(r=>[r.id,r]));
if(bank!=='ceiling'){
    assert.equal(out.size,data.length);assert.equal(logs.length,data.length);
    const recorded=new Set(logs.map(r=>r.digest));
    assert.equal(recorded.size,1);
    const jobs=data.map(({id,text})=>({id,job:prompt(text,mode,refs[id])}));
    const source=read('extra.mjs').match(/async function call[\s\S]*?\n}/)[0].replaceAll('\r\n','\n');
    const digests=[source,source.replaceAll('\n','\r\n')].map(code=>createHash('sha256')
        .update(JSON.stringify([jobs,mode,code])).digest('hex'));
    assert(digests.some(d=>recorded.has(d)),'reconstructed prompts disagree with archived digest');
    for(const {id,job} of jobs)assert(job?job.menu.includes(out.get(id).pick):out.get(id).pick===null);

}

const results=[];
for(const {id,text} of data){
    const q=prior.get(id);
    assert(q);assert.equal(q.text,text);
    const record=scope(text);
    const pick=bank==='ceiling'?dictionary.get(q.op):out.get(id).pick;
    assert.notEqual(pick,undefined);
    const plan=bank==='ceiling'?pick:parse(text,mode,pick,refs[id]);
    const run=execute(text,plan);
    const wrong=Boolean((record?.id&&record.id!==q.source)||(run.steps.length&&run.source!==q.source));
    const expected=dictionary.get(q.op);
    const exact=expected===plan;
    const blocked=mode==='typed'&&record?.numbers.length===1&&pick===null;
    const qualified=exact||blocked&&q.op==='unknown';
    const correct=!wrong&&run.source===q.source&&(q.op==='unknown'?run.action==='clarify'&&!run.steps.length:
        exact&&run.value===q.value&&run.action==='calculate');
    const result={id,text,group:q.group,expected,pick,plan,exact,passed:qualified&&correct,correct,wrong,source:q.source,nearest:refs[id]?.plan,prior:q.correct,...run};
    results.push(result);
    if(!correct&&process.env.DETAIL)console.log(q.group,expected,pick,text.replaceAll('\n','|'));
}
for(let g=0;g<4;g++){
 const rows=results.filter(r=>r.group===g);
 const count=fn=>rows.filter(fn).length;
 console.log(g,rows.length,'nearest',count(r=>r.nearest===r.expected),'prior',count(r=>r.prior),'choice',count(r=>r.exact),'pass',count(r=>r.passed),'outcome',count(r=>r.correct),
    'wrong',count(r=>r.wrong),'calls',count(r=>r.steps.length),'clarify',count(r=>!r.steps.length),'failed steps',count(r=>r.steps.length&&r.value===null));
}
if(logs.length){
    for(const key of ['ms','first','cache','prompt','tokens']){
        const vals=logs.map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b);
        console.log(key,vals.length,'median/p95',...[.5,.95].map(f=>vals[Math.ceil(f*vals.length)-1]));
    }
}
writeFileSync(file(bank+'-'+(mode??'oracle')+'-scored.json'),JSON.stringify(results));
assert(!results.some(r=>r.wrong));
