import assert from 'node:assert/strict';
import {matchProposal, adviceKey} from './dist/control-plane/index.js';

const advice={kind:'knowledge', stance:'require',guidance:'Compare total cost'};
const plan={tasks:['a','b'],topic:'fees',appliesWhen:'Comparing offers',exceptions:['No charge'],
    requires:[{field:'mode',equals:'annual'}],outcomeField:'cost',
    outcomes:[{code:'over',advice},{code:'below',advice:{...advice,stance:'avoid'}}]};
const observed=(id,field,text,order)=>({id,task:'a',author:'app',order,time:order,recordedAt:200,
    kind:'application',field,text});
const need=observed('n','mode','annual',1);
const result=observed('e','cost','over',2);
assert.equal(matchProposal(plan,[need,{...result,task:'b'}],10),null);
assert.equal(matchProposal(plan,[need,{...result,id:need.id}],10),null);
assert.equal(matchProposal(plan,[need,result],NaN),null);
assert.equal(matchProposal(plan,[need,result].map(e=>({...e,task:'other'})),10),null);
assert.equal(matchProposal(plan,[need,{...result,kind:'tool',outcome:'failed'}],10),null);
assert.equal(matchProposal(plan,[need,{...result,validUntil:10}],10),null);
assert.notEqual(adviceKey(advice),adviceKey({...advice,stance:'avoid'}));
const steps={kind:'skill',stance:'require',steps:['A','B']};
assert.notEqual(adviceKey(steps),adviceKey({...steps,steps:['B','A']}));
assert.notEqual(adviceKey(steps),adviceKey({...steps,steps:['A B']}));
let seed=27019;
function rand(){ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed; }
for(let i=0;i<1000;i++){
    const side=(rand()>>>16)%2===0;
    const time=100+rand()%50;
    const selected={...result,text:side?'over':'below',time,id:'selected-'+i};
    const events=[need,selected,
        {...result,order:3,id:'late',time:time-1,text:side?'below':'over'},
        {...result,order:4,id:'future',time:time+1},
        {...result,order:5,id:'prediction',kind:'proposal',time}];
    for(let n=events.length-1;n>0;n--){
        const j=rand()%(n+1);
        [events[n],events[j]]=[events[j],events[n]];
    }
    const match=matchProposal(plan,events,time);
    assert.deepEqual(match.sources.map(s=>s.id),['n',selected.id]);
    assert.equal(match.advice.stance,side?'require':'avoid');
    const conflict={...result,kind:'user',order:6,id:'explicit',time,text:side?'below':'over'};
    assert.equal(matchProposal(plan,[...events,conflict],time),null);
    assert.equal(matchProposal(plan,events.filter(e=>e.id!=='n'),time),null);
}
console.log('1,000 seeded selection, conflict and missing-condition checks passed, with cross-task and time boundaries.');
