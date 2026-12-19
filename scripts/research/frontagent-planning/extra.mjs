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
import {prompt} from './plan.mjs';

export async function compareSelection(page,profile,free){
 globalThis.gc?.();
 let low=free();
 assert(low>=2930,'RAM guard');
 const monitor=setInterval(()=>{low=Math.min(low,free());if(low<2490)page.close().catch(()=>{});},120);
 try{
    const bank=process.env.WSP_BANK,mode=process.env.WSP_MODE;
    const refs=mode==='analog'?load('matches'):{};
    const data=load(bank).map(({id,text})=>({id,job:prompt(text,mode,refs[id])}));
    const log=file(bank+'-'+mode+'.jsonl');
    const saved=existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
    const digest=createHash('sha256').update(JSON.stringify([data,mode,call.toString()])).digest('hex');
    assert(saved.every(x=>x.digest===digest),'changed inputs');
    const path=profile.path;
    await page.evaluate(browserTrial,{messages:[{role:'user',content:'What is one plus one?'}],question:'What is one plus one?',path,limit:12});
    console.log('Warm MiB',await browserMiB(page),page.context().browser().version());
    for(const [i,{id,job}] of data.entries()){
        if(saved.some(x=>x.id===id))continue;
        assert(free()>=2490);
        const result=job?await page.evaluate(call,{path,...job,task:mode}):{pick:null};
        appendFileSync(log,JSON.stringify({id,...result,digest})+'\n');
        if(i%8===7||i===data.length-1)console.log(bank,mode,i+1,'of',data.length,low,await browserMiB(page));
    }
 }finally{clearInterval(monitor);console.log('Minimum free MiB during trials',low);}
}
