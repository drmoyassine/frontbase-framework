import {format} from './data.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const pilot=[
 ['p01','A pick-up took on 17 parcels in the north as well as 36 in the south. Find the full load.',53,'add'],
 ['p02','A greenhouse planned for 93 seedlings. It planted 57 so far. How many more are needed?',36,'subtract'],
 ['p03','In 12 games our team banked 18 points every game. How many points did we earn overall?',216,'multiply'],
 ['p04','A spool of 156 metres is cut into 13 matching lengths. What is one length in metres?',12,'divide'],
 ['p05','A choir rehearsed for 12 days at 35 minutes per day plus a 15 minute bonus session. Total minutes?',435,'multiply then add'],
 ['p06','A container has 7 racks with 13 screens apiece. Of these, 26 are cracked. Count the intact screens.',65,'multiply then subtract'],
 ['p07','A team needs 11 long ropes and 8 short ropes per race. How many ropes for 6 races without reuse?',114,'add then multiply'],
 ['p08','There are 174 tiles. Set aside 24. Give the rest in equal numbers to 15 artists. What is each share?',10,'subtract then divide'],
 ['p09','Find total passengers for Rim?'+'\nA Rime: 13 adults and 22 children\nB Rim: 15 adults and 22 children',37,'add','B'],
 ['p10','How many are unused for Opal?\nA Opal: 85 stamps, 17 used\nB Opals: 85 stamps, 17 used',68,'subtract','A'],
 ['p11','How many bins in all at Dust?\nA Duster: 8 corridors of 17 bins\nB Dust: 12 corridors of 17 bins',204,'multiply','B'],
 ['p12','How many by lane for North?\nA North: 136 trucks evenly split over 8 lanes\nB Northern: 120 trucks evenly split over 8 lanes',17,'divide','A'],
 ['p13','The printer uses 27 ink cartridges and 13 rolls of paper. How many postcards were printed?',null,'unknown'],
 ['p14','A workshop made 36 cups and 14 bowls. How many of these have handles?',null,'unknown'],
 ['p15','On the ferry there are 86 seats and 61 passengers. How much did the passengers pay?',null,'unknown'],
 ['p16','The road crew worked 18 shifts of 11 hours. How many bridges were repaired?',null,'unknown']
];
export function store(bank,name){
 const out=format(bank),used=new Set(['valid.json','hold.json'].flatMap(file=>Object.values(JSON.parse(readFileSync(new URL(file,import.meta.url)))).flat().map(r=>r.q)));
 if(out.length%4||new Set(out.map(r=>r.q)).size!==out.length||out.some(r=>used.has(r.q)))throw Error('collision');
 for(const [file,x] of [[name,out.map(({text,q,labels})=>({text,q,labels}))],[name+'-keys',out]]){
   const content=JSON.stringify(x);
   writeFileSync(new URL(file+'.json',import.meta.url),content);
   console.log(file,createHash('sha256').update(content).digest('hex'));
 }
}
if(process.argv.includes('--pilot'))store(pilot,'pilot');
