import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepare,finish} from './boundary.mjs';
import {prompt,scope,execute,name} from './plan.mjs';
const {verifyRelations}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
const load=f=>JSON.parse(readFileSync(new URL(f+'.json',import.meta.url),'utf8'));
const prior=load('reference/outcomes');
const cohort=prior.filter(r=>r.path==='raw'&&r.op);
const oldScoped=new Map(prior.filter(r=>r.path==='isolated').map(r=>[r.bank+'/'+r.index,r]));
const fresh=load('fresh-key');
assert.equal(fresh.length,80);
const all=[...cohort,...fresh];
assert.equal(new Set(all.map(r=>r.text)).size,all.length);
const mapped=new Map(all.map(r=>[r.id,r]));
const catalog=prior.filter(r=>r.bank==='catalog');
assert.equal(catalog.length,93);
for(const r of catalog){
    assert.equal(prepare({text:r.text,kind:'chat',allowed:true}).action,'delegate');
    assert(r.liveExact&&r.liveReply);
}
console.log('Delegated catalog requests',catalog.length,'archived live checks, no new inference');
const approved=text=>({text,kind:'integer-plan',allowed:true});
const codes=new Map([['unknown','?']]);
for(const a of '+-*/')for(const b of ['','+','-','*','/'])codes.set(name(a+b),a+b);
let blocked=0,matched=0;
for(const row of all){
    const record=scope(row.text);
    assert(record);
    assert.equal(record.id,row.source);
    if(row.source){
        const [request,...rows]=row.text.split('\n');
        const target=rows.find(line=>line.startsWith(row.source+' '));
        assert.equal(record.query,target.split(': ')[1]+'. '+request);
        if(row.bank)assert.equal(record.query,oldScoped.get(row.bank+'/'+row.index).text);
        matched++;
    }
    const task=prepare(approved(row.text));
    if(task.action==='clarify'){
        assert.equal(row.op,'unknown');
        blocked++;
    }else{
        assert.equal(task.action,'plan');
        assert(task.job.menu.includes('?'));
        assert.deepEqual(task.job,prompt(row.text,'typed'));
        assert(task.job.menu.some(p=>p.replace(/[^+*/?-]/g,'')===codes.get(row.op)));
    }
    const answer=execute(row.text,codes.get(row.op));
    assert.equal(answer.source,row.source);
    assert.equal(answer.value,row.value);
    assert.equal(answer.action,row.op==='unknown'?'clarify':'calculate');
}
console.log('Oracle only',all.length,'source matches',matched,'insufficient numeric input',blocked);
let qualified=true;
for(const bank of ['transfer','fresh']){
    const rows=load(bank+'-typed-scored');
    assert.equal(rows.length,80);
    for(let group=0;group<4;group++){
        const cases=rows.filter(r=>r.group===group);
        assert.equal(cases.length,20);
        let first=0,second=0,other=0,control=0,consensus=0,blocked=0,gained=0,lost=0;
        for(const r of cases){
            const q=mapped.get(r.id);
            const result=finish(approved(q.text),r.pick);
            assert.deepEqual(result.steps,r.steps);
            assert.equal(result.source,q.source);
            assert.equal(result.value,r.value);
            const rule=codes.get(verifyRelations(scope(q.text).query));
            control+=Number(rule===r.expected);
            // Secondary counterfactual only. Execute when the old rules concur,
            // otherwise ask. Never turn a calculator error into a correct answer.
            const allow=rule===r.plan&&r.plan!=='?'&&rule!==undefined;
            if(!allow)blocked++;
            consensus+=Number(allow?r.passed:q.op==='unknown');
            if(r.passed&&!r.prior)gained++;
            if(r.prior&&!r.passed)lost++;
            if(!r.passed){
                if(!r.steps.length||r.expected==='?')other++;
                else if(r.plan[0]!==r.expected[0])first++;
                else second++;
            }
        }
        const passed=cases.filter(r=>r.passed).length;
        if(passed<19)qualified=false;
        assert.equal(passed+first+second+other,20);
        console.log(bank,group,JSON.stringify({passed,control,consensus,blocked,first,second,other,change:bank==='transfer'?[gained,lost]:null}));
    }
}
console.log('Sample qualification:',qualified?'PASS':'FAIL');
