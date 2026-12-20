// Verify actual source provenance and integer menus separately from the encoder.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const src=file=>import(pathToFileURL(resolve(file)));
const {isolate,operation}=await src('scripts/frontagent-selection-policy.mjs');
const {execute}=await src('scripts/frontagent-reasoning-tool.mjs');
const {integerArithmetic}=await src('packages/console/src/components/agent/system1Requests.ts');
const previous=process.env.PREVIOUS_LAB, coverage=process.env.COVERAGE_LAB;
const normalized=r=>r.q.toLowerCase().replace(/\d+/g,'#');
const read=(dir,name)=>JSON.parse(readFileSync(resolve(dir,name+'.json'),'utf8'));
const cases=[];
const prior=read(previous,'valid');
const support=[...['probe','tune','validation','exam','confirm','contrasts'].flatMap(k=>prior[k]),
    ...read(previous,'hold'), ...read(coverage,'cards')];
assert.equal(support.length,912);
const seen=new Set(support.map(normalized));
for(const [dir,name] of [[previous,'challenge'],[coverage,'transfer'],[coverage,'checkset'],[process.env.EDIT_LAB,'fresh'],[process.env.OPT_LAB,'reserved'],[resolve(process.env.GOAL_LAB,'corrected'),'trial'],[resolve(process.env.GOAL_LAB,'corrected'),'donor'],[process.env.VERIFY_LAB,'test'],[process.env.VERIFY_LAB,'examples'],[process.env.VERIFY_LAB,'confirm']]){
    const rows=read(dir,name+'-keys'),inputs=read(dir,name);
    const byText=new Map();
    let named=0,actions=0;
    assert.equal(rows.length,inputs.length);
    for(const [i,r] of rows.entries()){
        const k=normalized(r);
        assert(!seen.has(k),k);
        const pattern=Math.floor(i/4);
        if(byText.has(k))assert.equal(pattern,byText.get(k));
        byText.set(k,pattern);
        assert.equal(r.group,Math.floor(i*4/rows.length));
        const raw=inputs[i];
        assert.equal(raw.q,r.q);
        if (['trial','test','confirm'].includes(name)) {
            const {id,text,q,source,key,value,labels}=r;
            cases.push(JSON.stringify({id,text,q,source,key,value,labels}));
        }
        assert.deepEqual(raw.labels,r.labels);
        const scope=isolate(r.text);
        assert.deepEqual(scope,{id:r.source,query:r.q});
        if(name==='challenge')assert.equal(raw.text,r.text);
        else assert.equal(raw.source,scope.id);
        if(scope.id){
            named++;
            const [request,x,y]=r.text.split('\n');
            assert.deepEqual(isolate([request,y,x].join('\n')),scope);
            const changed = [x,y].map(row=>row.startsWith(scope.id+' ') ? row : row.replace(/\d+/g,'99999'));
            assert.deepEqual(isolate([request,...changed].join('\n')),scope);
            assert.equal(isolate([request,x,x].join('\n')),null);
            assert.equal(isolate([request,scope.id==='A'?y:x].join('\n')),null);
            assert.equal(isolate([request,x,y.replace(/^B \w+:/,'B '+x.split(' ')[1])].join('\n')),null);
        }
        assert(Object.hasOwn(r.labels,r.key));
        for(const [op,exp] of Object.entries(r.labels)){
            const v=execute(exp,scope.query,integerArithmetic);
            assert.equal(v.issue,undefined);
            assert.equal(operation(exp),op);
            if(op===r.key)assert.equal(v.answer,r.value);
            actions++;
        }
    }
    for(const k of byText.keys())seen.add(k);
    if (['test','confirm','examples'].includes(name)) {
        assert.equal(byText.size,rows.length);
        assert.equal(named,{test:132,confirm:52,examples:33}[name]);
        assert.equal(actions,{test:2528,confirm:1008,examples:632}[name]);
    }
    console.log(name,rows.length,'unique',byText.size,'scoped',named,'legal',actions);
}

// These exact groups are also the blocks for the paired resampling in replay.py.
let scored = read(process.env.VERIFY_LAB, 'test-keys');
const alternatives = [0,1,2,3,4,5,6,7,8,25,26,27,28,29,30,31,32,50,51,52,53,54,55,56,57];
const compare = (i, j, missing) => {
    const a = scored[i], b = scored[j];
    assert.equal(a.source, b.source);
    assert.deepEqual(a.labels, b.labels);
    assert.equal(a.q.split('. ')[0], b.q.split('. ')[0]);
    assert.notEqual(a.q, b.q);
    assert.notEqual(a.key, b.key);
    assert.notEqual(a.key, 'unknown');
    assert.equal(b.key === 'unknown', missing);
};
for (let d = 0; d < 4; d++) {
    alternatives.forEach((x, k) => compare(4*x+d, 300+4*k+d, true));
    for (const x of [58,60,62,64]) compare(4*x+d, 4*(x+1)+d, false);
}
console.log('Verified 100 answerability pairs and 16 operation switches.');

scored=read(process.env.VERIFY_LAB, 'confirm-keys');
for(let d=0;d<4;d++){
    [0,1,2,3,10,11,12,20,21,22].forEach((x,k)=>compare(4*x+d,120+4*k+d,true));
    for(const x of [23,25]) compare(4*x+d,4*x+4+d,false);
}
assert.equal(scored.length,160);
console.log('Verified 40 confirmation pairs and 8 operation switches.');

assert.equal(cases.length,960);
writeFileSync(resolve(process.env.VERIFY_LAB,'questions.jsonl'),cases.join('\n')+'\n');
