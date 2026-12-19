// Node 22.18+ offline scorer for the serial operation comparison.
// Usage: node scripts/report-frontagent-selection.mjs nano.log mini.log [--csv]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {integerArithmetic} from '../packages/console/src/components/agent/system1Requests.ts';
import {choices} from './frontagent-reasoning-cases.mjs';
import {answerLine,execute} from './frontagent-reasoning-tool.mjs';
import {probe,tune,exam,confirm,contrasts,validation} from './frontagent-selection-cases.mjs';
import {isolate,operation,shortlist,decide,checkFacts,verifyRoles,verifyRelations} from './frontagent-selection-policy.mjs';

const fileArgs=process.argv.slice(2).filter(x=>x!=='--csv');
assert.equal(fileArgs.length,2,'Provide both the Nano and Mini logs, in order');
const hash=bank=>createHash('sha256').update(JSON.stringify(bank)).digest('hex');
const csv=process.argv.includes('--csv');
function read(file,profile){
    const lines=readFileSync(file,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/);
    const events=key=>lines.filter(s=>s.startsWith(key+' ')).map(s=>JSON.parse(s.slice(key.length+1)));
    const [setup]=events('Setup'),[end]=events('Done');
    const data=events('Result');
    assert.equal(setup.profile,profile);
    const bank=[probe,tune,exam,confirm,contrasts,validation].find(b=>hash(b)===setup.sha);
    assert(bank&&end&&bank.length===setup.cases&&data.length===bank.length,'Incomplete or different run');
    const low=Number(lines.find(l=>l.startsWith('Minimum observed free MiB '))?.split(' ').at(-1));
    assert(Math.min(low,end.low)>=2048);
    return {bank,setup,data,end,low:Math.min(low,end.low)};
}
const nano=read(fileArgs[0],'nano'),mini=read(fileArgs[1],'mini');
const {bank}=nano;
assert.equal(nano.setup.prompts,mini.setup.prompts);
assert.equal(mini.bank,bank);
const held=[exam,confirm,contrasts,validation].includes(bank);
const reference=bank===exam?'demos':'revised';
const quantile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
const med=values=>quantile(values,0.5);
const summary={},pairs=[];
let wrong=0;
for(const [index,[key,q,answer,relation,expectedSource='']] of bank.entries()){
    const id=bank===validation?key+(index%20+1):key;
    const {query,id:source}=isolate(q);
    const n=nano.data[index],m=mini.data[index];
    const allowed=new Map();
    for(const expr of Object.values(choices(query))){
        const row=execute(expr,query,integerArithmetic);
        if(!row.issue)allowed.set(operation(expr),row.answer);
    }
    assert.equal(allowed.get(relation),answer,id);
    for(const row of [n,m]){
        assert(row.index===index&&row.rule===n.rule&&row.source===source);
        for(const key of ['original','revised','demos']){
            if(key==='demos'&&bank===probe)continue;
            assert.deepEqual(row[key].order,n[key].order,'Encoder changed between profiles');
            assert.deepEqual(new Set(row[key].order.map(([op])=>op)),new Set(allowed.keys()));
        }
        for(const r of Object.values(row.selections)){
            assert(allowed.has(r.pick)&&r.elapsed>=0&&r.tokens>0&&r.prompt+r.cache<=3072);
        }
        if(held)assert.equal(row.rule,bank===validation?verifyRelations(query):bank===contrasts?verifyRoles(query):checkFacts(query,bank===exam),'Verifier changed since frozen run');
    }
    wrong+=Number(source!==expectedSource);
    const result={id,question:q.replace(/\n/g,' | '),source,expectedSource,relation,answer:answer??'UNKNOWN'};
    const record=(name,pick,ms)=>{
        assert(allowed.has(pick)&&ms>=0,name);
        const response=pick==='unknown'?'UNKNOWN':((source?source+' ':'')+allowed.get(pick));
        const actual=answerLine(response,source&&pick==='unknown'?query:q);
        const match=actual.id===expectedSource;
        const success=!actual.issue&&match&&actual.answer===answer&&pick===relation;
        const wrongSource=!!actual.id&&!match;
        wrong+=Number(wrongSource);
        (summary[name]??=[]).push({success,ms,wrongSource,group:id[0],id,pick,match,unknown:pick==='unknown'});
        result[name]=pick;
        result[name+' result']=response;
        return success;
    };
    for(const key of ['original','revised','demos']){
        if(key==='demos'&&bank===probe)continue;
        // Use the encoder from the first serial pass only. The second is a
        // reproducibility check, not another set of independent questions.
        record(key,n[key].order[0][0],n[key].ms);
    }
    record('rules',decide(n.rule,'unknown',[...allowed.keys()]),n.ruleMs);
    for(const [model,row] of [['Nano',n],['Mini',m]]){
        const {math,name,pair}=row.selections;
        record(model,math.pick,math.elapsed);
        if(name)record(model+' labels',name.pick,name.elapsed);
        if(!held)continue;
        const order=row[reference].order;
        const requested=shortlist(order);
        assert.equal(!!pair,!!requested);
        if(pair)assert(requested.includes(pair.pick));
        const proposed=pair?.pick??order[0][0];
        const routedMs=row[reference].ms+(pair?.elapsed??0);
        record(model+' hybrid',proposed,routedMs);
        const final=decide(row.rule,proposed,[...allowed.keys()]);
        record(model+' checked',final,row.ruleMs+routedMs);
        record(model+' early',final,row.ruleMs+(row.rule?0:routedMs));
        result[model+' consulted']=!!pair;
        result[model+' ms']=math.elapsed;
        result[model+' hybrid ms']=+routedMs.toFixed(2);
    }
    pairs.push(result);
}

