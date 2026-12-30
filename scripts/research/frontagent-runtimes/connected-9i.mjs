// Run inside an isolated Compose stack with pinned media, never against live accounts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';
import {cases, fixture} from './audit-9a.mjs';
import {root} from './bank.mjs';
import {createEmbeddingIndex,openNativeMiniLM,streamWorkspaceHarnessReply} from '../../../packages/agent/dist/control-plane/index.js';
import {composeServices} from '../../../examples/cf-full/src/docker-services.js';

export async function connected(media, onStage=()=>{}, profile='qwen') {
    const stats={checks:0,streamed:0,exact:0,mixed:0,clarified:0,revoked:0,wrongSource:0,denied:0,dispatches:0,interruptions:0,conflicts:0};
    const guard=()=>{
        const available=Math.floor(Number(readFileSync('/proc/meminfo','utf8').match(/MemAvailable:\s+(\d+)/)[1])/1024);
        stats.minAvailableMiB=Math.min(available,stats.minAvailableMiB??Infinity);
        assert(available>2048,'low host memory');
    };
    const {workspaceAI:docker}=composeServices({FRONTAGENT_PROFILE:profile,FRONTBASE_GARAGE_REPLICAS:'0',FRONTBASE_REDIS_REPLICAS:'0',FRONTAGENT_CONTEXT:'4096'});
    const props=await fetch('http://frontagent:8080/props',{redirect:'error',signal:AbortSignal.timeout(5000)}).then(r=>r.json());
    assert.equal(props.default_generation_settings.n_ctx,4096);
    stats.window=4096;
    stats.model=docker.model;
    stats.latency=[];
    stats.misses=[];
    const native=createRequire(new URL('../../../packages/liteparse/package.json',import.meta.url));
    const browser=createRequire(new URL('../../../packages/console/package.json',import.meta.url));
    guard();
    const adapter=await openNativeMiniLM({runtime:native('onnxruntime-node'),Tokenizer:browser('@huggingface/tokenizers').Tokenizer,
        encoder:readFileSync(media+'/model_int8.onnx'),tokenizer:readFileSync(media+'/tokenizer.json'),threads:6});
    const embeddings=createEmbeddingIndex(adapter);
    let app,active,selection,expected,rival,modelCalls=0,authorized=true,conflict=false;
    try {
        const binding={...docker,reviewClock:undefined,async run(model,input,signal){
            const raw=JSON.stringify(input);
            assert(authorized && expected && raw.includes(expected) && !raw.includes(rival));
            assert(!input.tools?.length && !/PRIVATE_MARKER|Obsolete policy|frontbase_session|example\.test|Grove/.test(raw));
            assert.equal(++modelCalls,1);
            stats.dispatches++;
            return docker.run(model,input,signal);
        }};
        const f=app=await fixture({binding,discovery:async({user,destination})=>{
            assert.equal(user,'primary');
            assert.equal(destination,'docker');
            // Cards consult the live assignment owned by the host. Revoke at that authority.
            const recipient=f.recipient;
            recipient.agentGrant.destinations=authorized?['browser','docker','remote']:[];
            const identity=structuredClone(recipient);
            if(conflict)identity.actorGrant.destinations=[];
            return {destination,recipient:identity,skills:[f.skill],embeddings,
                catalog:async()=>f.rows[active].docker.current,onUse:({topic})=>{selection=topic;}};
        }});
        stats.profile=f.digest;
        stats.revision=f.revision;
        assert.equal(f.digest,'e95bb24ad7ff9e098e94f2e22d331d4b50145ca0204b149a21b1efaf6a77c7b7');
        const {auth,ok,send}=f.app;
        await ok('/api/pages/',{name:'Grove',title:'Grove',slug:'grove'},auth);
        const body=q=>({model:binding.model,source:'binding:local-edge',harness:true,
            messages:[{role:'user',content:'PRIVATE_MARKER'},{role:'assistant',content:'Previous'},{role:'user',content:q}]});
        const anon=await send(root+'chat',body('List my pages'),{});
        assert([401,403].includes(anon.status));
        stats.denied++;
        const tag={'x-frontbase-routing-tag':f.registry.routingTag};
        const denied=await send(root+'profile?guidance=1',null,{cookie:await f.app.host.login('secondary'),...tag});
        assert.equal(denied.status,403);
        stats.denied++;
        for(const id of process.env.FB_AUDIT_BANK.split(',').map(Number)){
            assert(Number.isInteger(id)&&id>=26&&id<=35);
            active=id;
            guard();
            const bank=cases(id);
            for(const j of [0,1,2,3,4,5,16,8]){
                const c=bank[j];
                modelCalls=0;
                selection=undefined;
                authorized=j!==8;
                expected=j<4?c.answer:undefined;
                rival=bank[c.index===0?1:0].answer;
                const signal=AbortSignal.timeout(50000);
                onStage({id,j,...stats});
                const start=performance.now();
                const response=await send(root+'chat',body(c.q),auth,'POST',signal);
                if(!authorized){
                    assert.equal(response.status,403,'removed grant');
                    assert.equal(modelCalls,0);
                    assert.equal(selection,undefined);
                    stats.revoked++;
                    continue;
                }
                assert.equal(response.status,200);
                let text='',firstMs;
                await streamWorkspaceHarnessReply(response,signal,value=>{if(value)firstMs??=Math.round(performance.now()-start);text=value;});
                assert.equal(modelCalls,Number(j<4));
                if(selection!==(c.index===undefined?undefined:(c.index?'beta':'alpha')+id)
                    || text.toLowerCase().includes(rival.toLowerCase()))stats.wrongSource++;
                assert.equal(stats.wrongSource,0);
                assert.doesNotMatch(text,/Obsolete policy|PRIVATE_MARKER/);
                if(j<4){
                    assert(text.trim());
                    stats.streamed++;
                    stats.latency.push({firstMs,totalMs:Math.round(performance.now()-start)});
                    if(text.trim().replace(/^Action:\s*/i,'').replace(/\.$/,'').toLowerCase()===c.answer.toLowerCase())stats.exact++;
                    else stats.misses.push({id,j,containsAnswer:text.toLowerCase().includes(c.answer.toLowerCase()),reply:text.slice(0,80)});
                }else if(j===16){
                    assert(text.includes(c.answer)&&text.includes('Grove'));
                    stats.mixed++;
                }else{
                    assert.match(text,/Which topic/);
                    stats.clarified++;
                }
                stats.checks++;
            }
        }
        authorized=true; modelCalls=0;
        conflict=true;
        const conflicting=await send(root+'chat',body(cases(active)[0].q),auth);
        assert.equal(conflicting.status,403,'conflicting grant');
        assert.equal(modelCalls,0);
        stats.conflicts++;
        conflict=false;
        const c=cases(active)[0];
        expected=c.answer; rival=cases(active)[1].answer;
        const stop=new AbortController();
        const response=await send(root+'chat',body(c.q),auth,'POST',stop.signal);
        assert.equal(response.status,200);
        const reader=response.body.getReader();
        while(modelCalls===0)assert(!(await reader.read()).done);
        stop.abort();
        await reader.cancel().catch(()=>{});
        await wait(500);
        assert.equal(modelCalls,1);
        stats.interruptions++;
        guard();
        return stats;
    }finally{await app?.close();embeddings.clear();await adapter.close();}
}
