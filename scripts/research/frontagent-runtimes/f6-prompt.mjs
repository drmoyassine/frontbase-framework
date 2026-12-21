// Change only the first system message on a disposable frozen-profile request.
// No production traffic, models or default prompts are modified.
import assert from 'node:assert/strict';
import {application} from './application.mjs';
import {freeze,root,free} from './bank.mjs';
import {readFileSync} from 'node:fs';
import {banks,score} from './f5-answers.mjs';
import {open} from './provider.mjs';
import {conversationInstructions} from '../frontagent-workspace/legacy-conversation.mjs';
import {WORKSPACE_DEFAULT_PROMPT} from '../../../packages/agent/dist/control-plane/index.js';

const live=process.argv.includes('--docker');
const transfer=process.argv.includes('--transfer');
const prior=readFileSync(new URL('../../../docs/evidence/frontagent-foundation-f5.jsonl',import.meta.url),'utf8')
    .trim().split('\n').map(l=>JSON.parse(l)).filter(r=>r.group==='unknown');
const guard=new AbortController();
const start=free();
let low=start, provider, packet;
if(live)assert(start>3500);
const tick=setInterval(()=>{low=Math.min(low,free());if(low<2250)guard.abort()},250).unref();
const app=await application({model:'qwen3.5-0.8b',hosted:true,contextWindow:4096,async run(_,input){
    assert(!packet);
    packet=structuredClone(input);
    return new Response('data: {"choices":[{"index":0,"delta":{"content":"fixture"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n').body;
}});
try {
    await freeze(app);
    if(live)provider=await open('docker');
    const variants=transfer?['browser']:['server','browser'];
    const totals=Object.fromEntries(variants.map(v=>[v,{n:0,exact:0,reviewed:0,pending:0}]));
    const cases=transfer?banks.unknown.map((_,i)=>i):[0,11,22,33,44,55,66,77,88,99];
    // One per attribute. Alternate the first condition. Keep the original user text.
    for(const [n,i] of cases.entries()){
        guard.signal.throwIfAborted();
        const {question}=banks.unknown[i];
        packet=undefined;
        const reply=await app.send(root+'chat',{source:'binding:local-edge',model:'qwen3.5-0.8b',harness:true,
            messages:[{role:'user',content:question}]},app.auth,'POST',guard.signal);
        assert.equal(reply.status,200);
        assert((await reply.text()).includes('fixture'));
        assert.deepEqual(packet.messages.map(m=>m.role),['system','user']);
        assert.equal(packet.messages[1].content,question);
        assert.equal(packet.temperature,0);
        assert.equal(packet.max_tokens,96);
        assert(!packet.tools?.length);
        if(!live)continue;
        for(const condition of n%2?[...variants].reverse():variants){
            const input=structuredClone(packet);
            input.messages[0].content=condition==='browser'?conversationInstructions('qwen'):WORKSPACE_DEFAULT_PROMPT;
            const sig=AbortSignal.any([guard.signal,AbortSignal.timeout(40000)]);
            let stream='';
            const t=Date.now();
            for await(const part of (await provider.run(provider.model,input,sig)).pipeThrough(new TextDecoderStream()))stream+=part;
            assert(stream.includes('data: [DONE]'));
            const answer=stream.split(/\r?\n/).filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6)).choices[0]?.delta?.content??'').join('').trim();
            const row=totals[condition];
            const match=prior.find(r=>r.i===i && r.text===answer);
            const exact=score(answer,banks.unknown[i]).exact;
            row.n++;
            if(exact)row.exact++;
            if(exact||match?.valid)row.reviewed++;
            if(!exact&&!match)row.pending++;
            console.log(JSON.stringify({i,condition,ms:Date.now()-t,answer}));
        }
    }
    if(live)console.log('Results',JSON.stringify(totals));
} finally {
    clearInterval(tick);
    app.close();
    await provider?.close();
    console.log('Minimum free MiB',low);
}
