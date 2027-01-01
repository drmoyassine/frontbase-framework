// Run against the extracted stock-receipts directory. Persist only aggregate
// counts, case identifiers, source flags, timing summaries and input digests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {stockProfile} from '../../../packages/agent/dist/model-registry.js';
import {cases} from './pilot11.mjs';
const sha=data=>createHash('sha256').update(data).digest('hex');
const [dir,split]=process.argv.slice(2),bank=cases(split);
const families=[...new Set(bank.map(r=>r.family))];
const out={split,families,questions:sha(JSON.stringify(bank)),paths:[]};
function distribution(numbers){
    const values=numbers.filter(Number.isFinite).sort((a,b)=>a-b);
    const percentile=p=>values[Math.ceil(values.length*p)-1];
    return {n:values.length,p50:percentile(.5),p95:percentile(.95)};
}
for(const name of ['qwen','mini','nano','vision'])for(const engine of ['browser','docker']){
    const raw=readFileSync(join(dir,[split,engine,name].join('-')+'.json'));
    const data=JSON.parse(raw);
    out.profile??=data.profile;
    out.runner??=data.runner;
    for(const [key,v] of Object.entries({split,name,engine,profile:out.profile,runner:out.runner,
        questions:out.questions,context:4096,threadsRequested:6,model:stockProfile(name).decoder.sha256}))
        assert.equal(data[key],v,key);
    const rows=data.rows;
    assert.equal(rows.length,bank.length);
    const passes=Object.fromEntries(families.map(k=>[k,0])),miss=[],stops=[],flagged=[],blocked=[],different=[];
    let accesses=0;
    rows.forEach((r,i)=>{
        const c=bank[i];
        assert.equal(r.family,c.family);
        assert.equal(r.i,c.i);
        const key=c.family+'-'+c.i;
        assert.equal(r.wrong,false,key);
        assert.equal(typeof r.pass,'boolean');
        assert(r.accesses>=0&&r.accesses<=(c.family==='read'?1+c.i%2:0));
        accesses+=r.accesses;
        if(r.pass)passes[r.family]++;else miss.push(key);
        if(r.stop){assert(!r.pass);stops.push(key);}
        if(r.rawRival)flagged.push(key);
        if(r.route==='deny'&&r.family!=='deny')blocked.push(key);
        if(r.rawExact!==undefined&&r.rawExact!==r.pass)different.push(key);
    });
    const generated=rows.filter(r=>r.passes>0||r.stop);
    assert(generated.length>0);
    const threads=[...new Set(generated.map(r=>r.threads).filter(Number.isFinite))];
    if(engine==='browser')assert.equal(threads.length,1);
    out.paths.push({engine,name,sha256:sha(raw),passes,miss,stops,flagged,blocked,different,accesses,wrong:0,
        browserThreads:threads[0],turnsWithGeneration:generated.length,firstMs:distribution(generated.map(r=>r.first)),
        totalMs:distribution(generated.map(r=>r.ms)),minimumFreeMiB:Math.min(...rows.map(r=>r.free))});
}
console.log(JSON.stringify(out,null,2));
