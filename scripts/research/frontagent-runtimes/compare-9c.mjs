// Compare sanitized receipts. The same generation prompt is required for
// browser-to-host parity. A second, browser-only prompt is a controlled trial.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cases} from './audit-9a.mjs';

const [nativeFile,baseFile,trialFile]=process.argv.slice(2);
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const native=read(nativeFile),base=read(baseFile);
const trial=trialFile?read(trialFile):undefined;
assert.equal(base.profileSHA256,native.digest);
assert.equal(base.threads,6);
assert.equal(base.context,4096);
assert.equal(native.context,4096);
assert.equal(native.threadsConfigured,6);
assert.equal(new Set(base.banks).size,base.banks.length);
const rowsFor=(receipt,i)=>receipt.details.filter(r=>r[0]===i && !['tool','ordinary'].includes(r[1]));
const decisions=rows=>rows.map(r=>r.slice(0,4));
let matched=0,peakDelta=0;
const counts={};
for(const i of base.banks){
    const rows=rowsFor(base,i);
    const samples=cases(i);
    assert.deepEqual(rows.map(r=>r[1]),samples.map(c=>c.kind));
    for(const [j,row] of rows.entries()){
        const c=samples[j];
        const expected=c.index===undefined?null:(c.index?'beta':'alpha')+i;
        assert.equal(row[2],expected);
        if(row[3])assert.equal(row[3],expected);
        const group=counts[c.kind]??={passed:0,total:0};
        group.total++;
        if(row[3]===expected)group.passed++;
    }
    for(const dest of ['docker','remote']){
        const hosted=native.rows.filter(r=>r[0]===dest && r[1]===i).map(r=>r.slice(1));
        assert.deepEqual(decisions(rows),decisions(hosted));
        const calls=base.embeddings.filter(r=>r[0]===i);
        for(const [j,row] of rows.entries()){
            const scores=hosted[j][7];
            assert.equal(!!row[5],!!scores);
            if(!scores)continue;
            assert.deepEqual(calls.shift(),[i,row[1],'ready',hosted[j][4],hosted[j][5]]);
            assert.equal(row[5].length,scores.length);
            for(const [k,value] of scores.entries())peakDelta=Math.max(peakDelta,Math.abs(row[5][k]-value));
        }
        assert.equal(calls.length,0);
    }
    matched+=rows.length;
    if(trial)assert.deepEqual(decisions(rows),decisions(rowsFor(trial,i)));
}
if(trial){
    assert.deepEqual(trial.banks,base.banks);
    assert.notEqual(trial.profileSHA256,base.profileSHA256);
    assert.equal(trial.context,base.context);
    assert.equal(trial.threads,base.threads);
}
console.log(JSON.stringify({matched,peakDelta,counts,baseline:base.counts,trial:trial?.counts}));
