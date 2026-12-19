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
import {first,revise} from './policy.mjs';
export const digest=job=>createHash('sha256').update(JSON.stringify(job)).digest('hex');

export async function compareSelection(page,profile,free){
    globalThis.gc?.();
    let low=free();
    assert(low>=2960,'RAM guard before inference');
    const monitor=setInterval(()=>{
        low=Math.min(low,free());
        if(low<2490)page.close().catch(()=>{});
    },120);
    try{
        const bank=process.env.WSP_BANK;
        const mode=process.env.WSP_MODE;
        const data=load(bank);
        const log=file(bank+'.jsonl');
        const saved=existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
        const path=profile.path;
        await page.evaluate(browserTrial,{messages:[{role:'user',content:'What is one plus one?'}],question:'What is one plus one?',path,limit:12});
        console.log('Warm MiB',await browserMiB(page),page.context().browser().version());
        async function ask(id,phase,job){
            const hash=digest(job);
            const seen=saved.find(r=>r.id===id&&r.phase===phase);
            if(seen){
                assert.equal(seen.hash,hash);
                return seen.pick;
            }
            assert(free()>=2490,'RAM guard');
            const r=await page.evaluate(call,{path,...job,task:phase});
            assert(job.menu.includes(r.pick));
            appendFileSync(log,JSON.stringify({id,phase,hash,...r})+'\n');
            if((saved.length+1)%8===0)console.log(bank,saved.length+1,low,await browserMiB(page));
            saved.push({id,phase,hash,...r});
            return r.pick;
        }
        if(mode.startsWith('c')){
            const previous=new Map();
            for(let step=1;step<=Number(mode.slice(1));step++){
                for(const item of data){
                    const picks=previous.get(item.id)??[];
                    if(new Set(picks).size<picks.length)continue;
                    const job=step===1?first(item):revise(item,picks.at(-1));
                    picks.push(await ask(item.id,'c'+step,job));
                    previous.set(item.id,picks);
                }
            }
        }else{
            const {strategyTrials}=await import('./strategies.mjs');
            await strategyTrials(data,mode,ask);
        }
    }finally{
        clearInterval(monitor);
        console.log('Minimum free MiB during trials',low);
    }
}
