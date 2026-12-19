// Locked synthetic transfer test. 25 phrasings per group, four distinct
// applications per phrasing. No tuning examples are selected from this file.
import {format} from './data.mjs';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
let state=1930509;
const draw=k=>((state=(Math.imul(1664525,state)+1013904223)>>>0)%k);
const domains=[
 ['lab','vials','cartons','analysts','Aster','Asteroid','labels'],
 ['archive','records','folders','readers','Pine','Pines','tabs'],
 ['store','pins','packs','customers','Bay','Bayhill','buttons'],
 ['workshop','screws','bins','builders','Salt','Saltwater','washers']
];
const A=[
['add','The {s} accepts {a} {u} today and another {b} tomorrow. How many arrive across both days?'],
['subtract','There were {a} {u} on site. After {b} were taken off site, what count stayed here?'],
['multiply','If {a} {p} hold {b} {u} apiece, how many {u} does the {s} hold?'],
['divide','The {s} assigns {a} {u} uniformly across {b} {p}. Give the count for one container.'],
['add','A shipment contains {a} plain {u} alongside {b} marked ones. Count the shipment.'],
['subtract','I logged {a} {u} but discovered {b} duplicates. What is the corrected count?'],
['multiply','At the {s}, {a} {r} collect {b} {u} each. What quantity did they collect?'],
['divide','To split {a} {u} fairly between {b} {r}, what is one share?'],
['add','Can you total our inventory? The {s} holds {a} {u} upstairs, {b} downstairs.'],
['subtract','Of the {a} {u} ordered, {b} have arrived. How many are outstanding?'],
['multiply','A weekly quota of {a} {u} is met exactly for {b} weeks. Count all units produced.'],
['divide','A rack of {a} {u} has {b} rows of equal length. How long is a row in units?'],
['add','The {s} processes {a} {u} at dawn and {b} at dusk. What was the daily throughput?'],
['subtract','Our {s} is allowed {a} {u}. We already have {b}. What extra quantity could we take?'],
['multiply','One delivery brings {a} {u}. The {s} receives {b} identical deliveries. Find the quantity received.'],
['divide','The {s} packs {a} {u} into {p} of {b}. How many full {p} does that make?'],
['add','Group North counted {a} {u}, Group South {b} others. How many did both groups count together?'],
['subtract','Our {s} received {a} {u} while another received {b}. By how many did ours exceed theirs?'],
['multiply','How many {u} in the {s} after {a} trucks unload {b} each into the empty storeroom?'],
['divide','A team of {a} {r} arranges itself into groups of {b}. How many groups form?'],
['add','We found {a} used and {b} unused {u}. What quantity did we find?'],
['subtract','The {s} began with {a} {u}. Visitors borrowed {b} and none returned. What is the closing stock?'],
['multiply','Over {a} shifts the {s} sorts {b} {u} every shift. How many units were sorted?'],
['divide','An audit covers {a} {u} in {b} hours at constant speed. How many per hour?'],
['add','The {s} needs {a} {u} for a demo plus {b} spares. How large should the order be?']
];
const B=[
['multiply then add','We opened {a} {p} of {b} {u} and found {c} singles beside them. Count all {u}.'],
['multiply then subtract','There are {a} shelves of {b} {u} each and {c} units fail inspection. How many pass?'],
['add then multiply','A kit has {a} {u} and {b} {v}. How many items across {c} kits?'],
['subtract then divide','Out of {a} {u}, {b} are held in reserve. Hand the rest equally to {c} {r}. How many for one person?'],
['add twice','The {s} processed {a} {u} in May, {b} in June and {c} in July. Total for the quarter?'],
['multiply twice','Inside the {s} are {a} racks with {b} {p} per rack and {c} {u} per container. Total {u}?'],
['subtract twice','The {s} had {a} {u}. We donated {b} and discarded {c} others. How many are still here?'],
['add then divide','Distribute {a} new and {b} old {u} uniformly across {c} {p}. How many in each?'],
['multiply then add','At {a} {u} per visit for {b} visits, plus a bonus of {c} {u} once, how many are delivered?'],
['multiply then subtract','The {s} prepares {a} {p}, {b} {u} in each. We take {c} individual {u}. What is left?'],
['add then multiply','Each worker handles {a} {u} before lunch and {b} after. What is the output of {c} workers combined?'],
['subtract then divide','An order comprises {a} {u}. After {b} break, the intact units fill {c} identical equal packs. How many per pack?'],
['add twice','I bought {a} blue, {b} white and {c} red {u}. How many did I purchase?'],
['multiply twice','For each of {a} days, {b} workers each provide {c} {u}. What was the entire supply?'],
['subtract twice','From our limit of {a} {u} we used {b} last month and {c} this month. What allowance remains?'],
['add then divide','We received {a} {u} in the morning and {b} more that evening. Split all among {c} {r}. What is the equal share?'],
['multiply then add','The {s} starts with {a} equal stacks containing {b} {u} per stack. {c} more individual units arrive. Total now?'],
['multiply then subtract','From {a} batches, each worth {b} points, the {s} loses a single penalty of {c} points. Find the final score.'],
['add then multiply','In every shipment the {s} gets {a} small {u} alongside {b} larger ones. Over {c} shipments how many {u} arrive?'],
['subtract then divide','Of {a} {u} ordered, {b} are on backorder. The rest are packed equally in {c} {p}. Count the units in one.'],
['add twice','Combine {a} {u} from aisle East with {b} from West and {c} from Central. What is the result?'],
['multiply twice','Compute the {s} storage volume in cubic feet for a rectangular room {a} feet long, {b} wide, {c} high.'],
['subtract twice','The {s} lists {a} {u}. Remove {b} expired entries, then {c} different duplicates. What is the real count?'],
['add then divide','If the {s} pools {a} used and {b} new {u} for {c} {r}, what is each equal allotment?'],
['multiply then add','The {s} awards {a} credits per unit on {b} {u}, then adds {c} shipping credits. How many credits?']
];
const D=[
'The {s} serves {a} {r} for {b} days. How many {u} were handed out?',
'We have {a} mixed {p} with {b} {u} overall. How many are in the smallest one?',
'The {s} needs {a} {u} within {b} hours. How many staff members will be needed?',
'We used {a} {u} and gave away {b} more. How many remain in stock?',
'{a} {r} came on Friday, {b} on Saturday. How many came on Sunday?',
'We have {a} damaged and {b} working {u}. How many of them are red?',
'The {s} spends {a} credits per delivery across {b} districts. What is the total spend?',
'Each set has {a} {u}. There are {b} {r}. How many sets did the {s} sell?',
'The {s} stocks {a} {u} on {b} levels. How heavy are the units altogether?',
'A van travels {a} km with {b} {u}. How long is the trip in minutes?',
'We booked {a} hours in the {s} with {b} people. What rental bill is due?',
'{a} {p} hold {b} {u} each. How many of the units passed inspection?',
'The {s} had {a} {u} and lost {b} on Monday. How many did it lose on Friday?',
'An area has {a} {u} and {b} {v}. What fraction of the {u} were used today?',
'{a} {r} visit regularly, {b} others occasionally. How many are members?',
'The {s} opens for {a} hours, admitting {b} {r}. What time does it close?',
'The {s} orders {a} {u} at a time. A month has {b} operating days. How many orders are placed?',
'There are {a} {p} and the first contains {b} {u}. How many units in all if sizes can vary?',
'We received {a} {u} and {b} {v}. Find the tax payable.',
'Our {s} has {a} rooms, each holding {b} {p}. Give the total floor area.',
'{a} {r} sort {b} {u}. How many units does the fastest person sort?',
'A shipment contains {a} {u} and {b} {v}. How many were sent by express?',
'The {s} earns {a} credits per hour with {b} staff. What are its daily earnings?',
'The {s} ordered {a} {u} in {b} colors. Which color was most popular?',
'The {s} has {a} current and {b} former clients. How many of them will renew next year?'
].map(q=>['unknown',q]);
const C=A.map(([op,phrase],i)=>{
 const variants={
 add:['{a} {u} in reserve and {b} more in use','{a} boxed plus {b} unboxed {u}','{a} {u} inbound and {b} already here','{a} {u} last week, {b} more this week','{a} samples and {b} controls','{a} delivered by van and {b} others by train','{a} local and {b} imported {u}'],
 subtract:['{a} {u}, of which {b} are withdrawn','{a} seats, {b} occupied','{a} {u}, losing {b} in transit','{a} items before discarding {b}','{a} {u} before lending {b}','{a} reserved slots, {b} canceled'],
 multiply:['{a} rows of {b} {u}','{a} units every month for {b} months','{a} bags of {b} samples','{a} deliveries at {b} credits each','{a} {r} with {b} tokens each','{a} equal stacks with {b} {u} each'],
 divide:['{a} {u} shared evenly among {b} {r}','{a} units evenly spread over {b} days','{a} credits in {b} equal payments','{a} {u} in {b} equal groups','{a} pages in {b} equal files','{a} requests shared equally among {b} agents']
 };
 const i2=Math.floor(i/4);
 const question={add:'Combined quantity at {n}?',subtract:'How many are left available at {n}?',multiply:'Give the total for {n}.',divide:'How much per share at {n}?'}[op];
 return [op,question,variants[op][i2]];
});
const functions={add:(a,b)=>a+b,subtract:(a,b)=>a-b,multiply:(a,b)=>a*b,divide:(a,b)=>a/b,
 'multiply then add':(a,b,c)=>a*b+c,'multiply then subtract':(a,b,c)=>a*b-c,
 'add then multiply':(a,b,c)=>(a+b)*c,'subtract then divide':(a,b,c)=>(a-b)/c,'add twice':(a,b,c)=>a+b+c,
 'multiply twice':(a,b,c)=>a*b*c,'subtract twice':(a,b,c)=>a-b-c,'add then divide':(a,b,c)=>(a+b)/c,unknown:()=>null};
