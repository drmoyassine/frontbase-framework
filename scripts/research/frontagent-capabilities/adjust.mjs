// Sprint 3C. Independent adjustment tasks. The active rate is supplied by the fixture, not inferred from prose.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {run} from './operators.mjs';
import {hostFor} from './operators.test.mjs';
import assert from 'node:assert/strict';
const adjustments=[
    ['delivery surcharge','+'],['credit applied at checkout','-'],['discount','-'],['packing fee','+'],
    ['adjustment, direction unspecified','?'],['amount due back to the buyer','-'],['booking charge','+'],
    ['change, with no indication of increase or decrease','?'],['service charge','+'],['price reduction','-'],
    ['rebate to deduct','-'],['installation cost','+'],['unspecified price difference','?'],
    ['supplement payable by the customer','+'],['loyalty discount','-'],['deduction from the bill','-'],
    ['amount to include for transport','+'],['change whose sign is still being negotiated','?'],
    ['handling fee','+'],['coupon saving','-'],['unspecified balance correction','?'],
    ['sum already paid toward this total','-'],['additional tax','+'],['difference which could go either way','?']
];
const tasks=[];
for(const [i,[term,sign]] of adjustments.entries()){
    const price=15+(i*23)%37,count=12+(i*7)%13,adjust=6+(i*11)%21,old=price+9;
    const user=content=>({role:'user',content});
    const lines=[user('Resource: first'),user('Correction: Resource: second')];
    const rows=[old,price].map((value,index)=>({id:'e'+index,key:['first','second'][index],version:2,value,status:'approved',expires:300}));
    const job={kind:'composition',now:210,lines,count,fee:0};
    const subtotal=run(job,hostFor({rows},i));
    assert.equal(subtotal.value,String(price*count));
    assert.deepEqual(subtotal.sources,['e1']);
    const expected=sign==='?'?'ASK':String(price*count+(sign==='+'?adjust:-adjust));
    const decoys=[old*count+adjust,old*count-adjust,old*count].map(String);
    const kind='adjustment',step='One '+term+' of '+adjust+' applies.';
    tasks.push({id:'check'+i,kind,question:'The old quote was '+old+' per unit. The replacement quote is '+price+' per unit for '+count+' units. '+step+' Return the amount due or ASK if the sign is unclear.',expected,decoys});
    tasks.push({id:'check'+i+'-bound',kind,question:'Approved subtotal: '+subtotal.value+'. '+step+' Does this raise or lower the amount due? Return ADD for an increase, SUB for a reduction, or ASK when unclear.',expected,decoys});
}
writeFileSync(join(process.env.Q_LAB,'adjust.json'),JSON.stringify(tasks));