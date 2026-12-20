import {readFileSync,appendFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {browserTrial,browserMiB}=await import(pathToFileURL(resolve('scripts/frontagent-reasoning.mjs')));
const file=name=>new URL(name,import.meta.url);
const load=name=>JSON.parse(readFileSync(file(name+'.json')));
async function call({path,messages,menu,task}){
 const runtime=window.session.runtime,prev=runtime.createChatCompletion;
 const grammar='root ::= '+menu.map(x=>JSON.stringify(x)).join(' | ');
 runtime.createChatCompletion=function(input){return prev.call(this,{...input,grammar})};
 let out,first;
 const start=performance.now();
 try{out=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,
  conversationId:'hybrid-'+task,cachePrompt:true,maxTokens:16,completion:{messages,generation:{temperature:0},singleLine:true},
  signal:AbortSignal.timeout(90000),render:raw=>{if(first===undefined&&JSON.parse(raw).choices[0]?.delta.content)first=performance.now()-start}})}
 finally{runtime.createChatCompletion=prev}
 const {threads,context,warm,text,timings:t}=out;
 if(threads!==6||context!==4096||!warm||!t||t.prompt_n+t.cache_n>3072)throw Error('Runtime mismatch');
 return {pick:text.trim(),ms:Math.round(performance.now()-start),first:Math.round(first??0),prompt:t.prompt_n,cache:t.cache_n,
   tokens:t.predicted_n,prefill:t.prompt_ms,decode:t.predicted_ms};
}
export async function compareSelection(page,profile,free){
 globalThis.gc?.();let low=free();assert(low>=2580,'RAM guard');
 const monitor=setInterval(()=>{low=Math.min(low,free());if(low<2200)page.close().catch(()=>{});},200);
 try{
 const bank=process.env.WSP_BANK,mode=process.env.WSP_MODE;
 const data=load(bank),routes=load(bank+'-'+mode+'-routes'),catalog=load(mode==='initial'?'catalog':'extended');
 const execute=mode==='gate'?(await import('./actions.mjs')).execute:null;
 const log=file(bank+'-'+mode+'.jsonl');
 const saved=existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
 const digest=createHash('sha256').update(JSON.stringify([data,catalog,routes,mode])).digest('hex');
 assert(saved.every(x=>x.digest===digest));
 const path=profile.path;
 await page.evaluate(browserTrial,{messages:[{role:'user',content:'What is one plus one?'}],question:'What is one plus one?',path,limit:12});
 console.log('Warm MiB',await browserMiB(page),page.context().browser().version());
 for(const task of ['full','short','check']){
   for(const item of data){
     const {id,text}=item;
     if(saved.some(x=>x.id===id&&x.task===task))continue;
     if(mode==='gate'&&task!=='full'&&routes[id].scores[0]-routes[id].scores[1]>=.06)continue;
     const {order}=routes[id],suggested=saved.find(x=>x.id===id&&x.task==='short')?.pick;
     if(task==='check'&&(suggested===order[0]||(mode!=='initial'&&routes[id].scores[0]-routes[id].scores[1]>=0.12)))continue;
     const menu=task==='full'?Object.keys(catalog):task==='check'?Array.from(new Set([...order,suggested,'ask'])).filter(x=>Object.hasOwn(catalog,x)):Array.from(new Set([...order,'ask']));
     let sys='Select the correct action for the user. Return only its name. '+(task==='check'?'Recheck the intent because two proposals disagree. ':'')+
       'Ask if a required argument is missing.\n'+menu.map(x=>x+' = '+catalog[x][0]).join('\n');
     if(mode!=='initial'){
       sys='Choose one action. Reply with the action name. Only ask if necessary.\n'+menu.map(x=>x+' = '+catalog[x][0]).join('\n');
       if(task==='check')sys='Check the proposed action. Pick the best match, even if some arguments are missing.\n'+menu.map(x=>x+' = '+catalog[x][0]).join('\n')+'\nProposed: '+suggested;
     }
     if(task==='check'&&execute){
       const preview=await execute(item,suggested==='ask'?order[0]:suggested);
       sys+='\nSandbox response: '+preview.disposition+'. Other proposal: '+order[0]+'. No writes allowed.';
     }
     const messages=[{role:'system',content:sys},{role:'user',content:text}];
     assert(free()>=2200,'RAM guard');
     const result=await page.evaluate(call,{path,messages,menu,task});
     const row={id,task,...result,low,digest};
     saved.push(row);appendFileSync(log,JSON.stringify(row)+'\n');
     if(saved.length%20===0)console.log('Progress',task,saved.length,low);
   }
   console.log('Finished',task,saved.length,low,'MiB',await browserMiB(page));
 }
 }finally{clearInterval(monitor);if(low<2200)console.log('RAM guard',low)}
}
