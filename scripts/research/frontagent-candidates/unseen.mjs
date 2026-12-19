// Independent tasks. Only the first four domains will be used for qualification.
import { format } from './data.mjs';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const domains = [
  ['paddles','helmets','boats','paddlers','club','Pine','Pinewood'],
  ['flutes','drums','trucks','musicians','orchestra','Bell','Bellview'],
  ['seedlings','pots','carts','gardeners','nursery','Hill','Hillside'],
  ['tents','lanterns','vans','campers','campsite','Glen','Glenmore'],
  ['cameras','lenses','trailers','photographers','agency','Ash','Ashford'],
];
// Each item contains a calculator code, evidence, question and optional missing-evidence question.
const one = [
 ['-','At the {org}, {a} {u} were on loan until {b} came back','How many loans for these items are still outstanding?','How many borrowers were late?'],
 ['*','The delivery log shows {a} stops with {b} {u} unloaded at every stop','How many did the driver unload on this run?','How heavy was the delivery in kilograms?'],
 ['/','Running the {org} for {a} hours consumed {b} identical tanks of fuel at a constant rate','How long did a tank last?','How many litres did a tank hold?'],
 ['+','We need to replace {a} lost {u} and {b} other {u} worn out from use','How many replacements should we order?','How much should we budget for the replacements?'],
 ['-','The log starts with {a} bookings and shows {b} cancellations, with no other changes','What is the final booking count?','How many bookings had deposits?'],
 ['*','It takes {a} minutes to inspect a unit and the team inspects {b} units in succession','How many minutes of inspection is that?','How many people performed the inspection?'],
 ['/','A bill of {a} credits is shared in equal portions by {b} {people}','How much does a participant owe?','How much of the bill covered materials?'],
 ['+','We found {a} {u} in the main building and a further {b} in the annexe','How many did the search turn up?','How many of the recovered items are undamaged?'],
 ['-','As of Monday the {org} needed {a} volunteers, and {b} have since signed up','How many spots have yet to be filled?','How many of those volunteers have signed up before?'],
 ['*','The {org} hires {a} {people} at a flat fee of {b} credits apiece','What is the combined bill for hiring them?'],
 ['/','The {org} processes {a} requests at a steady pace of {b} requests an hour','How many hours until the queue clears?'],
 ['+','My initial supply has been divided into {a} {u} for training and {b} for the exhibition','How large was my initial supply?'],
 ['-','We planned for {a} participants but turnout was {b} below our forecast','What was the actual turnout?'],
 ['*','We run a service for {a} weeks at a weekly charge of {b} credits','What charge accrues over the contract?'],
 ['/','A budget of {a} credits covers exactly {b} visits at an identical price','What is the price of a visit?'],
 ['+','Of our {u} we gave away {a} and kept the other {b}','How many did we have beforehand?'],
 ['-','The {org} lists {a} {u}, of which {b} belong to private owners','How many have no private owner?'],
 ['*','Every hour we process {a} requests and we keep going for {b} hours','What is the volume processed?'],
 ['/','The odometer shows {a} kilometres over {b} trips of the same length','How far was a trip?'],
 ['+','The {org} logged {a} incoming emails and {b} incoming phone calls','Count both kinds of contact together.'],
 ['-','There are {a} places in the course and {b} have been allocated','What is the vacancy count?'],
 ['*','During a campaign lasting {a} days the {org} gives out {b} {u} daily','How many are given away over the campaign?'],
 ['/','Our {a} {u} are packed in bundles containing {b} apiece','How many bundles are ready?'],
 ['+','A donation of {a} {u} joined an existing inventory of {b}','What does the inventory stand at?'],
 ['-','The register shows {a} names with {b} marked absent and everyone else present','How many were in attendance?']
];
const two = [
 ['*-','Each of {a} {vehicles} carries {b} {u}, and we offload {c} individual pieces from the convoy','How many pieces stay on board?','How many kilometres has the convoy travelled?'],
 ['+/','We divide a budget of {a} credits plus a grant of {b} credits equally among {c} teams','What is the allocation per team?','How many credits will each team use on rent?'],
 ['**','For {a} days we send out {b} {vehicles} per day with {c} {u} on each trip, one trip per vehicle daily','How many pieces are sent out?','How many hours of driving were required?'],
 ['--','Of {a} applications we withdraw {b} and then reject {c} of the rest','How many are still in consideration?','How many applicants are new to the program?'],
 ['*+','We order {a} {u} at {b} credits a piece with a single packing charge of {c} credits','What is the amount of this order including packing?','What is the amount after applying a membership discount?'],
 ['-/','From an inventory of {a} {u} we take out {b} and divide the rest equally among {c} branches','How many does a branch get?','How many will be sold by each branch?'],
 ['++','Three deliveries in succession bring {a} {u}, then {b}, then {c} more','How many came in across the deliveries?','How many had shipping damage?'],
 ['+*','A team needs {a} {u} and {b} {v}, and we equip {c} such teams','How many pieces of equipment do we supply?','How many spares will the teams need?'],
 ['*-','A campaign collects {a} payments of {b} credits and issues a single refund of {c} credits','How much does the campaign retain?'],
 ['+/','There are {a} registrations on paper and {b} online to be split evenly across {c} sessions','Find the session size.'],
 ['**','We rent {a} {vehicles} for {b} days at {c} credits for each vehicle per day','What is the rental bill?'],
 ['--','A tank held {a} litres before the {org} used {b} litres in winter and {c} in spring','How many litres survived both seasons?'],
 ['*+','The {org} has {a} full groups of {b} members and a final group of {c} additional members','How many have joined?'],
 ['-/','Our pool of {a} credits has a fixed deduction of {b} before paying {c} {people} equally','What is an individual payment?'],
 ['++','At the {org} we count {a} {u} outside, {b} in the workshop and {c} in the office','How many across these locations?'],
 ['+*','The flat monthly fees for storage and cleaning are {a} and {b} credits respectively over {c} months','What will we pay across the term?'],
 ['*-','A hall contains {a} aisles with {b} seats in each, including {c} inaccessible seats overall','How many seats can be used?'],
 ['+/','We combine {a} {u} in the depot with {b} awaiting pickup for equal distribution to {c} locations','Find the size of a location allocation.'],
 ['**','We train {a} groups, each comprising {b} {people} who each use {c} {u}','Count all the equipment used.'],
 ['--','The {org} started with {a} {u} and retired {b} in May followed by {c} in June','How many are still in service?'],
 ['*+','We operate for {a} hours with {b} signups per hour and log {c} more afterward','What is the signup tally?'],
 ['-/','A batch contains {a} {u} of which {b} fail quality control and all others go equally into {c} {vehicles}','How many are loaded per vehicle?'],
 ['++','Our accounts record expenses of {a} credits for transport, {b} for food and {c} for insurance','Find the expenditure for these categories.'],
 ['+*','We use {a} {u} for setup and {b} more for testing on every one of {c} days','What is the cumulative use?'],
 ['*-','We issue {a} passes a day for {b} days and void a total of {c} of these passes','How many issued passes are valid?']
];

