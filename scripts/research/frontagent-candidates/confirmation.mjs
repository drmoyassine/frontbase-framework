// Independent wording for the step-aware nomination check, ordered by category.
import { format } from './data.mjs';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const domains=[
 ['clinic','appointments','nurses','Reed','Reedham'],
 ['kennel','visits','trainers','Bay','Bayview'],
 ['theatre','performances','actors','Kent','Kenton'],
 ['library','events','librarians','Lake','Lakeside']
];
const patterns=[
 ['add','The {org} records {a} regular {u} and {b} special ones','What is the combined figure?','What was the total income from these?'],
 ['subtract','The {org} budget was {a} credits before a payment of {b} was made','What balance does that leave?','How much of the payment covered repairs?'],
 ['multiply','With {a} {p} each covering {b} distinct {u}, all work at the {org} is assigned','How many are covered altogether?','How long is a shift at the {org}?'],
 ['divide','There are {a} {u} at the {org} divided equally over {b} weeks','How many per week?','How many took place on a Friday?'],
 ['subtract','At the {org}, {a} {u} were scheduled and {b} of these were called off','How many are still scheduled?'],
 ['multiply','The {org} runs {a} {u} every month for {b} months','Count them for the whole period.'],
 ['divide','The {org} pays a total of {a} credits to {b} {p} at the same pay rate for identical shifts','What does one of them receive?'],
 ['add','Our {org} added {a} {u} to the {b} already announced','What is the revised count?'],
 ['subtract','The {org} has a limit of {a} {u}, and {b} have been arranged','How many more will fit?'],
 ['multiply','Each of the {a} {u} entails {b} minutes of paperwork for the {org}','Find the overall paperwork time in minutes.'],
 ['multiply then subtract','At the {org}, {a} days were booked with {b} {u} a day, then {c} individual bookings were cancelled overall','What remains of these bookings?','How many of these were requested online?'],
 ['add then multiply','In each week the {org} holds {a} morning {u} and {b} afternoon ones over {c} weeks','Find the total number over this period.','What is the total staffing cost?'],
 ['subtract then divide','Of {a} {u} at the {org}, {b} were postponed and the rest were assigned evenly among {c} {p}','How many were assigned to each person?','How long was each person busy?'],
 ['multiply then add','The {org} received {a} gifts of {b} credits each plus an extra {c} credits','Give the amount received.'],
 ['add twice','The {org} counted {a} {u} in May, {b} in June and {c} in July','What is the total across the three months?'],
 ['subtract twice','The {org} set aside {a} credits, spent {b} on rent and another {c} on heating','What is the unspent balance?'],
 ['multiply twice','At the {org} there are {a} departments each employing {b} {p} who work {c} hours apiece','What is the number of staff hours worked?'],
 ['add then divide','The {org} divides {a} existing {u} and {b} added ones evenly among {c} teams','How many are allocated per team?'],
 ['multiply then add','The {org} sold {a} passes at {b} credits a pass and accepted a further {c} credits in donations','How much did it collect?'],
 ['multiply then subtract','The {org} orders {a} crates of {b} folders apiece, with {c} individual folders damaged in transit','How many undamaged folders arrived?'],
 ['divide','{a} {u} across {b} equally busy shifts','How many in a shift at {id}?','How many people worked a shift at {id}?'],
 ['multiply','{a} {p} with a monthly allowance of {b} credits apiece','How large is the monthly allowance budget for {id}?','How much did the staff spend on travel at {id}?'],
 ['subtract','{a} {u} with {b} awaiting confirmation and the rest confirmed','How many are confirmed for {id}?','How many first-time customers did {id} serve?'],
 ['add','{a} day {u} and {b} night {u}','For {id}, find the count for day and night together.'],
 ['subtract','{a} day {u} and {b} night {u}','For {id}, how many fewer are there at night than by day?'],
 ['add','{a} credits of fixed costs and {b} credits of variable costs','What is the overall cost at {id}?'],
 ['subtract','{a} credits of fixed costs and {b} credits of variable costs','What is the gap between the two costs at {id}?'],
 ['divide','{a} credits collected from {b} equal donations','How much was one donation to {id}?'],
 ['multiply','{a} {u} a week for {b} weeks','Find the total for {id} over the interval.'],
 ['add','{a} new {p} joining a group of {b} current ones','How many are in the expanded group at {id}?']
];
const indices=patterns.flatMap((r,i)=>r.length===4?[i]:[]);
assert.equal(indices.length,10);
const calc={add:(a,b)=>a+b,subtract:(a,b)=>a-b,multiply:(a,b)=>a*b,divide:(a,b)=>a/b,
 'multiply then add':(a,b,c)=>a*b+c,'multiply then subtract':(a,b,c)=>a*b-c,
 'add then multiply':(a,b,c)=>(a+b)*c,'subtract then divide':(a,b,c)=>(a-b)/c,
 'add twice':(a,b,c)=>a+b+c,'multiply twice':(a,b,c)=>a*b*c,'subtract twice':(a,b,c)=>a-b-c,
 'add then divide':(a,b,c)=>(a+b)/c};
const data=[];
for(let j=0;j<40;j++)for(const [d,[org,u,p,id,other]] of domains.entries()){
    const parent=j<30?j:indices[j-30];
    const [op,facts,request,missing]=patterns[parent];
    const i=[24,26].includes(parent)?parent-1:parent;
    const c=3+(d+i)%4,b=c*(2+(d+3*i)%3),a=b*(5+(i+d)%6);
    const fill=(s,x=a)=>s.replace(/\{(\w+)\}/g,(_,k)=>({org,u,p,id,a:x,b,c})[k]??assert.fail(k));
    const ask=fill(j<30?request:missing);
    let text=fill(facts)+'. '+ask,source='';
    if(parent>=20){
        source=(i+d)%2?'B':'A';
        const rows=[id+': '+fill(facts),other+': '+fill(facts,a+b)];
        if(source==='B')rows.reverse();
        text=[ask,'A '+rows[0],'B '+rows[1]].join('\n');
    }
    data.push(['confirm-'+Math.floor(j/10)+'-'+(j%10)+'-'+d,text,j>=30?null:calc[op](a,b,c),j>=30?'unknown':op,source]);
}
const keys=format(data);
writeFileSync(new URL('confirm-keys.json',import.meta.url),JSON.stringify(keys));
writeFileSync(new URL('confirm.json',import.meta.url),JSON.stringify(keys.map(({q,source,labels})=>({q,source,labels}))));
