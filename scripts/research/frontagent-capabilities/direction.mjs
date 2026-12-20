// Sprint 3C. Test decision quality separately from source lookup and arithmetic.
// Inputs are generated with adjust.mjs. Exclude prices and old sources entirely.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const file=name=>join(process.env.Q_LAB,name+'.json');
const demo=[
    'Classify the effect of this item on the bill. Answer with one word.',
    'A rush order fee makes the bill higher.',
    'Money taken off the price makes the bill lower.',
    'An undetermined adjustment makes the effect unclear.'
].join('\n');
const task=(id,term,expected)=>({id,kind:'direction',expected,
    question:demo+'\nItem: '+term+'. Effect on the bill (higher, lower, unclear)?'});
const train=JSON.parse(readFileSync(file('adjust'))).filter(x=>x.id.endsWith('-bound')).map(item=>{
    const [,base,term,amt]=/^Approved subtotal: (\d+)\. One (.+) of (\d+) applies\./.exec(item.question);
    const answer=item.expected==='ASK'?'unclear':Number(item.expected)>Number(base)?'higher':'lower';
    if(answer!=='unclear')assert.equal(Math.abs(Number(item.expected)-Number(base)),Number(amt));
    return task(item.id.split('-')[0],term,answer);
});
const unseen=[
    ['higher','extra cost for overnight shipping'],['lower','early payment price cut'],['unclear','a possible adjustment up or down'],
    ['unclear','a revision with no details'],['higher','tax added at the register'],['lower','promotional savings'],
    ['lower','amount already settled by gift card'],['higher','surcharge for oversized luggage'],['unclear','price change with direction to be determined'],
    ['higher','new charge for renting a helmet'],['unclear','an increase or decrease depending on the inspection'],['lower','refund deducted from this bill'],
    ['lower','partial waiver of an existing fee'],['unclear','an adjustment that may be positive or negative'],['higher','extra expense for express processing'],
    ['unclear','an unspecified difference after the review'],['lower','credit reducing the amount owed'],['higher','a tip added to the total'],
    ['higher','insurance premium billed on top'],['lower','a voucher reducing the price'],['unclear','a correction of unknown sign'],
    ['lower','markdown for damaged goods'],['unclear','the net effect of fees and rebates with no amounts given'],['higher','mandatory charge for additional equipment']
].map(([expected,term],i)=>task('new'+i,term,expected));
for(const [name,list] of [['direction',train],['transfer',unseen]]){
    assert.equal(list.length,24);
    writeFileSync(file(name),JSON.stringify(list));
}
