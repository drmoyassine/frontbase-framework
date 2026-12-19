// Extra rendering and arithmetic probe. This is separate from the frozen routing test.
import {readFileSync,existsSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {browserTrial,browserMiB}=await import(pathToFileURL(resolve('scripts/frontagent-reasoning.mjs')));
const file=n=>new URL(n,import.meta.url);
const load=n=>JSON.parse(readFileSync(file(n+'.json')));
export async function compareSelection(page,profile,free){
 let low=free();assert(low>=2580,'RAM guard');
 const monitor=setInterval(()=>{low=Math.min(low,free());if(low<2200)page.close().catch(()=>{});},200);
 try{
 const path=profile.path,bank=process.env.WSP_BANK;
 const data=load(bank),routes=load(bank+'-gate-routes'),log=file(bank+'-answers.jsonl');
 const saved=existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
 await page.evaluate(browserTrial,{messages:[{role:'user',content:'What is one plus one?'}],question:'What is one plus one?',path,limit:12});
 console.log('Warm',await browserMiB(page));
 for(const kind of ['math','ui']){
   const rows=data.filter(r=>kind==='math'?(!r.text.includes('"')&&r.text.match(/\b\d+\b/g)?.length===2):r.text.match(/"[^"]+"/g)?.length===2);
   assert.equal(rows.length,20);
   for(const [index,{id,text}] of rows.entries())for(const hint of index%2?[true,false]:[false,true]){
     if(saved.some(x=>x.id===id&&x.hint===hint))continue;
     const sys=kind==='math'?'Solve the word problem. Output just the integer answer.':
       'Write one UI statement. Use Metric for numeric KPIs, Card for text. Example: root = Card("Name", "Message"). Preserve both strings exactly.';
     const messages=[{role:'system',content:sys},{role:'user',content:text+(hint?'\nSuggested action: '+routes[id].order[0]:'')}];
     assert(free()>=2200,'RAM guard');
     const out=await page.evaluate(async({path,messages,kind})=>{
       const start=performance.now(),runtime=window.session.runtime,prev=runtime.createChatCompletion;
       const grammar=kind==='math'?'root ::= "-"? [0-9]{1,6}':
         'root ::= "root = " ("Card" | "Metric") "(" field ", " field ")"\nfield ::= "\\\"" [a-zA-Z0-9 ]{1,18} "\\\""';
       runtime.createChatCompletion=function(p){return prev.call(this,{...p,grammar})};
       let x;
       try{x=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,conversationId:'direct'+kind,cachePrompt:true,
       maxTokens:kind==='math'?10:30,completion:{messages,generation:{temperature:0},singleLine:true},signal:AbortSignal.timeout(90000),render:()=>{}})}
       finally{runtime.createChatCompletion=prev}
       const {threads,context,warm,text,timings:t}=x;
       if(threads!==6||context!==4096||!warm||!t||t.prompt_n+t.cache_n>3072)throw Error('Runtime mismatch');
       return {answer:text.trim(),ms:Math.round(performance.now()-start),prompt:t.prompt_n,cache:t.cache_n,tokens:t.predicted_n};
     },{path,messages,kind});
     const row={id,hint,kind,...out,low};
     saved.push(row);appendFileSync(log,JSON.stringify(row)+'\n');
     if(saved.length%10===0)console.log('Progress',kind,saved.length,low);
   }
 }
 console.log('Done',await browserMiB(page),low);
 }finally{clearInterval(monitor);if(low<2200)console.log('RAM guard',low)}
}
