// Post-evaluation diagnostics. Never use these rows to select the scored candidate.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prompt,parse} from './plan.mjs';

const file=f=>new URL(f,import.meta.url);
const rows=JSON.parse(readFileSync(file('fresh-typed-scored.json'))).filter(r=>r.group===1);
const controls=rows.map(({id,text})=>{
    let i=0;
    const amounts=['120','12','4'];
    const alt=text.replace(/\d+/g,()=>amounts[i++]);
    assert.equal(i,3);
    return {id:'m'+id,text:alt};
});
const data=rows.map(({id,text})=>({id,text})).concat(controls);
writeFileSync(file('paired.json'),JSON.stringify(data));
if(process.argv.includes('--score')){
    // Both guided conditions offer all 16 operator pairs and clarification.
    const logs=readFileSync(file('paired-guided.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(logs.length,40);
    const jobs=data.map(({id,text})=>({id,job:prompt(text,'guided')}));
    const fn=readFileSync(file('extra.mjs'),'utf8').match(/async function call[\s\S]*?\n}/)[0].replaceAll('\r\n','\n');
    const fingerprints=[fn,fn.replaceAll('\n','\r\n')].map(code=>createHash('sha256')
        .update(JSON.stringify([jobs,'guided',code])).digest('hex'));
    assert(logs.every(row=>fingerprints.includes(row.digest)));
    const byId=new Map(logs.map(r=>[r.id,r]));
    const scores=[0,0,0],changed=[0,0],lost=[0,0],gained=[0,0];
    let total=0;
    for(const [i,r] of rows.entries()){
        const matched=controls[i];
        assert.equal(prompt(matched.text,'guided').menu.length,17);
        assert.equal(prompt(r.text,'guided').menu.length,17);
        assert.deepEqual(prompt(r.text,'typed').messages,prompt(r.text,'guided').messages);
        const plans=[r.plan,parse(r.text,'guided',byId.get(r.id).pick),
                     parse(matched.text,'guided',byId.get(matched.id).pick)];
        assert(!plans.includes('invalid'));
        total+=prompt(r.text,'typed').menu.length-1;
        for(let j=0;j<3;j++){
            scores[j]+=Number(plans[j]===r.expected);
            if(j===2)break;
            changed[j]+=Number(plans[j]!==plans[j+1]);
            gained[j]+=Number(plans[j]!==r.expected&&plans[j+1]===r.expected);
            lost[j]+=Number(plans[j]===r.expected&&plans[j+1]!==r.expected);
        }
    }
    console.log({scores,changed,gained,lost,originalMeanPlans:total/20});
}
