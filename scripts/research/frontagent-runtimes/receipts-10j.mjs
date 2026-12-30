// Offline consistency check. Never count a receipt replay as a new inference.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {generationProfiles} from '../../../packages/agent/dist/model-registry.js';

const base=new URL('../../../docs/evidence/benchmarks/frontagent-10/',import.meta.url);
const load=name=>JSON.parse(readFileSync(new URL(name+'.json',base),'utf8'));
const signed=load('connected-9i');
const bank=load('docker');
const doc=readFileSync(new URL('../../frontagent-10.md',base),'utf8');

function verify(row,pairs) {
    for(const [field,expected] of Object.entries({window:4096,revision:2,wrongSource:0,conflicts:1,
        checks:7*pairs,denied:2,streamed:4*pairs,dispatches:4*pairs+1,interruptions:1,
        revoked:pairs,clarified:2*pairs,mixed:pairs,profile:signed.profile})){
        assert.equal(row[field],expected,field);
    }
    assert(row.minAvailableMiB>=2048);
    assert(Number.isInteger(row.exact)&&row.exact>=0&&row.exact<=row.streamed);
}
assert.equal(signed.stage,'passed');
assert.equal(signed.serviceRemoved,true);
assert.equal(signed.exact,40);
verify(signed,10);
assert.equal(bank.stage,'passed');
assert.equal(bank.threads,6);
assert.deepEqual(bank.subjects,[26,27]);
assert.deepEqual(bank.rows.map(r=>r.profileId),generationProfiles.map(p=>p.id));
const format=n=>n.toLocaleString('en-US');
let total=0;
for(const [i,r] of bank.rows.entries()){
    verify(r,bank.subjects.length);
    assert.equal(r.model,generationProfiles[i].alias);
    assert.equal(r.latency.length,r.streamed);
    const times=r.latency.map(({firstMs,totalMs})=>{
        assert(Number.isInteger(firstMs)&&firstMs>=0&&firstMs<=totalMs);
        return firstMs;
    }).sort((a,b)=>a-b);
    const p50=Math.round((times[3]+times[4])/2),p95=times[7];
    const cells='| '+r.exact+' | '+format(r.loadMs)+' | '+format(p50)+' / '+format(p95)+' | '+format(r.minAvailableMiB)+' |';
    assert(doc.includes(cells),'measurement mismatch for '+r.profileId);
    total+=r.exact;
}
assert.equal(total,31);
const repeat=bank.miniRepeat;
verify(repeat,4);
assert.equal(repeat.profileId,'mini');
assert.equal(repeat.exact,14);
assert.equal(repeat.misses.length,repeat.streamed-repeat.exact);
assert(repeat.misses.every(m=>m.containsAnswer));
console.log('Frozen 9I and 10B receipts agree with the published matrix. No model was loaded.');
