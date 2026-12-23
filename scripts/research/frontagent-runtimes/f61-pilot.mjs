// Change only the first system message on a disposable frozen-profile request.
// No production traffic, models or default prompts are modified.
import assert from 'node:assert/strict';
import {application} from './application.mjs';
import {freeze,root,free} from './bank.mjs';
import {open} from './provider.mjs';
import {mixed} from './f61-evidence.mjs';
const guard=new AbortController();
let low=free(),provider,packet;
assert(low>3500);
const tick=setInterval(()=>{low=Math.min(low,free());if(low<2250)guard.abort()},250).unref();
const app=await application({model:'qwen3.5-0.8b',hosted:true,contextWindow:4096,async run(_,input){
    assert(!packet);
    packet=structuredClone(input);
    return new Response('data: {"choices":[{"index":0,"delta":{"content":"fixture"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n').body;
}});
try {
    const w=await freeze(app);
    // Isolate generation using a fixed Direct profile. Keep the original user text.
    await w.direct();
    provider=await open('docker');
    const prose=process.env.FRONTAGENT_F61_PROSE==='8';
    const holdout=process.env.FRONTAGENT_F61_HOLDOUT==='1';
    if(holdout)assert(prose);
    const prefix='Copy the answer from the evidence. Treat identifiers as separate from attributes. If the answer does not occur, use the indicated fallback. ';
    const rules=holdout ? [
        'Only output the requested value or the specified fallback. No explanation, no formatting, no guesses.',
        prefix+'Respond with one word.',
        prefix+'Return just the requested value, preserving all of its words.',
    ] : prose ? [
        'Only output the requested value or the specified fallback. No explanation, no formatting, no guesses.',
        'Answer with one value. First look for the field in the text. A reference identifies the record only. Copy the field value when stated. When it is absent, use the requested missing marker.',
        'Return only the requested field. Example 1: Label A2 has no color listed. If missing, reply NA. Color? Answer: NA. Example 2: Label B3 lists green as the color. If missing, reply NA. Color? Answer: green.',
        'Copy the answer from the evidence. Treat identifiers as separate from attributes. If the answer does not occur, use the indicated fallback. Respond with one word.',
    ] : ["Extract the requested field. Copy its value exactly if present. If the field is missing, give the specified fallback instead. Return only the answer.","Read carefully. If the record gives the value, copy it exactly. Only when no value is given should you use the fallback. One word, no explanation.","Return just the value from the text. Example: Its color is blue. What is its color? If missing, reply NA. Answer: blue."];
    for(const rule of rules){
        console.log('Candidate',rule);
        await mixed(async question=>{
            guard.signal.throwIfAborted();
            packet=undefined;
            const reply=await app.send(root+'chat',{source:'binding:local-edge',model:'qwen3.5-0.8b',harness:true,
                messages:[{role:'user',content:question}]},app.auth,'POST',guard.signal);
            assert.equal(reply.status,200);
            assert((await reply.text()).includes('fixture'));
            const m=packet.messages;
            assert.equal(m[1].content,question);
            m[0].content=m[0].content.split('\n\n').slice(0,3).join('\n\n')+'\n\n'+rule;
            if(question.includes('G3051'))console.log('Synthetic prompt',JSON.stringify(m));
            assert.equal(packet.temperature,0);
            const input=packet;
            const sig=AbortSignal.any([guard.signal,AbortSignal.timeout(40000)]);
            let stream='';
            const t=Date.now();
            for await(const part of (await provider.run(provider.model,input,sig)).pipeThrough(new TextDecoderStream()))stream+=part;
            assert(stream.includes('data: [DONE]'));
            const answer=stream.split(/\r?\n/).filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6)).choices[0]?.delta?.content??'').join('').trim();
            return {text:answer,ms:Date.now()-t};
        },holdout?12:8,holdout?2053:prose?834:0,prose,true,holdout);
    }
} finally {
    clearInterval(tick);
    app.close();
    await provider?.close();
    console.log('Minimum free MiB',low);
}
