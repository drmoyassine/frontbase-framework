// Verify the fixture and policy contracts without loading any model.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {integerArithmetic} from '../packages/console/src/components/agent/system1Requests.ts';
import {screen,fresh,choices} from './frontagent-reasoning-cases.mjs';
import {execute} from './frontagent-reasoning-tool.mjs';
import {probe,tune,exam,confirm,contrasts} from './frontagent-selection-cases.mjs';
import {isolate,normalize,withExamples,catalog,operation,shortlist,decide,checkFacts,verifyRoles} from './frontagent-selection-policy.mjs';

assert.equal(createHash('sha256').update(JSON.stringify(exam)).digest('hex'),
    '12c8b3f6a66f284b38b95389b562805a0cc3983d308145cfcbd0974e781e1847');
assert.equal(createHash('sha256').update(JSON.stringify(confirm)).digest('hex'),
    'e35b2671417340e234114750de3fa24050cda0c6e887e731b7c2bfaa1fb3677f');
assert.equal(createHash('sha256').update(JSON.stringify(contrasts)).digest('hex'),
    'e35175bfe579a7be11f3b8345f706d4dcacb7d125a037dda1f649a08c97482c4');
for(let i=0;i<contrasts.length;i+=2){
    const left=contrasts[i],right=contrasts[i+1];
    assert.deepEqual(left[1].match(/\d+/g),right[1].match(/\d+/g));
    assert.notEqual(left[3],right[3]);
}
const demos=withExamples([...screen,...fresh]);
const training=new Set(Object.values(demos).flat());
assert.equal(Object.values(demos).flat().length-Object.values(catalog).flat().length,64);
const seen=new Set(),used=new Set();
let mutations=0;
const allowed=q=>new Map(Object.values(choices(q)).flatMap(expr=>{
    const r=execute(expr,q,integerArithmetic);
    return r.issue?[]:[[operation(expr),r.answer]];
}));
for(const [id,q,answer,expected,src=''] of [...probe,...tune,...exam,...confirm,...contrasts]){
    assert(!seen.has(id));
    seen.add(id);
    const {id:row,query}=isolate(q);
    assert.equal(src,row);
    assert(!query.includes('\n'));
    assert(!training.has(normalize(query)),id);
    assert(!used.has(normalize(query)),id);
    used.add(normalize(query));
    const keys=allowed(query);
    assert.equal(keys.get(expected),answer,id);
    assert(keys.has('unknown')&&!keys.has(undefined));
    if(!src)continue;
    const [request,a,b]=q.split('\n');
    assert.deepEqual(isolate([request,b,a].join('\n')),{query,id:row});
    const rival=src==='A'?b:a;
    const only=q.replace(rival,rival.split(':')[0]+': unrelated field 778899');
    assert.deepEqual(isolate(only),{query,id:row});
    const swapped=isolate([request,'A'+b.slice(1),'B'+a.slice(1)].join('\n'));
    assert.deepEqual(swapped,{query,id:src==='A'?'B':'A'});
    mutations+=3;
}
for(const row of ['No match','Find King and Kingfish','Count Kingdom']){
    assert.equal(isolate(row+'\nA King: 18 + 22\nB Kingfish: 17 + 42'),null);
}
for(const pair of ['A Hill: 32\nB Hill: 35','A Hill: 20\nA Cliff: 50','A Hill: 42\nother data']){
    assert.equal(isolate('Find Hill\n'+pair),null);
}
for(const [,q,answer] of [...screen,...fresh]){
    const {query}=isolate(q);
    const expression=Object.entries(demos).find(([,items])=>items.includes(normalize(query)))?.[0];
    assert(expression);
    assert.equal(allowed(query).get(operation(expression)),answer);
}
for(const bank of [exam,confirm])for(const g of ['S','J','R','U'])assert.equal(bank.filter(([id])=>id.startsWith(g)).length,20);
// Negative evidence is never upgraded to a computation by a model guess.
for(const [id,q,,label] of exam){
    assert.equal(checkFacts(isolate(q).query),label,'postmortem regression '+id);
}
for(const [id,q,,label] of [...probe,...tune,...exam,...confirm]){
    assert.equal(verifyRoles(isolate(q).query),label,'role regression '+id);
}
for(const [id,q,answer] of [...screen,...fresh]){
    const {query}=isolate(q);
    assert.equal(allowed(query).get(verifyRoles(query)),answer,id);
}
assert.deepEqual(shortlist([['add',.82],['divide',.81]]),['add','divide','unknown']);
assert.equal(shortlist([['multiply',.8],['divide',.4]]),null);
assert.equal(decide('divide','multiply',['multiply','unknown']),'unknown');
assert.equal(decide(null,'multiply',['multiply','unknown']),'multiply');
assert.equal(checkFacts('A cargo of 12 pallets weighed 25 kg each. How much did it cost?'),'unknown');
assert.equal(checkFacts('We sell 22 packets here and 19 there. How many were sold in all?'),'add');
console.log('PASS',seen.size,'distinct selection cases,',mutations,'row mutations, ambiguous inputs, 64 references and routing contracts');
