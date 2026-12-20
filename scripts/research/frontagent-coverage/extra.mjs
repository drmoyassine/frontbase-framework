import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {browserTrial,browserMiB}=await import(pathToFileURL(resolve('scripts/frontagent-reasoning.mjs')));
const load=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url)));
async function run({path,q,menu,task,topN,example}){
 const started=performance.now(),runtime=window.session.runtime;
 const prev=runtime.createChatCompletion;
 const check=task==='binary';
 let gap=null;
 const named=task==='word3'||task==='wordAll';
 const symbolic=['short','wide','solo','example'].includes(task);
 const system=named?'Name the arithmetic operation or operations in order. If a fact is missing, say unknown.\n6 hats and 2 scarves. Item count? add\n6 hats and 2 scarves. Price? unknown\n6 rows of 2 hats. Number of hats? multiply':check?'Can the exact answer be found? Reply Yes or No.\n12 toys and 7 books. Total items? Yes\n12 toys and 7 books. Total price? No':symbolic?'Write the arithmetic expression in input order. If you cannot calculate the requested quantity with these facts, return ?.':
 task==='gap'?'Check if a fact is missing. Counts do not tell you prices, weights or properties. Reply Missing or Complete.':
 task==='gate'?'Does the question have enough facts for one exact numerical answer? Reply Yes or No.':
   'Translate the word problem to an arithmetic expression. Use UNKNOWN when a required fact is missing.';
 const messages=[{role:'system',content:system+(task==='example'&&example?'\nSolved example: '+example:'')},{role:'user',content:q+(task==='gap'?'\nFacts:':task==='gate'||check?'\nEnough facts?':'\nCalculation:')}];
 let first,out;
 const grammar='root ::= '+menu.map(x=>JSON.stringify(x)).join(' | ');
 runtime.createChatCompletion=function(input){return prev.call(this,{...input,grammar,...(check?{logprobs:true,top_logprobs:topN}:{}),onData:c=>{
    if(check&&gap===null){
      const ranked=c.choices?.[0]?.logprobs?.content?.[0]?.top_logprobs??[];
      const score=t=>ranked.find(a=>a.token.trim()===t)?.logprob;
      if(Number.isFinite(score('Yes'))&&Number.isFinite(score('No')))gap=score('No')-score('Yes');
    }
    input.onData(c);
 }})};
 try{
   out=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,
     conversationId:'coverage',cachePrompt:false,maxTokens:32,completion:{messages,generation:{temperature:0},singleLine:true},
     signal:AbortSignal.timeout(90000),render:raw=>{if(first===undefined&&JSON.parse(raw).choices[0]?.delta.content)first=performance.now()-started}});
 } finally {runtime.createChatCompletion=prev}
 const {threads,context,warm,text,timings:t}=out;
 if(threads!==6||context!==4096||!warm||!t||t.prompt_n+t.cache_n>3072)throw Error('Runtime mismatch');
 const v=text.trim();
 const valid=menu.includes(v)&&(named||['gap','gate','binary'].includes(task)||v==='?'||!window.executeMath(v,q,window.arithmetic).issue);
 return {gap,first:Math.round(first??0),total:Math.round(performance.now()-started),prompt:t.prompt_n,cache:t.cache_n,
   decode:t.predicted_ms,prefill:t.prompt_ms,tokens:t.predicted_n,index:valid?menu.indexOf(v):-1};
}
export async function compareSelection(page,profile,free){
 let low=free();assert(low>=3072);
 const monitor=setInterval(()=>{low=Math.min(low,free());if(low<2304)page.close().catch(()=>{});},200);
 try{
 const bank=process.env.WSP_BANK,variant=process.env.WSP_MODE;
 const rows=load(bank),pred=load(bank+'-pred');
 const arms=variant==='memory'?['solo','example']:variant==='paired'?['short','wide']:variant==='names'?['word3','wordAll']:variant==='calibrate'?['binary']:variant==='refine'?['full','gap','short','wide']:variant==='screen'?['gate','two','three','full']:['three','full'];
 const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
 console.log('Protocol',variant,bank,hash(rows),hash(pred),page.context().browser().version());
 const path=profile.path;
 await page.evaluate(browserTrial,{messages:[{role:'user',content:'What is one plus one?'}],question:'What is one plus one?',path,limit:12});
 console.log('Warm MiB',await browserMiB(page));
 for(const [i,row] of rows.entries()){
   const {q,labels,source}=row;assert.equal(source,pred[i].source);
   const order=pred[i].rank;
   assert.deepEqual([...order,'unknown'].sort(),Object.keys(labels).sort());
   for(let j=0;j<arms.length;j++){
     assert(free()>=2304);
     const task=arms[(i+j)%arms.length];
     const options=(task==='gate'||task==='binary')?['Yes','No']:task==='gap'?['Complete','Missing']:Object.keys(labels).filter(k=>k==='unknown'||['full','wide','wordAll','solo','example'].includes(task)||order.slice(0,task==='two'?2:3).includes(k));
     const menu=['word3','wordAll','gate','gap','binary'].includes(task)?options:options.map(k=>k==='unknown'&&['short','wide','solo','example'].includes(task)?'?':labels[k]);
     const v=await page.evaluate(run,{path,q,menu,task,topN:bank==='trial'?8:40,example:task==='example'?pred[i].example:null});
     console.log('Trial',JSON.stringify({i,source,task,pick:options[v.index]??'invalid',...v,low}));
   }
 }
 console.log('Done',JSON.stringify({low,privateMiB:await browserMiB(page)}));
 }finally{clearInterval(monitor)}
}
