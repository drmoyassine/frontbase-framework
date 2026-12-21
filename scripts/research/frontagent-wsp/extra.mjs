import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {browserTrial,browserMiB}=await import(pathToFileURL(resolve('scripts/frontagent-reasoning.mjs')));
const {operation,isolate}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
export async function compareSelection(page,profile,free){
 let low=free();
 assert(low>=3000);
 const monitor=setInterval(()=>{low=Math.min(low,free());if(low<2304)page.close().catch(()=>{});},200);
 try {
 const mode=process.env.WSP_MODE;
 const test=process.env.WSP_BANK;
 const bank=test==='hold'?JSON.parse(readFileSync(new URL('blind.json',import.meta.url))):JSON.parse(readFileSync(new URL(mode==='controlled'?'data.json':'valid.json',import.meta.url)))[test];
 console.log('Protocol',mode,test,createHash('sha256').update(JSON.stringify(bank)).digest('hex'),page.context().browser().version());
 const path=profile.path;
 await page.evaluate(browserTrial,{messages:[{role:'user',content:'What is one plus one?'}],question:'What is one plus one?',path,limit:12});
 console.log('Warm MiB',await browserMiB(page));
 for(const [i,row] of bank.entries()){
   assert(free()>2304);
   const {q,messages,labels}=row,src=isolate(row.text);assert.equal(src.query,q);
   if(mode==='brief')messages[0].content='Write the calculation using the given numbers in order. Answer UNKNOWN only when the question cannot be answered from the facts.';
   let metric={};
   if(mode==='free'){
     const cap=96;
     metric=await page.evaluate(async({path,messages,cap})=>{
       const start=performance.now();let reasoning=0,first;
       const {text,timings:t,threads,context}=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,
        conversationId:'free',cachePrompt:false,maxTokens:cap,completion:{messages,generation:{temperature:0}},
        signal:AbortSignal.timeout(90000),render:raw=>{const delta=JSON.parse(raw).choices[0]?.delta;
          if(delta?.reasoning_content)reasoning++; if(delta?.content&&first===undefined)first=performance.now()-start;}});
       if(threads!==6||context!==4096)throw Error('wrong runtime');
       const final=text.split('</think>').at(-1).trim().replaceAll(' ','');
       return {elapsed:performance.now()-start,tokens:t.predicted_n,prompt:t.prompt_n,decode:t.predicted_ms,prefill:t.prompt_ms,
         first,reasoning,cap:t.predicted_n>=cap,answer:/^(UNKNOWN|[0-9+*/()-]{3,32})$/.test(final)?final:null};
     },{path,messages,cap});
     metric.pick=Object.keys(labels).find(k=>labels[k]===metric.answer)||'invalid';delete metric.answer;
   }else{
    const constrained=Object.values(labels);
    const [v]=await page.evaluate(browserTrial,{messages,path,question:q,calc:true,limit:32,expressions:constrained});
    const {elapsed,first,prompt,tokens,cache,prefill,decode,cap,expression}=v;
    assert(v.warm&&v.constrained&&prompt+cache<=3072);
    metric={elapsed,first,prompt,tokens,cache,prefill,decode,cap,pick:operation(expression)||'invalid'};
   }
   console.log('Trial',JSON.stringify({i,source:src.id,...metric,low}));
 }
 console.log('Done',JSON.stringify({low,privateMiB:await browserMiB(page)}));
 }finally{clearInterval(monitor)}
}
