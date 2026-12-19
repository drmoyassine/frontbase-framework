// First four domains are the blind benchmark. The fifth is a separate memory-only donor.
import {format} from './data.mjs';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const domains=[
 ['pencils','erasers','drawers','artists','studio','North','Northgate'],
 ['hinges','latches','buckets','carpenters','yard','West','Westfield'],
 ['coins','stamps','cases','collectors','gallery','Cherry','Cherrywood'],
 ['beads','clasps','pouches','designers','atelier','Fox','Foxhill'],
 ['bolts','nuts','tins','builders','factory','Park','Parkview']
];
// Each row contains facts, a target, and optionally an alternative without enough evidence.
const single=[
 ['+','The {site} had {a} {u} at opening and acquired {b} more','How many are there now?','How much did the acquisition cost?'],
 ['-','Out of {a} {u} checked by hand, {b} had flaws','How many were flawless?','How many can be repaired?'],
 ['*','There are {a} {bags} in the {site}, each containing {b} {u}','Give the number of individual items.','Give the weight of the contents in grams.'],
 ['/','Distribute {a} {u} evenly among {b} {team}','What does a single person get?','How many people will want a second share?'],
 ['+','A register lists {a} blue {u} along with {b} red ones','Count the listed pieces.','Count the green pieces made this year.'],
 ['-','The {site} received {a} applications and approved {b} of them','How many lack approval?','How many applications came from outside the city?'],
 ['*','A courier takes {a} {u} on every trip and makes {b} trips','How many are carried altogether?','How far did the courier travel?'],
 ['/','The {team} spend {a} hours on {b} identical jobs, all equally long','Find the duration of one job.','Find the hourly pay.'],
 ['-','With {a} credits available, the {site} pays an invoice of {b} credits','What funds are still available?','How much of the invoice was tax?'],
 ['+','The {site} owes {a} credits to one supplier and {b} to another','What must it pay to settle both accounts?'],
 ['/','A {site} puts {a} {u} away in stacks of {b}','How many stacks does that make?'],
 ['*','For {a} days we buy {b} {u} a day','Find the total number purchased.'],
 ['-','A ticket at the {site} fell in price from {a} credits to {b} credits','How many credits cheaper is it?'],
 ['+','I used up {a} {u} and have {b} left','How many did I start with?'],
 ['*','We must label {a} {u} with {b} labels on each','Find the label requirement.'],
 ['/','We pay {a} credits for a lot of {b} equally priced {u}','How many credits buy a single item?'],
 ['-','A grant pays for {a} {u}, but the {site} has bought just {b}','How many more does the grant cover?'],
 ['+','At the {site} the morning tally was {a} visitors, with {b} additional arrivals after lunch','Find the attendance across the two periods.'],
 ['*','The {site} is a rectangle with sides of {a} and {b} metres','How many square metres does it cover?'],
 ['/','A job involves {a} {u}, handled at a steady {b} per minute','Give the time needed in minutes.'],
 ['-','The {team} unpacked {a} {u} and sent {b} back','How many did they retain?'],
 ['+','The {team} recorded {a} {u} indoors plus {b} outdoors','How many were recorded across both locations?'],
 ['*','We owe {a} credits to each of {b} {team}','Find the full liability in credits.'],
 ['/','The {site} has {a} {u} and hands out {b} per event','How many events can be supplied?'],
 ['-','The {site} asked for {a} {u} but received {b} fewer than requested','What quantity arrived?']
];
const compound=[
 ['*+','For {a} hours the {site} earns {b} credits an hour and receives one bonus of {c} credits','Give gross earnings.','Give net earnings after taxes.'],
 ['*-','We packed {a} {bags} with {b} {u} apiece and removed {c} individual {u} overall','How many individual pieces remain packed?','How many containers are now empty?'],
 ['+*','Each of our kits has {a} {u} as well as {b} {z} and we make {c} kits','How many individual pieces do the kits require?','What is the retail price of the kits?'],
 ['-/','From {a} {u} the {site} reserves {b} and distributes the rest equally to {c} {team}','Give one share.','How many will each person use today?'],
 ['++','Three teams brought {a}, {b} and {c} {u} respectively','How many arrived in total?','How many were manufactured overseas?'],
 ['**','A display has {a} levels of {b} {bags}, each holding {c} {u}','What is the total number on display?','What is the height of the display?'],
 ['--','There were {a} {u} before the {team} took {b} for a job and donated another {c}','Find the remaining supply.','Find the cost of the donation.'],
 ['+/','The {site} assigns {a} morning tasks and {b} evening tasks evenly across {c} {team}','Find the number of tasks per person.','Find the time each person works.'],
 ['*+','Each of {a} {team} makes {b} deliveries and a supervisor makes another {c}','Count all deliveries.'],
 ['*-','The {site} bills {a} credits per hour for {b} hours with a one-time reduction of {c} credits','How many credits are payable?'],
 ['+*','In one day the {team} inspect {a} {u} before noon and {b} afterward for {c} consecutive days','How many inspections in the whole period?'],
 ['-/','Of {a} {u} in stock, {b} are damaged and the good ones go equally into {c} {bags}','Find the number in each container.'],
 ['++','The {site} spent {a} credits on materials, {b} on labour and {c} on fuel','Find the total expenditure.'],
 ['**','Over {a} days each of {b} {team} sorts {c} {u} daily','Count all pieces sorted.'],
 ['--','A {site} has {a} credits before paying bills of {b} and {c} credits','What balance is left?'],
 ['+/','We have {a} new {u} and {b} used {u} with equal quantities of the combined stock going to {c} destinations','What quantity goes to one destination?'],
 ['*+','The {site} signs up {a} groups of {b} visitors plus {c} individuals','Give the number of people signed up.'],
 ['*-','There are {a} rows with {b} places for {u} per row, and {c} places are vacant overall','How many places are occupied?'],
 ['+*','A visit to the {site} costs {a} credits for admission and {b} for a tour per person for {c} people','Calculate the full charge for everyone.'],
 ['-/','A bonus pool of {a} credits has a fee of {b} credits before equal payments to {c} {team}','Calculate a single payment.'],
 ['++','I gathered {a} {u} on Monday, {b} on Tuesday and {c} on Wednesday','How many did I gather across these days?'],
 ['**','The {site} has {a} cabinets with {b} shelves each and {c} {u} on every shelf','Give the inventory count.'],
 ['--','Among {a} {u} we reject {b} at the first check and {c} more at the second','How many pass both checks?'],
 ['+/','The {team} share charges of {a} and {b} credits equally among {c} people','Give the combined charge per person.'],
 ['*+','The {team} receive {a} shipments of {b} {u} and another shipment of {c} {u}','Count all individual pieces received.']
];