const named = [
 ['/','{a} {u} for {b} identical sets with equal contents','What is the number in a set at {id}?','How much will a set cost at {id}?'],
 ['*','{a} {people} signed up at {b} credits per person','How much signup revenue does {id} have?','How many hours did signup take at {id}?'],
 ['-','{a} original members with {b} departures and no newcomers','How many members remain at {id}?','How many members of {id} are minors?'],
 ['+','{a} {u} in circulation in addition to {b} in storage','How many are accounted for by {id}?','What is the replacement cost for {id}?'],
 ['/','{a} kilometres covered in {b} hours','What is the average speed in kilometres per hour for {id}?','How many rest breaks were taken by {id}?'],
 ['*','{a} {vehicles} each allotted {b} {u}','What is the entire allocation for {id}?','How many of these items were purchased this month at {id}?'],
 ['-','{a} places offered, of which {b} have been accepted','Find how many are still open at {id}.','How many places at {id} were taken by returning visitors?'],
 ['+','{a} credits from subscriptions and {b} credits from sales','What did {id} bring in across those sources?','After operating expenses how much profit did {id} make?'],
 ['+','{a} visits in winter and {b} in summer','Give the attendance for both seasons together for {id}.'],
 ['-','{a} visits in winter and {b} in summer','How large was the drop between the seasons for {id}?'],
 ['+','{a} adult members and {b} youth members','How many members are in these groups at {id}?'],
 ['-','{a} adult members and {b} youth members','By how many do the adults outnumber the youth at {id}?'],
 ['+','{a} {u} set aside for schools and {b} for clubs','Count both allocations for {id}.'],
 ['-','{a} {u} set aside for schools and {b} for clubs','What is the difference in size of the allocations for {id}?'],
 ['+','{a} credits allocated to equipment and {b} credits to travel','Give the joint budget for these expenses at {id}.'],
 ['-','{a} credits allocated to equipment and {b} credits to travel','How much higher is the equipment allocation at {id}?'],
 ['*','{a} trips, with {b} {people} on every trip','Count passenger journeys for {id}.'],
 ['/','{a} requests served over {b} working days','How many did {id} handle on an average day?'],
 ['*','{a} {u} each requiring {b} minutes of repair time','How many minutes of repairs does {id} need?'],
 ['/','{a} {u} released at a rate of {b} a week','How many weeks until the supply of {id} runs out?'],
 ['*','{a} cases of {b} {u} in each','Give the number of individual items for {id}.'],
 ['/','{a} credits spent on {b} {u} at a uniform price','Find the unit price paid by {id}.'],
 ['*','{a} crews with a crew size of {b} {people}','How many people make up the crews at {id}?'],
 ['/','{a} {u} loaded in batches of {b}','How many batches did {id} load?'],
 ['+','{a} deliveries completed and {b} others scheduled','Find the delivery total for {id} including scheduled deliveries.']
];

