// No model scoring here. Inconclusive evidence counts as a miss, even if
// the correct action would have been to abstain. Keep all failed cases.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {integerArithmetic} from '../packages/console/src/components/agent/system1Requests.ts';
import {isolate,operation,verifyRoles,verifyRelations,normalize} from './frontagent-selection-policy.mjs';
import {screen,fresh,choices} from './frontagent-reasoning-cases.mjs';
import {probe,tune,exam,confirm,contrasts,validation} from './frontagent-selection-cases.mjs';
import {execute} from './frontagent-reasoning-tool.mjs';
const seen=new Set();
const run=(text,method)=>{
    const {query,id}=isolate(text);
    const pick=method(query);
    const expr=Object.values(choices(query)).find(v=>operation(v)===pick);
    return {id,pick,...(expr?{value:execute(expr,query,integerArithmetic).answer}:{})};
};
for(const row of [...screen,...fresh,...probe,...tune,...exam,...confirm,...contrasts]){
    const [id,q,ans,fourth,fifth]=row;
    const r=run(q,verifyRelations);
    assert.equal(r.value,ans,id);
    if(fourth?.length>1)assert.equal(r.pick,fourth,id);
    assert.equal(r.id,fourth?.length===1?fourth:fifth??'',id);
    seen.add(normalize(isolate(q).query));
}
assert.equal(createHash('sha256').update(JSON.stringify(validation)).digest('hex'),
    '9bf6ca981c622ba766fac649a02664424742408191730600c854b16b7896c1c4');
const rows=validation.map(([group,text,answer,op,source=''],index)=>{
    const normalized=normalize(isolate(text).query);
    assert(!seen.has(normalized),text);
    seen.add(normalized);
    const [previous,current]=[verifyRoles,verifyRelations].map(method=>run(text,method));
    const query=isolate(text).query;
    if(source){
        const [request,a,b]=text.split('\n');
        assert.deepEqual(run([request,b,a].join('\n'),verifyRelations),current);
        assert.deepEqual(run([request,'A'+b.slice(1),'B'+a.slice(1)].join('\n'),verifyRelations),
            {...current,id:source==='A'?'B':'A'});
        const other=source==='A'?b:a;
        assert.deepEqual(run(text.replace(other,other.split(':')[0]+': 9999 pieces'),verifyRelations),current);
    }
    const target=Object.values(choices(query)).find(v=>operation(v)===op);
    assert.equal(execute(target,query,integerArithmetic).answer,answer,text);
    const ok=r=>r.value===answer&&r.pick===op&&source===r.id;
    return {id:group+(index%20+1),group,question:text.replaceAll('\n',' | '),source,chosen:current.id,
        expected:answer??'UNKNOWN',op,previous:previous.pick,previousCorrect:ok(previous),
        pick:current.pick??'unresolved',value:current.pick?current.value===null?'UNKNOWN':current.value??'invalid expression':'unresolved',correct:ok(current)};
});
const badSources=rows.filter(x=>x.chosen!==x.source);
const solved=arr=>arr.filter(x=>x.correct).length;
if(process.argv.includes('--csv')){
    for(const row of [Object.keys(rows[0]),...rows.map(Object.values)])
        console.log(row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(','));
}else{
    console.log('Validation digest',createHash('sha256').update(JSON.stringify(validation)).digest('hex'));
    for(const group of 'ABCD'){
        const part=rows.filter(x=>x.group===group);
        assert.equal(part.length,20);
        console.log(group,part.filter(x=>x.previousCorrect).length,'=>',solved(part),'of',part.length);
    }
    console.log('Total',solved(rows),'of',rows.length,'wrong source',badSources.length);
    console.log('Misses',rows.filter(r=>!r.correct));
}
assert.equal(badSources.length,0);
for(const group of 'ABCD'){
    const part=rows.filter(x=>x.group===group);
    assert.equal(part.length,20);
    assert(solved(part)>=part.length*0.95,'Verifier regression in '+group);
}
