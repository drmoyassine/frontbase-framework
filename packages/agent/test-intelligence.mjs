import assert from 'node:assert/strict';
import {intelligenceQuery,resolveIntelligence} from './dist/control-plane/index.js';

// Untrusted replies, out-of-order sync and independent simultaneous sources.
function item(kind,time,text,task='travel',extra={}){
    return {kind,time,text,field:'city',task,order:time,id:crypto.randomUUID(),author:task,
        recordedAt:time+100,...extra};
}
const read=(events,at=50)=>resolveIntelligence('city','preference',events,at);
const old=item('user',10,'Oslo'),current=item('user',20,'York');
const guess=item('proposal',30,'Prague');
assert.equal(read([current,old,guess]).answer.entry.source.id,current.id);
assert.equal(read([current,old,guess],19).answer.entry.source.id,old.id);
assert.equal(read([current,old,guess],20).answer.entry.source.id,current.id);
assert.equal(read([guess]).answer.status,'unknown');
assert.equal(read([current,item('application',30,'Dover')]).answer.status,'conflict');
assert.equal(read([old,{...current,validUntil:40}]).answer.status,'unknown');
assert.equal(read([current,item('user',20,'Dover','parallel')]).answer.status,'conflict',
    'Simultaneous changes on different tasks do not have a causal order.');
console.log('Temporal smoke passed');
for(const events of [[current,item('user',20,'Dover','parallel')],[item('user',20,'Dover','parallel'),current]]){
    const next=item('user',30,'Bergen');
    assert.equal(read(events).answer.status,'conflict');
    assert.equal(read([...events,next],25).answer.status,'conflict');
    assert.equal(read([...events,next],30).answer.entry.replaces.length,2);
}
const updated={...current,order:21,id:crypto.randomUUID(),text:'Salem'};
assert.equal(read([updated,current]).answer.entry.source.id,updated.id);
assert.equal(read([old,current],9).answer.status,'unknown');
assert.equal(read([item('user',5,'Leeds','travel',{validFrom:10,validUntil:15})],15).answer.status,'unknown');
assert.equal(read([item('application',1,'Belfast'),item('tool',2,'Error','travel',{outcome:'failed'})]).answer.status,'unknown');
assert.equal(read([item('assistant',1,'Dublin')]).answer.status,'unknown');
assert.equal(read([guess]).history[0].status,'proposed');
assert.equal(read([current,guess]).answer.entry.text,'York');
console.log('Independent conflicts, same-task corrections, expiry, negative sources and proposals passed.');
for(const input of ['What is my previous budget?','What was my city?','My original goal',
    'What was my goal on 2025-02-30?','What was my budget this week?','My goal and budget']){
    assert.equal(intelligenceQuery(input),undefined);
}
assert.deepEqual(intelligenceQuery('What was my budget on 2024-02-29?'),
    {field:'budget',asOf:Date.UTC(2024,2,1)-1});
let seed=2911;
const random=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
// Exercise the half-open boundaries before, at and after corrections across
// independent tasks. Ingest order is deliberately unrelated to valid time.
for(let n=0;n<1000;n++){
    const time=100+random(10000),duration=2+random(100);
    const first=item('user',time-10,'prior '+n);
    const change=item('user',time-5,'current '+n,'amend',{validFrom:time,validUntil:time+duration});
    const stale=item('user',time-20,'late '+n,'secondary',{recordedAt:time+50});
    const inferred=item('proposal',time+1,'guess '+n);
    const events=[first,change,stale,inferred];
    for(let i=events.length-1;i>0;i--){
        const j=random(i+1);
        [events[i],events[j]]=[events[j],events[i]];
    }
    for(const [at,expected] of [[time-1,first],[time,change],[time+duration-1,change]]){
        const {answer}=read(events,at);
        assert.equal(answer.entry.source.id,expected.id);
        assert.equal(answer.entry.source.task,expected.task);
        assert.equal(answer.entry.text,expected.text);
    }
    assert.equal(read(events,time+duration).answer.status,'unknown');
    assert.equal(read([...events,item('application',time,'contrary '+n,'ledger')],time).answer.status,'conflict');
}
console.log('1,000 seeded histories passed 3,000 supported reads, 1,000 expiries and 1,000 conflicts.');
