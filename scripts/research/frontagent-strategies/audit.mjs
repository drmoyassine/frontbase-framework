// Secondary reporting only. Never consumed by prompt generation.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {first,revise} from './policy.mjs';
import {decode} from './strategies.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const logs=name=>read(name+'.jsonl').trim().split('\n').map(JSON.parse);
const cases=JSON.parse(read('screen.json'));
const keys=JSON.parse(read('screen-key.json'));
for(const bank of ['screen','screen-web']){
    const records=logs(bank);
    const flags=[];
    for(const {id,phase,pick} of records){
        const item=cases.find(q=>q.id===id);
        if(item.kind!=='lookup')continue;
        const [_,...rows]=item.text.split('\n');
        const target=rows.find(r=>r.startsWith(keys[id].source+' '));
        const rival=rows.find(r=>!r.startsWith(keys[id].source+' '));
        const original=records.find(r=>r.phase==='c1'&&r.id===id);
        for(const job of [first(item),revise(item,original.pick)]){
            assert(!JSON.stringify(job).includes(rival),'Rival reached inference');
        }
        if(pick!=='?'&&!target.includes(pick)&&rival.includes(pick))flags.push({id,phase,pick});
    }
    console.log(bank,'unsupported status also present in rival row',flags);
}
const test=JSON.parse(read('freshD.json'));
const gold=JSON.parse(read('freshD-key.json'));
const outputs=logs('freshD');
for(const [a,b] of [['direct','cued'],['text','guided'],['direct','text'],['cued','guided']]){
    const changes={fixed:0,lost:0,sameAnswer:0};
    const by={};
    for(const item of test){
        const answers=[a,b].map(phase=>decode(item,phase,outputs.find(r=>r.id===item.id&&r.phase===phase).pick).answer);
        const ok=answers.map(x=>x===gold[item.id].expected);
        changes.fixed+=Number(!ok[0]&&ok[1]);
        changes.lost+=Number(ok[0]&&!ok[1]);
        changes.sameAnswer+=Number(answers[0]===answers[1]);
        by[item.kind]=(by[item.kind]??0)+Number(ok[1])-Number(ok[0]);
    }
    console.log(a,b,changes,JSON.stringify(by));
}
console.log('Label frequency in fresh keys',test.reduce((tot,item)=>{
    const n=item.options.indexOf(gold[item.id].expected);
    tot[n]++;
    return tot;
},[0,0,0,0]));

const causeKeys=JSON.parse(read('causes-key.json'));
const diagnostics=logs('causes');
const aggregate={};
for(const row of diagnostics){
    const key=causeKeys[row.id];
    const x=aggregate[key.arm]??={supported:0,missing:0};
    x[key.group]+=Number(row.pick===key.expected);
}
assert.equal(diagnostics.length,36);
console.log('Diagnostic follow-up',aggregate);
