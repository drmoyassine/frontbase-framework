// These are guard and transport assertions. Deliberately injected bad
// candidates must never count as measured model refusals or accuracy.
import assert from 'node:assert/strict';
import {prepareExtraction,resolveWorkspaceInstructions,WORKSPACE_DEFAULT_PROMPT} from '../../../packages/agent/dist/control-plane/index.js';
const closed=(data,ask='What is the owner',fallback='EMPTY')=>
    data+' '+ask+'? Use only the supplied record. When absent, return '+fallback+'.';
for(let i=0;i<100;i++){
    const x='B-'+(51+i),y=x+'0',good='Name '+(2000+i),bad='Name '+(3000+i);
    const facts=['Entry ID '+x+' details. Its owner is '+good+'.','Entry ID '+y+' details. Its owner is '+bad+'.'];
    const query=closed((i%2?facts.reverse():facts).join(' '),'Who is the owner for ID '+x);
    const p=prepareExtraction(query);
    assert.equal(p?.kind,'extract');
    assert(!p.content.includes(bad));
    assert(!p.content.includes('ID '+y));
    assert.equal(p.validate(good.toUpperCase()),good);
    assert.equal(p.validate('Owner: '+good),good);
    assert.equal(p.validate('EMPTY'),'EMPTY');
    for(const other of [bad,x,y,'owner','invented','Name','ID '+x]){
        assert.match(p.validate(other),/couldn’t verify/,other);
    }
    for(const q of [closed(facts.join(' ')),query.replace('for ID '+x,'for ID '+x+'1'),
        query.replace('Entry ID '+y,'Entry ID '+x),closed(facts[0]+' The owner is '+bad+'.'),
        closed('Both ID '+x+' and ID '+y+' have owner '+good+'.')]){
        assert.equal(prepareExtraction(q)?.kind,'clarify',q);
    }
}
for(const [data,ask,good,bad] of [
    ['Note for ID P7 says “The agent is Paz.”','Who is the agent','Paz','P7'],
    ['On ID H3 the length is 19.5 and the width is 28.','What is the length','19.5','28'],
    ['ID J8 lists 38 as its width and 57 as its height.','What is the height','57','38'],
    ['Entry ID M8 records Lucy as its writer. Its editor is Mona.','Who is its editor','Mona','Lucy'],
    ['Under ID T5, the finish is green; its price is 11.','Give the finish','green','11'],
    ['ID R5 has a seller named Enzo and a buyer named Sara.','Who is the seller','Enzo','Sara'],
    ['For ID H6 the unit is missing. The name is North.','What is the unit','EMPTY','North'],
    ['On ID D9 the status is not listed.','What is the status','EMPTY','listed'],
]){
    const p=prepareExtraction(closed(data,ask));
    assert.equal(p?.kind,'extract',data);
    assert.equal(p.validate(good),good);
    assert(!p.validate(bad).includes(bad),data);
}
// Reverse declarations must not accept just the first or last part.
for(const [record,field,value] of [
    ['ID RL18 specifies copper wire as the material.', 'material', 'copper wire'],
    ['ID XE82 names Robin Patel as its author.', 'author', 'Robin Patel'],
    ['The clerk for reference JO42 recorded 250 millilitres as the volume.', 'volume', '250 millilitres'],
    ['Reference P98 identifies Red Ridge as its workshop.', 'workshop', 'Red Ridge'],
]){
    const p=prepareExtraction(closed(record,'What is the '+field));
    assert.equal(p?.kind,'extract');
    assert.equal(p.validate(value),value);
    for(const part of value.split(' '))assert.match(p.validate(part),/couldn’t verify/);
}
assert.equal(prepareExtraction(closed('ID COBRA has owner Jay.','Who is the owner for ID CORAL'))?.kind,'clarify');
assert.equal(prepareExtraction(closed('ID CAT has owner Jay. ID cat has owner Zena.','Who is the owner for ID CAT'))?.kind,'clarify');
const q=closed('Note under ID C32 lists Carl as its owner.');
const opt={standalone:true,hasTools:false};
const resolve=(p=WORKSPACE_DEFAULT_PROMPT,loop={},options=opt,skills=[])=>resolveWorkspaceInstructions(p,loop,q,skills,options);
assert.equal(resolve().source,'field-v2');
assert(!resolve().system.includes('Carl'));
for(const x of [resolve('Custom'),resolve(undefined,{mode:'direct'}),resolve(undefined,{}, {...opt,standalone:false}),
    resolve(undefined,{},{...opt,hasTools:true}),resolve(undefined,{},opt,[{id:'x',name:'reading',description:'notes'}])]){
    assert.equal(x.extraction,undefined);
}
assert.equal(prepareExtraction('What is its status? If missing, reply ABSENT.'),undefined);
assert.equal(prepareExtraction(q.replace('When absent, return EMPTY.','Explain it.')),undefined);
assert.equal(prepareExtraction(closed('A sign for ID B9 says Open.','What is its ID')),undefined);
console.log('PASS extraction source, abstention and prompt boundaries on synthetic candidates');
