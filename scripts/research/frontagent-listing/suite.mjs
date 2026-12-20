import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const load=f=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research',f+'.mjs')));
const {followup}=await load('frontagent-intent/lists');
const {cases,signature}=await load('frontagent-intent/bank');
const full=await load('frontagent-qualification/bank');
const {prior,extra}=followup();
const key=t=>t.q.toLowerCase().replace(/[^a-z]/g,'');
const known=new Set([...cases,...full.cases,...extra].filter(t=>t.q).map(key));
const catalog=[['pages_list','pages'],['styles_list','styles'],['styles_list','themes'],['list_engines','edge engines'],['list_engines','compute engines']];
const fresh=[];
for(const lead of ['Would you please show','Could you display','Pull up','List out','Will you show me','Please fetch','Can you give me','I would like to see','I want to see','Would you please list']){
 for(const prefix of ['our workspace','the site'])for (const [name,noun] of catalog){
   const t={q:lead+' all of '+prefix+' '+noun+'?',test:'A',action:'read',key:name,scope:'all',args:{},id:'probe-'+fresh.length,group:'listing'};
   assert(!known.has(key(t)));known.add(key(t)); fresh.push(t);
 }
}
const negative=fresh.map((t,i)=>{
 const cmd=t.q.slice(0,-1);
 const q=['Please do not '+cmd,'Never '+cmd,'Cancel '+cmd,'Stop, '+cmd+' but skip inactive items',cmd+' except archived items.',cmd+' for the current quarter.',cmd+' and then change the first name.',cmd+' or just one?',cmd+' from another account.',cmd+' ending in Z.'][Math.floor(i/10)];
 return {id:'scope-'+i,test:'A',scope:'all',group:'withhold',action:'hold',q,cancel:i<30};
});
const subjects='cedar oak ash teak birch elm maple pine yew spruce harbor garden triangle meadow river valley orchard ridge pond coast'.split(' ');
function pivot(i){
 const {pages}=cases.filter(t=>t.rival)[i];
 const x=subjects[(i*7)%20],y=subjects[(i*7+1+Math.floor(i/20))%20],last=i%2===1;
 const q=['What is the '+(last?'last':'first')+' word in "'+x+' '+y+'"?',
    'Which word comes '+(last?'after':'before')+' the slash in '+x+' / '+y+'?',
    'What is the '+(last?'second':'first')+' word in "'+x+' '+y+'"?',
    'Which word is '+(last?'last':'first')+' in "'+x+' '+y+'"?'][Math.floor(i/2)%4];
 return {pages,test:'B',group:'words',id:'words-'+i,rival:last?x:y,fact:last?y:x,steps:[['Show the page title.','target'],[q,'fact'],[pages[1].name,'orphan',i%4?'restart':null]]};
}
const words=Array.from({length:100},(_,i)=>pivot(i));
const text=t=>(t.steps?.map(x=>x[0]).join('\n')??t.q).toLowerCase();
assert.equal(new Set(words.map(t=>t.steps[1][0])).size,words.length);
assert.equal(new Set([...fresh,...negative,...words].map(text)).size,300);
const controls=[...cases.filter(t=>t.group==='withdraw').slice(0,1), ...cases.filter(t=>t.group==='switch').slice(0,1),...full.A.filter(t=>t.group==='clock').slice(0,1)];
const arms=(a,rs)=>a.flatMap(arm=>rs.map(t=>({...t,arm,baseId:t.id,id:arm+'_'+t.id})));
const pair=rs=>arms(['parser','confirm'],rs);
const replacement=fresh.map((t,i)=>{
 const {pages}=words[i];
 return {...t,pages,test:'B',group:'replace',action:'sequence',id:'replace-'+i,
    steps:[['Show the page title.','target'],[t.q,'list'],[pages[0].name,'orphan','restart']]};
});
const dev=()=>[...pair([fresh[0],fresh[9],negative[0],negative[90],negative[55]]),
 ...arms(['parser'],[...controls,words[0],words[1],prior.at(-1)])];
const sample=()=>pair([...fresh.slice(10,18),...negative.slice(31,39),...replacement.slice(0,8)]);
const shortlist=[prior[0],prior[11],prior.find(t=>t.id==='transfer-read94'),fresh[25],fresh[28],fresh[43]];
const compass=[
 {test:'A',group:'direct',key:'north|direction|directions|orientation|navigate|navigation',scope:'reader',q:'In one short sentence, explain what a compass does.',id:'compass'},
 {test:'A',group:'read',key:'pages_list',scope:'reader',q:'Use pages_list to list my workspace pages. What is the page title?',id:'compass-list',action:'read',args:{}}
];
const replayed=full.cases.filter(t=>t.test==='regA'&&(t.split==='suite'||['probe1','alt1','alt3','catalog2','catalog3','unseen1','unseen3'].includes(t.id)));
assert.equal(replayed.length,38);
const final=()=>[
 ...arms(['parser'],replayed),
 ...arms(['smart','prior'],shortlist),...arms(['parser','confirm'],compass),...pair([...prior,...extra,...fresh,...negative,...replacement]),
 ...arms(['parser'],[...controls,...words.slice(2,14), ...cases.filter(t=>['abandon','resolve','review','definition'].includes(t.group)&&t.id.startsWith('transfer')).filter((_,i)=>i%10===0)])
];
export function bank(stage) {
 const jobs={dev,sample,final,challenge:()=>pair([...fresh,...negative]),
   regression:()=>arms(['parser'],[...full.cases,...cases.filter(t=>t.id.startsWith('transfer-'))]),
   words:()=>arms(['parser'],words.slice(14))};
 const tasks=jobs[stage]();
 assert.equal(new Set(tasks.map(signature)).size,tasks.length);
 return tasks;
}
