// Read only synthetic extraction output. Does not need weights or credentials.
// node f62-report.mjs <runtime.log> ... > scores.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';
import {grade} from './f62-development.mjs';
import {fresh} from './f62-fresh.mjs';
import {confirm} from './f62-confirm.mjs';
const sets={confirm:confirm(),fresh:fresh('fresh')};
const count=(rows,predicate)=>rows.filter(predicate).length;
function latency(rows,field){
    const times=rows.map(row=>row[field]).filter(Number.isFinite).sort((a,b)=>a-b);
    if(!times.length)return null;
    const mid=Math.floor(times.length/2);
    return {median:(times[mid]+times[Math.floor((times.length-1)/2)])/2,
        p95:times[Math.ceil(times.length*.95)-1],max:times.at(-1)};
}
let digest;
// Optional replay isolates changes to the final value check. It is not
// a second model observation. Never rewrite the original scored answers.
const replay=process.argv.includes('--replay');
const planner=replay?(await import('../../../packages/agent/dist/control-plane/index.js')).prepareExtraction:undefined;
const results=[];
for(const path of process.argv.slice(2).filter(p=>p!=='--replay')){
    const log=readFileSync(path,'utf8');
    const hash=/^Frozen revision \d+ ([a-f0-9]{64})/m.exec(log)?.[1];
    assert(hash);
    digest??=hash;
    assert.equal(hash,digest,'Mixed profile revisions');
    const rows=log.split(/\r?\n/).filter(l=>l.startsWith('extract ')).map(l=>JSON.parse(l.slice(8)));
    const run={file:basename(path),banks:{}};
    for(const [bank,cases] of Object.entries(sets)){
        const sample=rows.filter(r=>r.bank===bank);
        assert.equal(sample.length,cases.length,bank+' '+path);
        const scored=sample.map((r,i)=>{
            const c=cases[i];
            assert.equal(r.i,i);
            assert.equal(r.category,c.category);
            assert.equal(r.generated,c.category!=='ambiguous');
            if(r.generated){
                assert.equal(typeof r.raw,'string');
                if(r.threads!==undefined)assert.equal(r.threads,6);
                assert.equal(r.exact,grade(c,r.text).exact);
            }else assert(r.exact && /which/i.test(r.text));
            assert.equal(r.wrong,grade(c,r.text).wrong);
            const before=r.generated?grade(c,r.raw):undefined;
            let replayText;
            if(planner && r.generated){
                const plan=planner(c.question);
                assert.equal(plan?.kind,'extract');
                assert.equal(plan.validate(c.answer),c.answer);
                if(c.rival)assert.notEqual(plan.validate(c.rival),c.rival);
                replayText=plan.validate(r.raw);
                assert.equal(grade(c,replayText).wrong,false);
                if(replayText!==r.text)console.error(run.file,bank,i,'validator changed the response');
            }
            return {...r,replayText,expected:r.generated?c.answer:'clarify',rawExact:before?.exact,rawFlag:before?.wrong};
        });
        const byCategory={};
        for(const category of new Set(cases.map(c=>c.category))){
            const group=scored.filter(r=>r.category===category);
            byCategory[category]={n:group.length,generated:count(group,r=>r.generated),rawExact:count(group,r=>r.rawExact),
                visibleExact:count(group,r=>r.exact),blocked:count(group,r=>r.blocked),falseMissing:count(group,r=>r.falseMissing),
                rawSourceFlags:count(group,r=>r.rawFlag),visibleSourceFlags:count(group,r=>r.wrong)};
        }
        const generated=scored.filter(r=>r.generated);
        run.banks[bank]={byCategory,firstMs:latency(generated,'first'),totalMs:latency(generated,'ms'),cases:scored};
    }
    results.push(run);
}
assert(results.length>0,'Provide one or more complete run logs');
console.log(JSON.stringify({profile:digest,results},null,2));
