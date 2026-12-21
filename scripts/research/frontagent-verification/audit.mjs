// Sprint 3F. Replay without weights. Labels are available to the grader only.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {questions} from './bank.mjs';
import {verify,evidence,calculator} from './verify.mjs';
import {assess} from './fast.mjs';
import {calculate} from '../frontagent-capabilities/operators.mjs';

const path=new URL('observations.json',import.meta.url);
const saved=process.argv.includes('--measure')?null:JSON.parse(readFileSync(path,'utf8'));
const data={};
const digest=name=>createHash('sha256').update(readFileSync(new URL(name,import.meta.url))).digest('hex');
const seen=new Set();
let min=Infinity,n=0,largest=0;
function load(bank,version){
    const key=bank+'-'+version;
    const rows=data[key]=saved?saved[key]:readFileSync(join(process.env.Q_LAB,key+'.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
    const cases=questions(bank);
    assert.equal(rows.length,cases.length);
    return rows.map((r,i)=>{
        const q=cases[i];
        assert.equal(q.id,r.id);
        assert(!seen.has(r.signature)&&/^[a-f0-9]{64}$/.test(r.signature));
        seen.add(r.signature);
        assert(r.low>=2550);
        min=Math.min(min,r.low);
        for(const o of (r.primary?[r.primary,r.check]:[r.proposal??r]).filter(Boolean)){
            n++;
            assert(!('reasoning_content' in o)&&!/<\/?think/i.test(o.answer));
            if(o.stop==='time'){assert.equal(o.answer,'');continue;}
            assert.equal(o.stop,'stop');
            largest=Math.max(largest,o.prompt);
            assert(o.tokens>0&&o.prompt<=3072&&o.prompt+o.tokens+128<=4096);
        }
        return {...q,r};
    });
}
function ms(values){
    const sorted=[...values].sort((a,b)=>a-b);
    return [.5,.95].map(p=>sorted[Math.ceil(sorted.length*p)-1]);
}
const first=(r,expected)=>r.primary.stop==='stop'&&r.primary.ms<25000&&r.primary.answer.replace(/\.$/,'')===expected;
function changes(a,b,delay){
    return {n:a.length,before:a.filter(Boolean).length,after:b.filter(Boolean).length,
        repaired:b.filter((v,i)=>v&&!a[i]).length,lost:b.filter((v,i)=>!v&&a[i]).length,ms:ms(delay)};
}
const pilot=load('pilot','v1');
console.log('Expression pilot',pilot.map(({query,expected,r})=>{
    const facts=evidence(query);
    const result=r.check?.stop==='stop'&&r.total<25000&&calculate(r.check.answer,facts.numbers,true);
    return [first(r,expected),result?.value===expected];
}));
for(const v of ['v2','v3','v4']){
    const rows=['pilot','tune'].flatMap(bank=>load(bank,'proposal-'+v));
    const ok=rows.filter(({query,r})=>r.answer===(evidence(query)?.sign??'OTHER')).length;
    console.log(v,'label agreement',ok,rows.length);
}
for(const bank of ['pilot','fresh']){
    const rows=load(bank,'paired');
    const before=[],after=[];
    for(const {query,expected,r} of rows){
        assert.equal(r.verifier,digest('verify.mjs'));
        const a=verify({query,primary:r.primary,elapsed:r.at});
        let b=a;
        if(r.check){
            assert.equal(a.action,'retry');
            b=verify({query,primary:r.primary,check:r.check,elapsed:r.second});
        }
        if(r.total>=25000)b={action:'defer',reason:'deadline'};
        assert.deepEqual(r.result,b);
        before.push(first(r,expected)&&r.first<25000);
        after.push(b.value===expected);
    }
    console.log(bank,'bounded',changes(before,after,rows.map(x=>x.r.total)),
        'deadline',rows.filter(x=>x.r.total>=25000).length,'rechecks',rows.filter(x=>x.r.check).length);
}
for(const bank of ['fresh','transfer']){
    const rows=load(bank,'proposal-v2');
    console.log(bank,'initial measurement coverage',rows.filter(({query,expected})=>{
        const facts=evidence(query);
        return calculator(facts,facts?.sign)===expected;
    }).length,rows.length);
}
const strict=(r,expected)=>r.value===expected||(r.action==='ask'&&expected==='ASK');
for(const bank of ['pilot','fresh','transfer','final','missing']){
    const rows=load(bank,'fast');
    const raw=[],checked=[],only=[];
    for(const {query,expected,r} of rows){
        const measured=assess({query,proposal:r.proposal,elapsed:r.first});
        assert.deepEqual(JSON.parse(JSON.stringify(measured)),r.result);
        assert(r.total<25000);
        assert.deepEqual(assess({query,elapsed:0}),r.tool);
        // Unguarded comparator uses the original numeric order. This answer
        // is never sent to a user, used for a write or recorded as evidence.
        const terms=query.match(/\d+/g)?.map(Number)??[];
        const proposed=terms.length===3?calculator({numbers:terms},r.proposal.answer):undefined;
        raw.push(expected==='ASK'?r.proposal.answer==='OTHER':proposed===expected);
        checked.push(strict(measured,expected));
        only.push(strict(r.tool,expected));
        if(!checked.at(-1))console.log('miss',r.id,measured.action,'ungated correct',raw.at(-1));
    }
    // Operation labels belong exclusively to the grader. Count abstentions
    // as misses on answerable questions even if the raw guess was correct.
    if(bank==='final'){
        const labels=['-+-+--+-+-', '+--+--+-+-'].join('');
        assert.equal(labels.length,rows.length);
        for(const sign of ['+','-']){
            const slice=series=>series.filter((_,i)=>labels[i]===sign);
            console.log('final',sign,changes(slice(raw),slice(checked),slice(rows.map(x=>x.r.total))));
        }
    }
    for(let i=0;i<rows.length;i++){
        const {expected,r}=rows[i];
        for(const candidate of [r.result,r.tool]){
            if(candidate.value!==undefined)assert.equal(candidate.value,expected,r.id);
            if(expected==='ASK')assert.equal(candidate.action,'ask');
        }
    }
    console.log(bank,'fast',changes(raw,checked,rows.map(x=>x.r.total)),
        'tool alone',only.filter(Boolean).length,'tool ms',ms(rows.map(x=>x.r.toolUs/1000)));
}
console.log({observations:seen.size,completions:n,min,largest});
if(process.argv.includes('--save')){
    assert(!saved);
    writeFileSync(path,'{\n'+Object.entries(data).map(([key,rows])=>JSON.stringify(key)+':[\n'+rows.map(r=>JSON.stringify(r)).join(',\n')+'\n]').join(',\n')+'\n}\n',{flag:'wx'});
}
