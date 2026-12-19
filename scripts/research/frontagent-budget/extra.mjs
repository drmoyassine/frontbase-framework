// 4K, greedy, CPU only. Draft stays in the page and never crosses the log boundary.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {browserTrial,browserMiB}=await import(pathToFileURL(resolve('scripts/frontagent-reasoning.mjs')));
const {isolate}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
async function trial({path,q,menu,cap,bias,arm}){
 const start=performance.now();
 const runtime=window.session.runtime;
 const chat=runtime.createChatCompletion;
 const [abstain]=await runtime.tokenize('UNKNOWN',{parseSpecial:false});
 const step=async(messages,max,final)=>{
   let first;
   const grammar='root ::= '+menu.map(x=>JSON.stringify(x)).join(' | ');
   if(final)runtime.createChatCompletion=function(input){
     return chat.call(this,{...input,grammar,...(bias?{logit_bias:{[abstain]:bias}}:{})});
   };
   try{
     const out=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,
       conversationId:'cost',cachePrompt:final&&cap>0,maxTokens:max,
       completion:{messages,generation:{temperature:0},singleLine:true},
       signal:AbortSignal.timeout(90000),render:raw=>{
        if(first===undefined&&JSON.parse(raw).choices[0]?.delta.content)first=performance.now()-start;
       }});
     const {timings:t,threads,context,warm}=out;
     if(threads!==6||context!==4096||!warm||!t||t.prompt_n+t.cache_n>3072)throw Error('Runtime mismatch');
     return {first,text:out.text.trim(),elapsed:performance.now()-start,prompt:t.prompt_n,cache:t.cache_n,
       prefill:t.prompt_ms,decode:t.predicted_ms,tokens:t.predicted_n,hit:t.predicted_n>=max};
   }finally{runtime.createChatCompletion=chat}
 };
 const intro={role:'system',content:'Translate the word problem to an arithmetic expression. Use UNKNOWN when a required fact is missing.'};
 const task={role:'user',content:q+'\nCalculation:'};
 let messages=[intro,task],draft=null;
 if(cap||arm==='cue'){
   const input=[intro,{role:'user',content:q+'\nIn one brief line, describe the relationship between the quantities and the requested value. Mention any missing fact.'}];
   const {text,...metrics}=cap?await step(input,cap,false):{text:'OK.'};
   if(cap)draft=metrics;
   messages=[...input,{role:'assistant',content:text||'?'},{role:'user',content:'Now give just the arithmetic expression or UNKNOWN. Calculation:'}];
 }
 const {text,...result}=await step(messages,32,true);
 const verified=menu.includes(text)&&!window.executeMath(text,q,window.arithmetic).issue;
 return {draft,result,index:verified||text==='UNKNOWN'?menu.indexOf(text):-1,elapsed:performance.now()-start};
}
export async function compareSelection(page,profile,free){
 let low=free();
 assert(low>=3000);
 const monitor=setInterval(()=>{low=Math.min(low,free());if(low<2304)page.close().catch(()=>{});},200);
 try{
 const bank=process.env.WSP_BANK,variant=process.env.WSP_MODE;
 const rows=JSON.parse(readFileSync(new URL(bank+'.json',import.meta.url)));
 const arms=variant==='route'?[[0,0,'0'],[16,0,'16'],[0,0,'cue']]:variant==='refine'?[[0,0,'0'],[0,0,'cue'],[16,0,'16'],[0,-2,'0b-2']]:[[0,0],[0,-2],[0,2],...[16,32,64,128,256,500].map(x=>[x,0])];
 console.log('Protocol',variant,bank,createHash('sha256').update(JSON.stringify(rows)).digest('hex'),page.context().browser().version());
 const path=profile.path;
 await page.evaluate(browserTrial,{messages:[{role:'user',content:'What is one plus one?'}],question:'What is one plus one?',path,limit:12});
 console.log('Warm MiB',await browserMiB(page));
 for(const [i,row] of rows.entries()){
   if(variant==='missing'&&i<12)continue;
   const {text,q,labels}=row,src=isolate(text);assert.equal(src.query,q);
   const menu=Object.values(labels);
   // Subsets are frozen before the browser starts. The answer key is
   // unavailable in the page, as are rival rows and retrieval scores.
   for(let j=0;j<arms.length;j++){
     assert(free()>2304);
     const [cap,bias,arm]=arms[(i+j)%arms.length];
     const v=await page.evaluate(trial,{path,q,menu,cap,bias,arm});
     console.log('Trial',JSON.stringify({i,source:src.id,cap,bias,arm,pick:Object.keys(labels)[v.index]??'invalid',...v,low}));
   }
 }
 console.log('Done',JSON.stringify({low,privateMiB:await browserMiB(page)}));
 }finally{clearInterval(monitor)}
}
