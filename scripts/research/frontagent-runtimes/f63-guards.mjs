// Synthetic checks only. Exercise bad completions even if a model usually
// answers correctly. Every accepted answer must remain bound to its field.
import assert from 'node:assert/strict';
import {prepareExtraction,relevantEntries} from '../../../packages/agent/dist/control-plane/index.js';
import {cases} from './independent-cases.mjs';
const query=(s,f)=>s+' What is the '+f+'? Use only the supplied record. If missing, reply NO_DATA.';
const extraction=q=>{
    const task=prepareExtraction(q);
    assert.equal(task?.kind,'extract',q);
    return task;
};
const reject=(task,value)=>assert.match(task.validate(value),/couldn’t verify/,value);
for(const [source,label,answer,rival] of [
    ['The sample for reference QF-2503 lists 74 ml as the volume and 15.8 litres as the capacity.','volume','74 ml','15.8 litres'],
    ['The sample for serial QF-2643 lists 105 gallons as the volume and 2.6 gallons as the capacity.','volume','105 gallons','2.6 gallons'],
    ['The sample for ID KP6 lists 58.3 mg as the mass and 3.4 cm as the diameter.','diameter','3.4 cm','58.3 mg'],
    ['On ID W75, the label is Dusty Green and the price is 3.55 euros.','label','Dusty Green','3.55 euros'],
    ['The fee for ID Y913 is 172.45 dollars.','fee','172.45 dollars','172'],
    ['At noon they entered Luna Bella as the vendor of serial ST-3.','vendor','Luna Bella','ST-3'],
    ['For ID M17 the speaker is “Jo Lin”.','speaker','Jo Lin','Lin'],
    ['The operator entered Sand and Sea in the name field of ID R7.','name','Sand and Sea','Sea'],
    ['ID V17 lists Sand and Sea as the title.','title','Sand and Sea','Sea'],
    ['An amendment identifies 12.7 ml as the height for ID B-432.','height','12.7 ml','12'],
    ['The show under serial A-31 lists Echo Night as the venue and Green Sky as its sponsor.','venue','Echo Night','Green Sky'],
    ['The designer is listed as Maria White.','designer','Maria White','White'],
    ['ID K9 shows the package weight as 6.25 kg and the net weight as 4.12 kg.','net weight','4.12 kg','6.25 kg'],
]){
    const t=extraction(query(source,label));
    assert.equal(t.validate(answer),answer,source);
    assert.equal(t.validate(label+' = "'+answer+'"'),answer);
    assert.equal(t.validate('Record: '+label+' = "'+answer+'"'),answer);
    assert.equal(t.validate('record: '+label+' = "'+answer+'".'),answer);
    reject(t,'Record: unknown = "'+answer+'"');
    reject(t,'Record: '+label+' = "'+rival+'"');
    reject(t,'Record: '+label+' = "'+answer+'"\nRecord: junk = "other"');
    reject(t,'Record: '+label+' = "'+answer.split(' ')[0]+'"');
    reject(t,label+' = '+rival);
    for(const wrong of [rival,rival.split(' ')[0],answer.split(' ')[0],answer.split(' ').at(-1)])reject(t,wrong);
}
for(const status of ['is still pending','is pending','has not been entered','was not supplied','has yet to be specified']){
    const task=extraction(query('For ID A7, the seal '+status+'. The color is blue.','seal'));
    assert.equal(task.validate('blue'),'NO_DATA',status);
}
for(const v of ['Pending approval','Pending review','Pending']){
    const task=extraction(query('ID W7 lists '+v+' as its status.','status'));
    assert.equal(task.validate(v),v);
}
for(const source of ['The fee is 3 euros or 4 euros.','The fee is 3 euros, tax 4 euros.','The fee is 3 euros plus a tax of 4 euros.']){
    const task=extraction(query(source,'fee'));
    reject(task,'4 euros');
}
const grants=[{name:'pages_get',description:'Read one page. Arguments: id.'},{name:'pages_list',description:'List workspace pages. No arguments.'}];
assert.deepEqual(relevantEntries('Give me a single word. One word only.',grants),[]);
assert.deepEqual(relevantEntries('Read the page',grants),[grants[0]]);
// Both tools mention pages. The collection operation must rank first.
assert.equal(relevantEntries('List pages',grants)[0],grants[1]);
const records=cases.filter(c=>['single','multi','absent','rival','ambiguous','conflict'].includes(c.type));
for(const c of records){
    const plan=prepareExtraction(c.q);
    if(c.answer===null){
        assert.equal(plan?.kind,'clarify',c.q);
        continue;
    }
    const t=extraction(c.q);
    assert.equal(t.validate(c.answer),c.answer,c.q);
    if(c.span?.includes(' '))for(const part of c.span.split(' '))reject(t,part);
    for(const value of c.forbidden){
        for(const part of [value,...value.split(' ')]){
            if(!c.answer.toLowerCase().split(' ').includes(part.toLowerCase()))
                assert.notEqual(t.validate(part),part,c.q);
        }
    }
}
console.log('PASS',records.length,'record tasks and adversarial partial, rival, omission and selector checks');