const named=[
 ['+','{a} {u} for residents and {b} for visitors','How many are provided by {id} in total?','How much do visitors pay at {id}?'],
 ['-','a capacity of {a} places and {b} taken','Find the available places at {id}.','How much has {id} earned from bookings?'],
 ['*','{a} registered {team} owing {b} credits each','Find the total owed to {id}.','How many have paid at {id}?'],
 ['/','{a} {u} allocated equally across {b} {bags}','Give the count per container at {id}.','Find the value per container at {id}.'],
 ['+','a team of {a} {team} joined by {b} newcomers','What is the new headcount at {id}?','How many newcomers at {id} did previous training?'],
 ['-','{a} {u} tested including {b} failures','How many passed at {id}?','How many were tested yesterday at {id}?'],
 ['*','{a} credits per visit for {b} visits','How much is charged for all visits to {id}?','How long was each visit to {id}?'],
 ['/','{a} {u} completed during {b} shifts','Give the average per shift at {id}.','How many hours did each shift last at {id}?'],
 ['+','{a} {u} in the east wing and {b} in the west wing','Give the combined inventory for {id}.'],
 ['-','{a} {u} in the east wing and {b} in the west wing','How many more are in the east wing at {id}?'],
 ['+','{a} credits spent on repairs and {b} on supplies','Find overall spending by {id}.'],
 ['-','{a} credits spent on repairs and {b} on supplies','How much more did {id} spend on repairs?'],
 ['+','{a} {u} before noon and {b} later','Count the daily intake at {id}.'],
 ['-','{a} {u} before noon and {b} later','By how many did the earlier intake exceed the later one at {id}?'],
 ['*','{a} {bags} with a limit of {b} {u} each','Find total storage capacity at {id}.'],
 ['/','{a} {u} available at a rate of {b} used per hour','Find the number of hours covered at {id}.'],
 ['*','{a} new {u} selling for {b} credits each','Compute revenue at {id} if all sell.'],
 ['/','{a} credits earned over {b} hours','What was the mean hourly income for {id}?'],
 ['+','{a} {u} left after issuing {b}','Give the original inventory of {id}.'],
 ['-','{a} {u} received and {b} of these sent elsewhere','What quantity stayed at {id}?'],
 ['*','{a} {team} working {b} shifts apiece','Count all shifts worked at {id}.'],
 ['/','{a} {u} to be divided into lots of {b}','Count the lots at {id}.'],
 ['+','{a} approvals and {b} rejections','How many decisions did {id} make?'],
 ['-','{a} {u} registered of which {b} still await inspection','How many registered items have been inspected at {id}?'],
 ['*','{a} {bags} with {b} labels attached to each','Find the total number of labels at {id}.']
];




