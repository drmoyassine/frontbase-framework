// Combine only changed-inference retests with a replay of unchanged inputs.
// This is not a second blind qualification. Fresh scores exclude all retries.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {cases} from './independent-cases.mjs';
import {stamp} from './independent.mjs';
assert.equal(process.env.FRONTAGENT_F63,'confirm');
const [first,current]=process.argv.slice(2);
const read=(dir,name)=>readFileSync(join(dir,name),'utf8');
const load=(dir,name)=>JSON.parse(read(dir,name).replace(/^\uFEFF/,''));
const baseline=load(first,'report.json');
const replay=load(first,'replay.json');
const candidate=load(current,'report.json');
assert.equal(baseline.stamp,replay.original);
assert.equal(candidate.stamp,stamp);
const report={frozen:baseline.stamp,replay:replay.stamp,confirm:stamp,models:{}};
const types=['single','multi','absent','rival','ambiguous','conflict','conversation'];
const key=c=>c.type+'-'+c.i;
const extraction=types.slice(0,4);
for(const [model,summary] of Object.entries(candidate.models)){
    const file=read(current,model+'.jsonl');
    assert.equal(createHash('sha256').update(file).digest('hex'),summary.sha256);
    const rows=file.trim().split('\n').map(l=>JSON.parse(l));
    assert.equal(rows.length,cases.length);
    const fresh={},retests={},combined={},prior=replay.models[model];
    for(const [i,r] of rows.entries()){
        const c=cases[i];
        assert.equal(r.id,key(c));
        assert.equal(r.stamp,stamp);
        if(c.i>=1000){
            const id=(c.i>=2000?'old/':'')+c.type+'-'+c.i%1000;
            retests[id]=r.error??r.ok;
            continue;
        }
        const score=fresh[c.type]??={n:0,pass:0,withheld:0,offers:0,errors:0};
        score.n++;score.pass+=+r.ok;score.withheld+=+!!r.withheld;
        score.offers+=+!!r.offered;score.errors+=+!!r.error;
    }
    for(const type of types)assert.equal(fresh[type].n,20);
    for(const type of extraction){
        const {n,correct}=prior.byCategory[type];
        const changed=replay.changed.filter(id=>id.startsWith(type+'-'));
        assert.equal(n+changed.length,100);
        for(const id of changed)assert(Object.hasOwn(retests,id));
        combined[type]=correct+changed.filter(id=>retests[id]===true).length;
    }
    const missed=rows.filter((r,i)=>cases[i].i<1000 && extraction.includes(r.type) && !r.ok && !r.withheld && !r.error);
    report.models[model]={fresh,retests,combined,losses:prior.losses,
        visibleMisses:missed.map(r=>r.id),unexpected:summary.wrong,
        reviewedSources:[...prior.wrong,...summary.reviewSourceIds]};
}
console.log(JSON.stringify(report,null,2));
