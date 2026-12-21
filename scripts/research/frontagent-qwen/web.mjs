import {readFileSync,appendFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const at=name=>new URL(name,import.meta.url);
export async function compareSelection(page,profile,free){
  let low=free();
  const guard=setInterval(()=>{
    low=Math.min(low,free());
    if(low<2650)page.close().catch(()=>{});
  },100);
  try{
    assert.equal(profile.id,'qwen');
    const ctx=Number(process.env.BANK_CTX);
    const model=process.env.BANK_VARIANT;
    const data=JSON.parse(readFileSync(at('web.tasks'),'utf8'));
    const log=at('browser.jsonl');
    const prior=existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
    const cases=data.filter(q=>q.group==='copy'||ctx===4096);
    for(const q of [{id:'warm',prompt:'Say hi.'},...cases]){
      const sig=createHash('sha256').update(JSON.stringify([q.prompt,model,ctx,q.id])).digest('hex');
      if(prior.some(r=>r.sig===sig))continue;
      assert(free()>=2650);
      const row=await page.evaluate(async ({profile,ctx,prompt,id})=>{
        const messages=[{role:'user',content:prompt}];
        const start=performance.now();
        let first,stop,thought=false;
        const out=await window.session.run({messages,context:ctx,threads:6,url:location.origin+profile.path,
          conversationId:id,thinking:false,cachePrompt:false,maxTokens:64,completion:{messages,model:profile.model,generation:{temperature:0}},
          status:()=>{},signal:AbortSignal.timeout(80000),render:line=>{
             const c=JSON.parse(line).choices[0];
             if(first===undefined&&c?.delta.content)first=performance.now()-start;
             if(c?.delta.reasoning_content)thought=true;
             if(c?.finish_reason)stop=c.finish_reason;
          }});
        const {timings:t,threads,context,text}=out;
        if(threads!==6||context!==ctx||!t||thought||/<\/?think>/.test(text))throw Error('runtime mismatch');
        return {threads,ctx,answer:text.trim(),thought,stop:stop??(t.predicted_n>=64?'length':'stop'),
          first:Math.round(first??0),ms:Math.round(performance.now()-start),tokens:t.predicted_n,prompt:t.prompt_n+t.cache_n,
          cache:t.cache_n,prefill:Math.round(t.prompt_ms),decode:Math.round(t.predicted_ms)};
      },{profile,ctx,prompt:q.prompt,id:q.id});
      if(q.id==='warm')continue;
      if(row.stop!=="stop")row.answer="";
      appendFileSync(log,JSON.stringify({...row,model,id:q.id,group:q.group,source:q.source,sig,free:low})+'\n');
      if(q.retired&&row.answer.includes(q.retired)){console.log('retired code',q.id);break;}
    }
  }finally{clearInterval(guard);console.log('Browser min free',low)}
}