if(csv){
    const field=x=>'"'+String(x).replaceAll('"','""')+'"';
    console.log(Object.keys(pairs[0]).map(field).join(','));
    for(const row of pairs)console.log(Object.values(row).map(field).join(','));
}else{
    const groups=[...new Set(bank.map(([id])=>id[0]))];
    const count=rows=>rows.filter(r=>r.success).length;
    console.log('Cases',bank.length,nano.setup.sha,'min MiB',nano.low,mini.low,'wrong sources',wrong);
    console.log('Policy |',groups.join(' '),'| total | ms p50 / p95 | false abstentions | unsupported answers | gate');
    for(const [method,rows] of Object.entries(summary)){
        const bankRows=groups.map(g=>rows.filter(x=>x.group===g));
        const gate=wrong===0&&bankRows.every(a=>count(a)>=0.95*a.length);
        const costs=rows.map(r=>r.ms);
        const failed=rows.filter(r=>!r.success);
        const abstained=failed.filter(r=>r.unknown).length;
        const guessed=rows.filter((r,i)=>bank[i][2]===null&&!r.unknown).length;
        console.log(method,'|',bankRows.map(count).join(' '),'|',count(rows),'|',med(costs).toFixed(2),quantile(costs,.95).toFixed(2),'|',abstained,'|',guessed,'|',gate?'pass':'fail');
    }
    if(held){
        console.log('Unresolved rules',nano.data.filter(r=>!r.rule).length);
        for(const key of ['original','revised','demos']){
            const hits=nano.data.map((r,i)=>r[key].order.slice(0,2).some(([op])=>op===bank[i][3]));
            console.log(key,'top two',hits.filter(Boolean).length);
        }
        for(const {setup,data} of [nano,mini]){
            const p=setup.profile==='nano'?'Nano':'Mini';
            const rows=data.map(r=>r.selections.math);
            const compare=(before,after)=>[
                after.filter((r,i)=>r.success&&!before[i].success).length,
                after.filter((r,i)=>!r.success&&before[i].success).length,
            ];
            console.log(p,'calls',data.filter(r=>r.selections.pair).length,'fixed/lost',
                compare(summary[reference],summary[p+' hybrid']),'after check',
                compare(summary[p+' hybrid'],summary[p+' checked']));
            console.log(p,'control p50',Object.fromEntries(['prompt','cache','tokens','prefill','decode','first'].map(field=>[field,med(rows.map(r=>r[field]))])));
            console.log(p,'unresolved',summary[p+' checked'].filter(r=>!r.success).map(r=>[r.id,r.pick]));
        }
    }
}
assert.equal(wrong,0,'A source selection failed');
