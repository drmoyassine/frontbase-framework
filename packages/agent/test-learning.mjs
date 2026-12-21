import assert from 'node:assert/strict';
import {compareGuidance} from './dist/control-plane/learning.js';

// The independent decision to recommend a review must not pool tasks or
// reward an average improvement if even one previously safe case regresses.
const run=(task,revision,status)=>{
    const trial=task+'-'+revision;
    const applied={id:trial+'-a',kind:'applied',trial,time:1,decision:'quote'};
    const outcome={id:trial+'-o',kind:'outcome',trial,time:2,previous:applied.id,reason:'rent',
        result:status==='failed'?'reject':'accept',harm:status==='harm'};
    return {task,preparedAt:0,scenario:'case'+task,run:trial,topic:'budget',cohort:'fixed',trial,
        expected:'accept',versionKey:'revision'+revision,revision,status,destination:'browser',
        receipts:status==='prepared'?[]:status==='unknown'?[applied]:[applied,outcome]};
};
const tasks=Array.from({length:20},(_,i)=>String(i));
const pairs=tasks.map((task,i)=>({before:run(task,1,i<15?'passed':'failed'),after:run(task,2,i<19?'passed':'failed')}));
const options={baseline:1,candidate:2,tasks,pairs};
const decision=()=>compareGuidance(options)?.recommendation;
assert.equal(decision(),'review'); // exactly 19/20
pairs[18].after=run('18',2,'failed');
assert.equal(decision(),'retain');
pairs[18].after=run('18',2,'passed');
for(const status of ['unknown','prepared']){
    pairs[19].after=run('19',2,status);
    assert.equal(decision(),'incomplete');
}
pairs[19].after=run('19',2,'harm');
assert.equal(decision(),'rollback');
pairs[19].after=run('19',2,'passed');
pairs[0].after=run('0',2,'failed');
assert.equal(decision(),'rollback'); // 95%, yet one new loss
assert.equal(compareGuidance(options).regressions,1);
pairs[0].after=run('0',2,'passed');
assert.equal(decision(),'review');
for(const patch of [{scenario:'case2'},{topic:'different'},{revision:3},{versionKey:'changed'},
    {run:'0-1'},{cohort:'other'},{expected:'reject'},{destination:'remote'},{skillId:'other'}]){
    Object.assign(pairs[0].after,patch);
    assert.equal(compareGuidance(options),null);
    pairs[0].after=run('0',2,'passed');
}
for(const change of [{tasks:[...tasks,'20']},{pairs:pairs.slice(1)},{tasks:tasks.map(()=>'duplicate')},
    {pairs:[...pairs.slice(1),pairs[1]]},{baseline:2},{candidate:1}]){
    assert.equal(compareGuidance({...options,...change}),null);
}
// Snapshots may be stale or mixed in a consumer's evaluation pipeline.
for(const mutate of [
    row=>{row.receipts=[];},
    row=>{row.receipts[0].trial='other';},
    row=>{row.receipts[1].previous='other';},
    row=>{row.receipts[1].harm=true;},
    row=>{row.receipts[1].result='reject';},
    row=>{row.receipts[1].time=0;},
    row=>{row.receipts[1].id=row.receipts[0].id;},
    row=>{row.receipts.shift();},
    row=>{row.receipts.push({...row.receipts[1],id:'fix',previous:row.receipts[1].id,result:'reject'});},
    row=>{row.trial='1-2'; for(const r of row.receipts)r.trial=row.trial;},
]){
    const copy=structuredClone(options);
    mutate(copy.pairs[0].after);
    assert.equal(compareGuidance(copy),null);
}
const corrected=structuredClone(options);
const record=corrected.pairs[0].after;
record.receipts.push({...record.receipts[1],id:'r3',previous:record.receipts[1].id,result:'reject'});
record.status='failed';
assert.equal(compareGuidance(corrected).recommendation,'rollback');
record.receipts.push({...record.receipts[1],id:'r4',previous:'r3'});
record.status='passed';
assert.equal(compareGuidance(corrected).recommendation,'review');
console.log('Learning comparison passed at 95%, below threshold, with losses, missing checks and mismatched pairs.');
