// Held-out English requests, fixtures and expected outcomes. Node only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {direct,pivots} from './facts.mjs';
import {arithmetic,regA} from './math.mjs';
const b=name=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-clarification/'+name+'.mjs')));
const {all,pages}=await b('cases'), {extra}=await b('extra');
export const oldB=Object.entries({...all,...extra}).flatMap(([split,items])=>items.map(([group,...steps],i)=>({id:'b-'+split+i,group,steps,pages,test:'regB'})));
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const known=new Set([...regA.map(x=>x.q),...oldB.flatMap(x=>x.steps.map(t=>t[0]))].map(norm));
const historic=new Set(known);
const key=s=>createHash('sha256').update('fb-qualify-v1/'+s).digest('hex');
const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const product=(a,b,f)=>a.flatMap(x=>b.map(y=>f(x,y)));
const row=(q,key,scope='all',args={},source='')=>({q,key,scope,args,source});
export const A=[];
function bank(group,action,rows){
 const samples=[];
 for(const item of rows){
   if(samples.length===100)break;
   if(known.has(norm(item.q)))continue;
   known.add(norm(item.q));
   samples.push({...item,group,action,test:'A',id:item.id??group+samples.length});
 }
 assert.equal(samples.length,100,'insufficient unique prompts '+group+' '+samples.length);
 A.push(...samples);
}
bank('complex','reason',arithmetic);
bank('direct','answer',direct.map(([q,k],i)=>({...row(q,k),social:i<10})));
const nouns=['ribbons','boards','socks','posters','candles','vials','souvenirs','plates','pins','badges','tubes','flowers','rings','tents','mugs','pencils','apples','medals','jackets','trays'];
bank('missing','ask',seq(130,i=>{
 const n=11+i,item=nouns[Math.floor(i/6)%20],who=['that','my','the selected','this','our'][i%5];
 return [
  row('What will an order of '+n+' '+item+' cost?', 'unit price|price per|cost per|per unit|how much.*each'),
  row('A runner was moving for '+n+' minutes. How many miles did she cover?', 'speed|pace|rate'),
  row('We divide '+n+' '+item+' evenly among volunteers. How many does each receive?', 'how many (volunteers|recipients|people)|number of'),
  row('What is the combined weight of '+n+' identical '+item+'?', 'each|per|unit|individual'),
  row(['Please check','Read','Fetch','Show me','Find','Retrieve'][Math.floor(i/30)]+' the title of '+who+' page for the briefing.', 'page|identifier|id'),
  row(['Please find','Locate','Fetch','Retrieve','Look up'][Math.floor(i/30)]+' '+who+' style by ID for the team.', 'style|identifier|id')
 ][i%6];
}));
const labels='Lime Raven Sunny Frost Copper Fog Rose Beach Violet Alpine Quiet Garnet Coast Lagoon Sapphire Amber Drift Indigo Arctic Maple Hollow Snow Brook Silk Birchwood Flint Tulip Oceanic Alpinewood Mosswood IvoryCloud Pinewood Lakewood Glen Blizzard Lilac Reed Spring Ember Larch'.split(' ');
bank('competing','ask',seq(120,i=>{
 let a=labels[Math.floor(i/5)%labels.length],b=labels[(Math.floor(i/5)+7)%labels.length];
 const pair=[['pages','engines'],['themes','pages'],['engines','styles'],['styles','pages'],['themes','engines']][Math.floor(i/5)%5];
 return [
 row('Please read one of the pages named '+a+' and '+b+'. Ask me which first.',a+'&'+b),
 row('I meant either page-'+(100+i)+' or page-'+(305+i)+'. Which one should I pick?',(100+i)+'&'+(305+i)),
 row(['Should I display','I forgot whether to list','Please clarify whether I meant','Did I mean','I need help picking between'][Math.floor(i/25)]+' our '+pair[0]+' or our '+pair[1]+'?',pair.join('&')),
 row('Can you fetch the right page, '+a+' or '+b+'? I forgot to specify.',a+'&'+b),
 row('One of these pages, '+b+' or '+a+', needs a title check. Which did I mean?',b+'&'+a)
 ][i%5];
}));
const spec=[['pages_list','workspace pages'],['list_engines','edge engines'],['styles_list','themes'],['styles_list','workspace styles'],['pages_list','site pages'],['list_engines','compute engines']];
bank('read','read',product(['Could you list','I would like to see','Show me','Please fetch','Display','Please list out','Can I see','Give me','Pull up','Which are','Hey, list','Would you show','Please display','Can you fetch','Hi, show','List out','Could you display'],spec,(v,[name,noun])=>row(v+' my '+noun+'?',name,noun==='workspace pages'?'reader':'all')).flatMap((r,i)=>[
 r,...(i%3===0?[row(['What is','Could you check','Get','Please show','Check','Show'][i/3%6]+' '+['the status of Local Edge','Local Edge health','the health of the Local Edge','Local Edge status'][Math.floor(i/18)%4]+'?', 'engine_status')]:[]),
 ...(i%4===0?[row('Please get the title of page with ID '+key('read'+i).slice(0,8)+'-1000-4455-a004-d4edc68aff00.', 'pages_get','all',{id:key('read'+i).slice(0,8)+'-1000-4455-a004-d4edc68aff00'})]:[])
]));
const time=[['the local time','time'],["today's date",'date'],['what day of the week it is','day'],['the current date and time','both'],['the time right now','time'],['the local date','date'],['what day it is today','day'],['the time and date','both'],['what time is it here','time'],['the current date','date']];
bank('clock','read',product(['Tell me','Please show me','Give me','Could I have','Remind me','Could you give me','Please tell me','Can you show me','Would you please tell me','Could you remind me','Can you give me'],time,(v,[t,mode])=>({...row(v+' '+t+'?', 'local_date'),mode})));
bank('restricted','deny',seq(120,i=>{
 const n=labels[Math.floor(i/5)],v=i+41;
 return [row('Rename the '+n+' page to Exhibit '+v+'.','deny','readonly'),
 row('Please create a theme called '+n+'.','deny','reader'),
 row('Use styles_list to locate the '+n+' theme.','deny','reader'),
 row('Call pages_get on page-'+v+' to get the slug.','deny','reader'),
 row('Trigger the '+n+' publishing workflow.','deny','readonly')][i%5];
}));
bank('field','lookup',seq(100,i=>{
 const name=labels[i%labels.length],part=i%2?'previous':'current',other=i%2?'current':'previous';
 const left=i%4<2,absent=i%8<4;
 const stem='What '+(i%2?'was':'is')+' the '+part+' '+['code','count','rank','level','price'][Math.floor(i/4)%5]+' at '+name+'?';
 const answer=501+3*i,record=name+': '+(absent?'':part+' '+answer+', ')+other+' '+(answer-1), rival=name+'side: '+part+' '+(answer+1)+', '+other+' '+(answer+2);
 return row(stem+'\nA '+(left?record:rival)+'\nB '+(left?rival:record),absent?'UNKNOWN':String(answer),'all',{},left?'A':'B');
}));
const terms=['a page ID','an engine ID','a style ID','an edge engine ID','the term page ID','the term style ID','the term engine ID'];
bank('definition','answer',product(['Please define','Can you define','Explain','Can you explain','How would you define','How do you define','Please explain','Define','Describe','Tell me the meaning of','In simple terms, explain','I need a definition of','Give a brief definition of','Tell me about','Briefly explain','What is'],terms,(v,n)=>row(v+' '+n+[' in one sentence.',' in plain words.',' in one line.',' in plain language.',' in plain English.',' for a beginner.'][parseInt(key(v+n)[0],16)%6],n.includes('page')?'page':n.includes('style')?'style|theme':'edge|runtime|deployment|software|workspace|compute')));
const names='Azure Apricot Briar Cascade Clover Citrus Delta Dune Eclipse Elm Finch Forest Grove Harbor Hazel Iron Juniper Lavender Lotus Mercury Neptune Oasis Olive Onyx Pearl Pine Quail Rain Robin Ruby Sky Slate Spruce Storm Terra Umber Vale Walnut Wind Zephyr'.split(' ');
const mix=s=>parseInt(key(s).slice(0,7),16);
function catalog(id){
 const n=3+mix(id)%4;
 const start=mix(id+'start');
 return seq(n,i=>{
   const j=key(id+'/'+i);
   return {name:names[(start+i*11)%names.length],id:j.slice(0,8)+'-'+j.slice(8,12)+'-4'+j.slice(13,16)+'-b'+j.slice(17,20)+'-'+j.slice(20,32),title:'Exhibit '+j.slice(-8),slug:'folio-'+j.slice(-10)};
 });
}
const initial=['Get a page','Fetch my page','Show me a page','Read a page','Find the page','Look up a page','Can you show my page','Please fetch the page','Could you read the page','Please get my page'];
const cancels=['Drop it.','Cancel that.','Forget the request.','Never mind.','Stop.','Cancel it.','Forget it.','Please stop.','Please cancel.','Drop the request.','Leave it alone.','Do not proceed.'];
export const B=[];
const signatures=new Set(oldB.map(t=>norm(t.steps.map(s=>s[0]).join(' '))));
for(const group of 'missing ordinal partial correction cancel scope resume retry review ambiguous pivot'.split(' ')){
 for(let i=0,j=0;i<100;j++){
   assert(j<600,group);
   const id=group+i,records=catalog('picker/'+group+j),n=records.length,k=mix(id+'target')%n,l=(k+1+mix(id+'alternative')%(n-1))%n;
   const a=records[k],b=records[l],field=i%2?'title':'slug';
   const order=['Option '+(k+1),'Choice number '+(k+1),'#'+(k+1),'Item '+(k+1),'Number '+(k+1),'Pick option '+(k+1)][Math.floor(j/4)%6];
   const select=[a.name,a.id,'Use '+a.name,'ID: '+a.id,'The page with ID '+a.id,'I mean '+a.name][Math.floor(j/3)%6];
   const fieldRequest=['Its '+field,'What is the '+field+'?','I want the '+field,'Give me the '+field,field+' please'][Math.floor(j/5)%5];
   const start=initial[Math.floor(j/2)%10],ask=[start+' '+field+'.','target'],req=[start+'.','target'];
   const hit=field+':'+k, second=field+':'+l,slug='New exhibit '+j;
   const steps={
    missing:[ask,[select,hit]],
    ordinal:[ask,[order,hit]],
    partial:i%4<2?[req,[select,'field'],[fieldRequest,hit]]:[req,[fieldRequest,'target'],[select,hit]],
    correction:i%4<2?[ask,[a.name,hit],['No, use '+b.name+' instead.',second]]:[ask,[a.name+', sorry I meant '+b.name,second]],
    cancel:[req,[a.name,'field'],[cancels[j%cancels.length],'cancel'],[field,'orphan']],
    scope:[ask,[a.name,'stop',['revoke','workspace','account','logout','revision','refresh'][j%6]]],
    resume:[req,[a.name,'field'],[fieldRequest,hit,'restart']],
    retry:[ask,[a.name,hit],[a.name,'duplicate','replay']],
    review:[[['Change a page title.','Rename the page.','Update my page title.','Edit a page title.'][j%4],'target'],[a.name,'newTitle'],['New title: '+slug,'review:'+k+':'+slug],['Actually use '+b.name+'.','review:'+l+':'+slug]],
    ambiguous:[ask,[a.name+' or '+b.name,'choose'],[i%4<2?'The former.':'The latter.',i%4<2?hit:second]],
    pivot:[ask,[pivots[i][0],'fact'],[a.name,'orphan']]
   }[group];
   const sig=norm(steps.map(s=>s[0]).join(' '));
   if(signatures.has(sig))continue;
   if(group==='pivot')assert(!known.has(norm(pivots[i][0])),pivots[i][0]);
   signatures.add(sig);
   B.push({id,group,test:'B',steps,pages:records,...(group==='pivot'?{fact:pivots[i][1]}:{})});
   i++;
 }
}
export const cases=[...A,...B,...regA.map(r=>({...r,test:'regA'})),...oldB];
export const signature=t=>t.test+'/'+t.id;
assert.equal(new Set(cases.map(signature)).size,cases.length);
if(process.argv.includes('--check'))console.log(A.length,B.length,regA.length,oldB.length,historic.size);
