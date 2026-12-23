// Replay only synthetic outputs with unchanged generator input. Verify
// original scores before making a formatter change. Treat changed inputs
// as new inferences and exclude them from the replay denominator.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {cases} from './independent-cases.mjs';
import {prepareExtraction,EXTRACTION_INSTRUCTIONS} from '../../../packages/agent/dist/control-plane/index.js';
import {stamp} from './independent.mjs';

const directory=process.argv[2];
assert.equal(process.env.FRONTAGENT_F63,'fresh');
const read=filename=>readFileSync(join(directory,filename),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
const snapshot=process.argv.includes('--snapshot');
const original=JSON.parse(read('report.json').replace(/^\uFEFF/,''));
assert.equal(original.stamp,'2291a1c3bfffd174be5edf3c664789bf952b7a6ba3eca6928206c55699074694');
const key=c=>c.type+'-'+c.i;
const norm=s=>' '+s.trim().toLowerCase().normalize('NFKC')+' ';
const bank=cases.map(c=>{
    if(!['single','multi','absent','rival'].includes(c.type))return null;
    const plan=prepareExtraction(c.q);
    assert.equal(plan?.kind,'extract',c.q);
    const signature=hash(JSON.stringify([c,EXTRACTION_INSTRUCTIONS,plan.content]));
    return {c,plan,signature};
});
const signatures=bank.map(r=>r?.signature??null);
const path='inputs.json';
if(snapshot)assert.equal(stamp,original.stamp);
const before=snapshot?signatures:JSON.parse(read(path));
assert.equal(before.length,signatures.length);
const changed=cases.filter((_,i)=>before[i]!==signatures[i]).map(key);
const result={original:original.stamp,stamp,changed,models:{}};
for(const [model,summary] of Object.entries(original.models)){
    const text=read(model+'.jsonl');
    assert.equal(hash(text),summary.sha256);
    const rows=text.trim().split('\n').map(s=>JSON.parse(s));
    const tally={n:0,errors:0,previous:0,current:0,withheld:0,wrong:[],losses:[],byCategory:{}};
    for(const [i,row] of rows.entries()){
        const p=bank[i];
        if(!p||changed.includes(row.id))continue;
        const {c,plan}=p;
        assert.equal(row.id,key(c));
        const score=tally.byCategory[c.type]??={n:0,correct:0};
        tally.n++;score.n++;
        if(row.error){tally.errors++;continue;}
        assert.equal(row.source,'field-v2');
        assert(row.passes && row.raw && !row.offered && !row.access);
        const value=plan.validate(row.raw);
        if(snapshot)assert.equal(value,row.text,model+' '+row.id);
        if(row.ok)tally.previous++;
        if(value===c.answer){tally.current++;score.correct++;}
        else{
            if(row.ok)tally.losses.push(row.id);
            if(/couldn.t verify/i.test(value))tally.withheld++;
            if(c.forbidden.some(v=>norm(v).includes(norm(value)) || norm(value).includes(norm(v))))tally.wrong.push(row.id);
        }
    }
    result.models[model]=tally;
}
if(snapshot)writeFileSync(join(directory,path),JSON.stringify(signatures),{flag:'wx'});
console.log(JSON.stringify(result,null,2));