const operations={
 '+':['add',(a,b)=>a+b],'-':['subtract',(a,b)=>a-b],'*':['multiply',(a,b)=>a*b],'/':['divide',(a,b)=>a/b],
 '*+':['multiply then add',(a,b,c)=>a*b+c],'*-':['multiply then subtract',(a,b,c)=>a*b-c],
 '+*':['add then multiply',(a,b,c)=>(a+b)*c],'-/':['subtract then divide',(a,b,c)=>(a-b)/c],
 '++':['add twice',(a,b,c)=>a+b+c],'**':['multiply twice',(a,b,c)=>a*b*c],
 '--':['subtract twice',(a,b,c)=>a-b-c],'+/':['add then divide',(a,b,c)=>(a+b)/c],'?':['unknown',()=>null]
};
assert([one,two,named].every(x=>x.length===25));
const rows=[...one,...two,...named];
const pairs=rows.flatMap((r,i)=>r[3]?[i]:[]);
assert.equal(pairs.length,25);
function make(name,indices) {
  const entries=[];
  for(let j=0;j<100;j++) for(const d of indices) {
    const parent=j>=75?pairs[j-75]:j;
    const origin=[59,61,63,65].includes(parent)?parent-1:parent;
    const [sign,facts,request,missing]=rows[parent];
    const [u,v,vehicles,people,org,id,other]=domains[d];
    const h=createHash('sha256').update('B5-'+origin+'-'+d).digest();
    const c=3+h[0]%5,b=facts.includes('{c}')?c*(2+h[1]%3):4+h[1]%15,a=b*(4+h[2]%7);
    assert.deepEqual(facts.match(/{[abc]}/g),sign.length===1?['{a}','{b}']:['{a}','{b}','{c}']);
    const fill=(s,x=a)=>s.replace(/\{(\w+)\}/g,(_,k)=>({u,v,vehicles,people,org,id,a:x,b,c})[k]??assert.fail(k));
    const ask=fill(j>=75?missing:request);
    const item=fill(facts);
    const shared=!/\{(?:org|people|vehicles|u|v)\}/.test(facts);
    const sentence=shared ? 'At the '+org+', '+item[0].toLowerCase()+item.slice(1) : item;
    let source='',text=sentence+'. '+ask;
    if(parent>=50){
      source=h[3]%2?'B':'A';
      const r=[id+': '+fill(facts),other+': '+fill(facts,h[4]%4?a+b:a)];
      if(source==='B')r.reverse();
      text=[ask,'A '+r[0],'B '+r[1]].join('\n');
    }
    const [op,calc]=operations[j>=75?'?':sign];
    entries.push([name+'-'+Math.floor(j/25)+'-'+(j%25)+'-'+d,text,calc(a,b,c),op,source]);
  }
  const keys=format(entries);
  for(const r of keys)assert.equal(Object.keys(r.labels).length,r.q.match(/\d+/g).length===3?9:5);
  for (const [ext,value] of [['',keys.map(({q,source,labels})=>({q,source,labels}))],['-keys',keys]]) {
    const bytes=JSON.stringify(value);
    writeFileSync(new URL(name+ext+'.json',import.meta.url),bytes);
    console.log(name+ext,value.length,createHash('sha256').update(bytes).digest('hex'));
  }
}
make('test',[0,1,2,3]);
make('examples',[4]);