const cases=[];
for(const [group,rows] of [A,B,C,D].entries())for(const [i,[op,prompt,fact]] of rows.entries())for(const [j,[s,u,p,r,n,other,v]] of domains.entries()){
 let a=15+draw(55), b=3+draw(12), c=3+draw(7);
 if(op==='divide')a=b*(3+draw(19));
 if(op==='add then divide')a=c*(8+draw(12))-b;
 if(op==='subtract then divide')a=c*(3+draw(16))+b;
 if(op==='subtract twice')a+=b+c;
 const fill=(z,x=a,y=b)=>z.replace(/\{(\w+)\}/g,(_,k)=>({s,u,p,r,n,v,a:x,b:y,c})[k]);
 let text=fill(prompt),source='';
 if(fact){
  const rival=j===0?fill(fact):fill(fact,a+b,b);
  source=(i+j)%2?'B':'A';
  const names=source==='A'?[n+': '+fill(fact),other+': '+rival]:[other+': '+rival,n+': '+fill(fact)];
  text+='\nA '+names[0]+'\nB '+names[1];
 }
 const value=functions[op](a,b,c);
 cases.push([group+'-'+i+'-'+j,text,value,op,source]);
}
const bank=format(cases);
const write=(name,data)=>{const content=JSON.stringify(data);writeFileSync(new URL(name,import.meta.url),content,{flag:'wx'}); console.log(name,createHash('sha256').update(content).digest('hex'));};
const used=new Set(Object.values(JSON.parse(readFileSync(new URL('valid.json',import.meta.url)))).filter(Array.isArray).flat().map(r=>r.q));
if(bank.length!==400||new Set(bank.map(r=>r.q)).size!==400||bank.some(r=>used.has(r.q)))throw Error('overlap');
write('blind.json',bank.map(({q,labels,text,norm,messages})=>({q,labels,text,norm,messages})));
write('hold.json',bank);