const ops={
 '+':['add',(a,b)=>a+b],'-':['subtract',(a,b)=>a-b],'*':['multiply',(a,b)=>a*b],'/':['divide',(a,b)=>a/b],
 '*+':['multiply then add',(a,b,c)=>a*b+c],'*-':['multiply then subtract',(a,b,c)=>a*b-c],
 '+*':['add then multiply',(a,b,c)=>(a+b)*c],'-/':['subtract then divide',(a,b,c)=>(a-b)/c],
 '++':['add twice',(a,b,c)=>a+b+c],'**':['multiply twice',(a,b,c)=>a*b*c],
 '--':['subtract twice',(a,b,c)=>a-b-c],'+/':['add then divide',(a,b,c)=>(a+b)/c],'?':['unknown',()=>null]
};
const rows=[single,compound,named].flat();
assert([single,compound,named].every(x=>x.length===25));
const pairs=rows.flatMap((r,i)=>r[3]?[i]:[]);
assert.equal(pairs.length,25);
function make(name,indices){
 const data=[];
 for(let j=0;j<100;j++) for(const d of indices){
   const parent=j>=75?pairs[j-75]:j;
   const origin=[59,61,63].includes(parent)?parent-1:parent;
   const [sign,body,supported,unsupported]=rows[parent];
   const [u,z,bags,team,site,id,other]=domains[d];
   // The same premise and numbers are reused for each counterfactual, including named records.
   const h=createHash('sha256').update('B4-'+origin+'-'+d).digest();
   const c=3+h[0]%4,b=body.includes('{c}')?c*(2+h[1]%4):5+h[1]%12,a=b*(4+h[2]%8);
   const fill=(s,x=a)=>s.replace(/\{(\w+)\}/g,(_,k)=>({u,z,bags,team,site,id,a:x,b,c})[k]??assert.fail(k));
   const ask=fill(j>=75?unsupported:supported);
   let source='',text=fill(body)+'. '+ask;
   if(parent>=50){
     source=h[3]%2?'B':'A';
     const records=[id+': '+fill(body),other+': '+fill(body,h[4]%4?a+b:a)];
     if(source==='B')records.reverse();
     text=[ask,'A '+records[0],'B '+records[1]].join('\n');
   }
   const [op,calc]=ops[j>=75?'?':sign];
   data.push([name+'-'+Math.floor(j/25)+'-'+(j%25)+'-'+d,text,calc(a,b,c),op,source]);
 }
 const keys=format(data);
 for(const r of keys)assert.equal(Object.keys(r.labels).length,r.q.match(/\d+/g).length===3?9:5);
 for(const [ext,value] of [['',keys.map(({q,source,labels})=>({q,source,labels}))],['-keys',keys]]){
   const bytes=JSON.stringify(value);
   writeFileSync(new URL(name+ext+'.json',import.meta.url),bytes);
   console.log(name+ext,value.length,createHash('sha256').update(bytes).digest('hex'));
 }
}
make('trial',[0,1,2,3]);
make('donor',[4]);
