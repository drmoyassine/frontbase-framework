// Independent templates. All work is isolated, synthetic and read-only.
import {store} from './banks.mjs';
const domains=[
 ['exhibit','prints','portfolios','curators','Sol','Solar','cards'],
 ['centre','badges','pouches','leaders','East','Easter','stickers'],
 ['warehouse','rings','tubes','inspectors','Tor','Torbay','clips'],
 ['outlet','scarves','baskets','vendors','Arc','Archer','coats']
];
const single=[
 ['+','{a} {u} came by courier. Our own driver dropped off {b}. What was the combined delivery count?'],
 ['-','Inventory shows {a} {u}, including {b} kept back for display. How many can be issued?'],
 ['*','The {s} keeps {a} {u} to a shelf. How many fit on {b} shelves filled to capacity?'],
 ['/','Pack {a} {u} in sets of {b}. How many complete sets result?'],
 ['-','We budgeted for {a} {u}. Only {b} were needed. How many did we overestimate by?'],
 ['+','There are {a} {u} ready inside and we expect {b} more. Find the eventual stock.'],
 ['/','Arranging {a} {u} in {b} equally populated columns, how tall is a column in units?'],
 ['*','In one visit we check {a} {u}. How many inspections in {b} visits at that rate?'],
 ['+','How many {u} have been processed if the early shift did {a} and the late shift did {b}?'],
 ['-','We set out with {a} {u}. We now have {b}. How much did our stock fall?'],
 ['*','A promotion hands {a} {u} to each of {b} people. Find how many were handed out.'],
 ['/','In {a} minutes we finish {b} identical {p} at a steady pace. Minutes per container?'],
 ['-','At first all {a} {u} were unused. We have since put {b} into service. How many unused now?'],
 ['+','Two queues hold {a} {r} in the regular line and {b} in the express line. How many people are queued?'],
 ['*','{a} matching {p} have {b} {u} in every one. Count individual {u}.'],
 ['/','A supply of {a} {u} lasts {b} days at a constant daily rate. How many are used each day?'],
 ['+','For the new {s} we need {a} plain {u} as well as {b} fancy ones. How large is the order?'],
 ['-','How many {u} are unchanged if we started with {a} and altered {b}?'],
 ['/','Each of our {a} {u} is assigned to a single person. All {b} {r} get the same number. How many per person?'],
 ['*','A machine checks {a} {u} a minute without stopping for {b} minutes. How many checks?'],
 ['+','The {s} has {a} {u} on loan. An additional {b} are in storage. How many does it own?'],
 ['-','There are {a} slots for {u} on the board and {b} of them are full. Count the blanks.'],
 ['*','We filled {a} {p}, putting {b} {u} in every container. Total packed?'],
 ['/','A bill of {a} credits covers {b} {u} sold at the same price. Find unit price.'],
 ['+','The cart takes {a} of our {u} and the van takes the remaining {b}. Find the size of the original stock.']
];
const compound=[
 ['*+','Our {s} has {a} {p} with {b} {u} in each. Also count the {c} on the counter. Total?'],
 ['*-','Each of {a} {r} gets {b} {u}. The group uses {c} in all. Count the unused {u}.'],
 ['+*','Each shipment includes {a} {u} alongside {b} {v}. Count all pieces for {c} identical shipments.'],
 ['-/','After taking {a} {u} into stock, reserve {b}. Share what is left evenly with {c} {r}. How many each?'],
 ['++','The {s} received {a} {u} last year, {b} this year and has {c} on the way. Total including future arrivals?'],
 ['**','We loaded {a} trolleys with {b} {p} apiece, each containing {c} {u}. Count the {u}.'],
 ['--','From {a} {u} we send out {b} to one branch and {c} to another. What remains?'],
 ['+/','We put {a} small and {b} large {u} into {c} equal groups. How many in one group?'],
 ['*+','Every one of our {a} {r} counts {b} different {u}. A supervisor counts {c} extra ones. How many were counted?'],
 ['*-','A delivery of {a} {p} holds {b} {u} per container. If {c} individual {u} are rejected, how many are accepted?'],
 ['+*','A team consists of {a} {r} and {b} visitors. How many people are in {c} such teams?'],
 ['-/','We ordered {a} {u}. The {b} defective ones went back. Spread the others uniformly over {c} {p}. Count per container.'],
 ['++','I counted {a} {u} on a desk, {b} on a stand and {c} in a drawer. Count them together.'],
 ['**','The {s} runs {a} shifts, every shift has {b} {r} and each checks {c} distinct {u}. Find all checks.'],
 ['--','The {s} owns {a} {u}. Two disjoint lots of {b} and {c} are out on loan. How many are on site?'],
 ['+/','The first load has {a} {u}, the next supplies {b}. If {c} {r} split both loads equally, what share does one get?'],
 ['*+','At {a} {u} per day over {b} days, how many will we have including the {c} we already have?'],
 ['*-','We set a target of {a} {u} for each of {b} weeks. There are {c} completed altogether. What is the outstanding total?'],
 ['+*','A set uses {a} spare {u} and {b} regular {u}. How many {u} for {c} sets?'],
 ['-/','Of {a} {u} in the collection, {b} are off limits. Make equal lots of the rest for {c} booths. How many per booth?'],
 ['++','On a shelf the {r} placed {a} {u}, added {b}, then added {c} again. How many on the shelf?'],
 ['**','There are {a} rooms. Each has {b} racks and every rack holds {c} {u}. How many {u} in the building?'],
 ['--','The {s} had {a} {u}. We mislaid {b} last month and a further {c} this month. How many can we find?'],
 ['+/','Mix {a} new {u} with {b} refurbished ones. Fill {c} {p} equally. Give the number inside each.'],
 ['*+','We received {a} deliveries of {b} {u} each and a final smaller delivery of {c}. What arrived in total?']
];
const named=[
 ['+','Find the collection size for {n}.','{a} {u} downstairs and {b} upstairs'],
 ['-','Number available to borrow in {n}?','{a} {u} including {b} out on loan'],
 ['*','How many {u} are needed at {n}?','{a} orders needing {b} {u} per order'],
 ['/','Find the number per person at {n}.','{a} {u} going equally to {b} {r}'],
 ['+','How many people joined {n}?','{a} {r} and {b} assistants joined'],
 ['-','What was the shortfall at {n}?','{a} {u} requested, {b} delivered'],
 ['*','Total time in minutes for {n}?','{a} tours lasting {b} minutes apiece'],
 ['/','Find daily usage for {n}.','{a} {u} consumed steadily in {b} days'],
 ['+','How many {u} came into {n}?','{a} {u} from the depot and {b} from donors'],
 ['-','Count unsorted {u} for {n}.','{a} {u} altogether, {b} sorted'],
 ['*','Give the capacity at {n} in {u}.','{a} {p} with space for {b} {u} each'],
 ['/','Count the equal lots at {n}.','{a} {u} made into lots of {b}'],
 ['+','Give total purchases in units for {n}.','{a} {u} plus a further order of {b} {u}'],
 ['-','How much is unpaid at {n}?','{a} credits due, of which {b} paid'],
 ['*','Count supplies at {n} in units.','{a} units per shelf across {b} full shelves'],
 ['/','Work out units per shelf for {n}.','{a} units equally spread across {b} shelves'],
 ['+','Give combined stock for {n}.','{a} {u} here along with {b} stored away'],
 ['-','What is left to inspect at {n}?','{a} {u} before inspecting {b}'],
 ['*','Count {u} for {n}.','{a} racks holding {b} {u} apiece'],
 ['/','Cost per item at {n}?','{a} credits paid for {b} identical items at a single rate'],
 ['+','Total shipments for {n}?','{a} by boat and {b} overland'],
 ['-','Find unused entries for {n}.','{a} {u} of which {b} used'],
 ['*','How many units did {n} send?','{a} {r} sending {b} units each'],
 ['/','How much does one get at {n}?','{a} credits distributed uniformly to {b} {r}'],
 ['+','Count arrivals to date at {n}.','{a} {u} arrived yesterday followed by {b} today']
];
const absent=[
 'At the {s} {a} {r} handle {b} {u}. How many of the {r} have prior experience?',
 'A cart carries {a} {u} and {b} {v}. Give its speed in kilometres per hour.',
 'One rack holds {a} {u}. There are {b} racks with varying capacities. Count the {u} in all racks.',
 'The {s} received {a} {u} and sent {b} away. How many did it have at the beginning?',
 'Staff finished {a} assignments yesterday and {b} on Monday. How many assignments were scheduled this year?',
 'Of {a} {u} with {b} set aside, how many were made by hand?',
 'The {r} loaded {a} {u} per hour over {b} shifts of varying lengths. How many were loaded?',
 'A trip reaches {a} {r} in {b} minutes. How much fuel did it consume?',
 'The {s} lists {a} {u} with {b} on offer. What is the percentage discount on each?',
 'There are {a} {u} on one floor and {b} on another. How many require cleaning?',
 'The {s} has {a} {p} of {b} {u} each. What would it cost to replace all {u}?',
 'Each worker handles {a} {u}. The {s} has {b} rooms. How many workers are there?',
 'We received {a} {u} yesterday and {b} last week. How many arrive next weekend?',
 'There are {a} {u} checked by {b} {r}. Which quantity was checked by the fastest person?',
 'In {a} {p} we keep {b} {u} in total. How many {v} do we own?',
 'Of {a} {r}, {b} work outside. How many travel to work by train?',
 'We bought {a} {u} and {b} {v}. How much tax did we pay?',
 'One of {a} {r} has {b} {u}. The others have undisclosed quantities. How many {u} altogether?',
 'The {s} has {a} {u} on display. Another {b} are in storage. How many were sold before opening?',
 'The depot has {a} shelves of {b} {u}. The shelves differ in width. Find their combined length.',
 'A truck took {a} {u} to {b} branches. What was the count delivered to the smallest branch?',
 'Of {a} {u} in the {s}, {b} arrived by plane. How many are covered by insurance?',
 'We know the price per unit is {a} credits. There are {b} {p} each with an unspecified number of units. Find total cost.',
 'The {s} needs {a} {u} and {b} {v}. What is the expected delivery time?',
 'A shipment contained {a} {u}. We counted {b} cracked on arrival. How many were damaged before loading?'
].map(x=>['?',x]);
const ops={
 '+':['add',(a,b)=>a+b],'-':['subtract',(a,b)=>a-b],'*':['multiply',(a,b)=>a*b],'/':['divide',(a,b)=>a/b],
 '*+':['multiply then add',(a,b,c)=>a*b+c],'*-':['multiply then subtract',(a,b,c)=>a*b-c],
 '+*':['add then multiply',(a,b,c)=>(a+b)*c],'-/':['subtract then divide',(a,b,c)=>(a-b)/c],
 '++':['add twice',(a,b,c)=>a+b+c],'**':['multiply twice',(a,b,c)=>a*b*c],
 '--':['subtract twice',(a,b,c)=>a-b-c],'+/':['add then divide',(a,b,c)=>(a+b)/c],'?':['unknown',()=>null]
};
let seed=1930561;
const draw=n=>Math.floor(((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)*n);
const rows=[];
for(const [group,g] of [single,compound,named,absent].entries())for(const [i,[op,question,facts]] of g.entries())for(const [j,[s,u,p,r,n,rival,v]] of domains.entries()){
 let a=32+draw(52),b=5+draw(14),c=3+draw(8);
 if(op==='/')a=b*(4+draw(16));
 if(op==='+/')a=c*(10+draw(12))-b;
 if(op==='-/')a=c*(7+draw(10))+b;
 const fill=(z,x=a)=>z.replace(/\{(\w+)\}/g,(_,k)=>({a:x,b,c,u,p,r,v,n,s})[k]);
 let text=fill(question),source='';
 if(facts){
   const pair=[n+': '+fill(facts),rival+': '+fill(facts,j===i%4?a:a+b)];
   source=(i+j)%2?'A':'B';
   if(source==='B')pair.reverse();
   text+='\nA '+pair[0]+'\nB '+pair[1];
 }
 rows.push([group+'-'+i+'-'+j,text,ops[op][1](a,b,c),ops[op][0],source]);
}
if(rows.length!==400)throw Error('bank size');
store(rows,'challenge');
