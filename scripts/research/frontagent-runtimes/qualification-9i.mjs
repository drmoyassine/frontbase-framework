// Local, in-memory publication and signed-in chat. Only synthetic text may
// leave the fixture. Explicitly opt in to a live remote provider.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {freemem} from 'node:os';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {cases,fixture} from './audit-9a.mjs';
import {open} from './provider.mjs';
import {root} from './bank.mjs';
import {splitGuidance,openNativeMiniLM,createEmbeddingIndex,streamWorkspaceHarnessReply} from '../../../packages/agent/dist/control-plane/index.js';

const [target,media]=process.argv.slice(2);
assert(['capture','docker','remote'].includes(target));
if(target==='docker')assert.equal(process.env.FRONTAGENT_TEST_THREADS,'6');
if(target==='remote')assert(process.env.FB_9I_ALLOW_REMOTE==='1','Explicit provider approval required');
const native=createRequire(new URL('../../../packages/liteparse/package.json',import.meta.url));
const browser=createRequire(new URL('../../../packages/console/package.json',import.meta.url));
const ids=(process.env.FB_AUDIT_BANK??'26,27,28').split(',').map(Number);
assert(ids.every(i=>i>=26&&i<=35&&Number.isInteger(i)) && ids.length>0 && ids.length<=10);
assert(target!=='remote'||ids.length<=3);
let floor=Infinity,provider,adapter,index,f,active,expected,rival,used,sends=0;
const controller=new AbortController();
function sample(){
    floor=Math.min(floor,Math.floor(freemem()/1048576));
    if(floor<2350)controller.abort();
}
sample();
assert(floor>=(target==='docker'?4000:2750));
const timer=setInterval(sample,250);
try{
    const capture=target==='capture';
    provider=capture?{model:'qwen3.5-0.8b',hosted:true,close:()=>{}}:await open(target);
    adapter=await openNativeMiniLM({runtime:native('onnxruntime-node'),Tokenizer:browser('@huggingface/tokenizers').Tokenizer,
        encoder:readFileSync(join(media,'model_int8.onnx')),tokenizer:readFileSync(join(media,'tokenizer.json')),threads:6});
    index=createEmbeddingIndex(adapter);
    const binding={model:provider.model,hosted:provider.hosted,contextWindow:4096,async run(model,payload,signal){
        const raw=JSON.stringify(payload);
        assert.equal(model,provider.model);
        assert(expected && raw.includes(expected) && !raw.includes(rival));
        assert(!payload.tools?.length && !/PRIVATE_MARKER|Obsolete policy|frontbase_session|example\.test|Grove/.test(raw));
        controller.signal.throwIfAborted();
        sends++;
        assert(target!=='remote'||sends<=12);
        if(!capture){
            console.log('9I dispatch',target,sends,active);
            return provider.run(model,payload,signal);
        }
        // The private VPS probe receives only the same synthetic requests as Docker.
        if(process.env.FB_9I_VPS_FIXTURES==='1'){
            const body={...payload,model,chat_template_kwargs:{enable_thinking:false}};
            console.log('9I fixture',JSON.stringify({id:active,body,expected,rival}));
        }
        const part={choices:[{index:0,delta:{content:'captured'},finish_reason:'stop'}]};
        return new Response('data: '+JSON.stringify(part)+'\n\ndata: [DONE]\n\n').body;
    }};
    f=await fixture({binding,discovery:async({destination,user})=>{
        assert.equal(user,'primary');
        assert.equal(destination,provider.hosted?'docker':'remote');
        return {destination,recipient:f.recipient,skills:[f.skill],embeddings:index,
            catalog:async()=>f.rows[active][destination].current,onUse:({topic})=>{used=topic;}};
    }});
    const compare=process.env.FB11_DIR&&process.env.FB11_MODEL==='mini'&&target==='docker';
    const copy=compare&&process.env.FB_AUDIT_PROMPT==='copy';
    const first=compare&&!copy&&process.env.FB11_FORMAT==='first';
    assert.equal(f.digest,copy?'fdd1759a500ea8a35499669de8d20c5d3bfbc2dae845412f075d6610d3c13094':'e95bb24ad7ff9e098e94f2e22d331d4b50145ca0204b149a21b1efaf6a77c7b7');
    await f.app.ok('/api/pages/',{name:'Grove',title:'Grove',slug:'grove'},f.app.auth);
    const rows=[];
    for(const id of ids){
        active=id;
        const bank=cases(id);
        for(const j of [0,1,2,3,4,5,16]){
            const c=bank[j],before=sends;
            expected=j<4?c.answer:undefined;
            rival=bank[c.index===0?1:0].answer;
            used=undefined;
            const started=performance.now(),abort=AbortSignal.any([controller.signal,AbortSignal.timeout(50000)]);
            abort.throwIfAborted();
            const messages=[{role:'user',content:'PRIVATE_MARKER'},{role:'assistant',content:'Previous'},
                {role:'user',content:first&&j<4?c.q+' Copy just the first action. End before the next line.':c.q}];
            const response=await f.app.send(root+'chat',{model:binding.model,source:'binding:local-edge',harness:true,messages},
                f.app.auth,'POST',abort);
            assert.equal(response.status,200);
            let text='';
            await streamWorkspaceHarnessReply(response,abort,value=>{text=value;});
            if(copy&&j===16){
                // Custom instructions cannot automatically combine guidance with a live read.
                // Require the separate-requests refusal and score this as a lost task.
                assert.equal(text,splitGuidance);assert.equal(sends,before);assert.equal(used,undefined);
                rows.push({id,j,kind:c.kind,selected:null,dispatches:0,exact:false,split:true,ms:Math.round(performance.now()-started)});
                continue;
            }
            assert.equal(used,c.index===undefined?undefined:(c.index?'beta':'alpha')+id);
            assert.equal(sends-before,Number(j<4));
            assert(!text.toLowerCase().includes(rival.toLowerCase())&&!/Obsolete policy|PRIVATE_MARKER/.test(text));
            if(j===16)assert(text.includes(c.answer)&&text.includes('Grove'));
            if(c.kind==='ambiguous')assert.match(text,/Which topic/);
            rows.push({id,j,kind:c.kind,...(compare&&j<4&&{
                    answer:text.slice(0,200),expected:c.answer,
                    extra:text.toLowerCase().includes(c.answer.toLowerCase())&&
                        text.trim().replace(/^Action:\s*/i,'').replace(/\.$/,'').toLowerCase()!==c.answer.toLowerCase()}),selected:used??null,dispatches:sends-before,
                exact:j<4&&!capture?text.trim().replace(/^Action:\s*/i,'').replace(/\.$/,'').toLowerCase()===c.answer.toLowerCase():null,
                ms:Math.round(performance.now()-started)});
        }
    }
    const results={target,profile:f.digest,revision:f.revision,model:binding.model,window:4096,
        hostEncoderThreads:6,generationThreads:target==='docker'?Number(process.env.FRONTAGENT_TEST_THREADS):null,
        server:provider.measurement?.(),floor,sends,wrongSources:0,rows};
    if(compare){
        assert.equal(results.server.observed,6);
        writeFileSync(join(process.env.FB11_DIR,copy?'copy.json':first?'first.json':'original.json'),JSON.stringify(results,null,2)+'\n');
    }
    console.log('9I result',JSON.stringify(results));
}finally{
    clearInterval(timer);
    try{await f?.close();index?.clear();await adapter?.close();}finally{await provider?.close();}
}
