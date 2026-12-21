import assert from 'node:assert/strict';
import {validation} from './f62-validation.mjs';
import { dev, grade } from './f62-development.mjs';
import { application } from './application.mjs';
import { freeze, root, free } from './bank.mjs';
import { open } from './provider.mjs';
import { FIELD_INSTRUCTIONS, WORKSPACE_DEFAULT_PROMPT } from '../../../packages/agent/dist/control-plane/index.js';

let low=free(),provider,packet;
assert(low>3500);
const guard=new AbortController();
const tick=setInterval(()=>{low=Math.min(low,free());if(low<2250)guard.abort()},200).unref();
const app=await application({model:'qwen3.5-0.8b',hosted:true,contextWindow:4096,async run(_,input){
    assert(!packet);
    packet=structuredClone(input);
    return new Response('data: {"choices":[{"index":0,"delta":{"content":"fixture"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n').body;
}});
const run=process.argv[2];
const cases=run==='validate'?validation:dev;
const modes=run==='ablate'?['order-only','reminder-only']:run==='validate'?['baseline','question-last']:['baseline','evidence-last','question-last'];
try{
    await (await freeze(app)).direct();
    provider=await open('docker');
    for(const mode of modes){
        const scores={};
        for(const [i,c] of cases.entries()){
            guard.signal.throwIfAborted();
            packet=undefined;
            const res=await app.send(root+'chat',{source:'binding:local-edge',model:provider.model,harness:true,
                messages:[{role:'user',content:c.question}]},app.auth,'POST',guard.signal);
            assert.equal(res.status,200);
            await res.text();
            assert(packet && packet.messages[1].content===c.question && packet.messages[0].content.startsWith(WORKSPACE_DEFAULT_PROMPT));
            assert(!packet.tools?.length);
            // Reconstruct the original F6.1 baseline without any v2 interventions.
            packet.messages[0].content=WORKSPACE_DEFAULT_PROMPT+'\n\n'+FIELD_INSTRUCTIONS;
            if(mode!=='baseline'){
                const parts=c.question.split(/[.?!]\s+/);
                const format=parts.pop(), scope=parts.pop(), query=parts.pop(), data=parts.join('. ');
                if(mode!=='order-only')packet.messages[0].content=WORKSPACE_DEFAULT_PROMPT+'\n\nExtract a literal value. Return only the words copied from the requested record. Never answer with an identifier for a different field.';
                if(mode!=='reminder-only')packet.messages[1].content=scope+'. '+format+'\n'+(mode!=='evidence-last'?'Record: '+data+'\n'+query+'?':'Question: '+query+'?\nRecord: '+data)+'\nAnswer:';
            }
            const sig=AbortSignal.any([guard.signal,AbortSignal.timeout(40000)]);
            let stream='';
            const start=Date.now();
            for await(const part of (await provider.run(provider.model,packet,sig)).pipeThrough(new TextDecoderStream()))stream+=part;
            assert(stream.includes('[DONE]'));
            const text=stream.split(/\r?\n/).filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6)).choices[0]?.delta?.content??'').join('').trim();
            const score=grade(c,text);
            const g=scores[c.category]??={n:0,exact:0,wrong:0,falseMissing:0};
            g.n++;for(const k of ['exact','wrong','falseMissing'])g[k]+=Number(score[k]);
            console.log('case',JSON.stringify({mode,i,text,ms:Date.now()-start,...score}));
        }
        console.log('raw',mode,JSON.stringify(scores));
    }
}finally{
    clearInterval(tick);
    app.close();await provider?.close();
    console.log('Free minimum MiB',low);
}
