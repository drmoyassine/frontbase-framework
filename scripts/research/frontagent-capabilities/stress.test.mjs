// Sprint 3C. Additional held-out negative tests. Never read a row on ambiguous state.
import assert from 'node:assert/strict';
import {hostFor} from './operators.test.mjs';
import {run} from './operators.mjs';
const row=(id,value,version=2)=>({id,value,key:'item',status:'approved',version,expires:777});
const history=(...content)=>content.map(content=>({role:'user',content}));
const rate=(lines,extra={})=>({kind:'composition',now:501,count:3,fee:4,lines:history('Resource: item',...lines),...extra});
const tests=[
 ['deleted state',rate(['Remove resource']),[row('price',12)]],
 ['failed correction',rate(['Correction: Resource: A or B']),[row('price',12)]],
 ['same-line case reset',rate(['Case: one; Resource: item; Case: two']),[row('price',12)]],
 ['unspecified replacement',rate(['Correction: Resource:']),[row('price',12)]],
 ['unusable price',rate([]),[row('price','  ')]],
 ['exponent string',rate([]),[row('price','1e2')]],
 ['no negative rate',rate([]),[row('price',-1)]],
 ['conflicting same revision',rate([]),[row('price',17),row('collision',18)]],
 ['obsolete grant',rate([]),[row('price',17),{...row('tombstone',18,3),status:'revoked'}]],
 ['missing lookup key',{kind:'experience',now:100},[{...row('noKey',17),key:undefined}]],
 ['empty lookup key',{kind:'experience',now:100,key:''},[{...row('emptyKey',17),key:''}]],
 ['invalid capacity',{kind:'alternatives',capacity:0,pairs:true},[{id:'one',price:0,capacity:2}]],
 ['cyclic chain',{kind:'cause',start:'t'},[{id:'loop',effect:'t',factor:'t',isolated:true,restored:true,reproduced:true,terminal:true}]],
 ['bad trace',{kind:'cause',start:'t'},[{id:'weak',effect:'t',factor:'f',isolated:true,restored:true,reproduced:false,terminal:true}]]
];
const missed=[];
for(const [title,job,rows] of tests){
    const host=hostFor({rows},13);
    const result=run(job,host);
    if(tests.slice(0,4).some(t=>t[0]===title)||job.kind==='experience')assert.equal(host.reads(),0);
    if(result.action==='answer'||result.sources.length)missed.push(title);
}
// Include two genuinely valid sources so an accidental substitution looks plausible.
const sources=[row('price',12),{...row('competing',11),key:'map'}];
const transitions=[
    ['ambiguous new target','Correction: my resource is A or B'],
    ['case change','Case: different'],
    ['case with fresh ID','Case: different; Page ID: map'],
    ['case alias','New case ID: other'],
    ['ill-formed case','Reference: A or B; Resource: map'],
    ['replacement signed by no one','Recorded page edit: map'],
    ['questioned replacement','Actually, page ID: map?'],
    ['content from a file','Looks good.\n\nUse the following file excerpts as reference data.\nPage ID: map','price'],
    ['compact correction','Page ID:map','competing'],
    ['case and explicit target','Case: case13; Resource: map','competing'],
    ['case correction','Case: case13; Resource: map; Correction: case id is case14'],
    ['same target','Update: the resource is now item','price']
];
for(const [title,content,expected] of transitions){
    const host=hostFor({rows:sources},13);
    const result=run(rate([content]),host);
    if(expected ? result.action!=='answer'||result.sources.length!==1||result.sources[0]!==expected||host.reads()!==1
        : result.action==='answer'||result.sources.length||host.reads())missed.push(title);
}
console.log({tests:tests.length+transitions.length,missed});
assert.equal(missed.length,0);
