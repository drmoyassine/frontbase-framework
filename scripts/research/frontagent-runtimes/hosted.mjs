// Normal sign-in and real workspace APIs. Synthetic data only.
import assert from 'node:assert/strict';
import {hashPassword} from '../../../packages/backend/node_modules/@frontbase/edge-infra/dist/index.js';
import {readInspection,inspectionHeader} from '../../../packages/agent/dist/control-plane/index.js';
import {application,publishVisitor,prompt} from './application.mjs';
import {custom,checkCustom,freeze,qualify,free,root,clean} from './bank.mjs';
import {open} from './provider.mjs';
import {memoryFloor} from './memory-floor.mjs';

const target=process.argv[2],pilot=process.argv.includes('--pilot');
assert(['fixture','docker','remote'].includes(target));
let minimum=free(),made=0,mode='live',revoked=false,visitor=false,app;
const guard=new AbortController();
const tick=setInterval(()=>{minimum=Math.min(minimum,free());if(minimum<memoryFloor(2250))guard.abort();},250);
const fixture={hosted:true,model:'qwen3.5-0.8b',close(){},async run(){
    return new Response('data: {"choices":[{"index":0,"delta":{"content":"fixture"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n').body;
}};
// Observe provider-reported counts only. Preserve bytes, chunk boundaries and aborts.
function observe(stream,usage){
    const decoder=new TextDecoder();
    let tail='';
    return stream.pipeThrough(new TransformStream({
        transform(chunk,controller){
            controller.enqueue(chunk);
            const lines=(tail+(typeof chunk==='string'?chunk:decoder.decode(chunk,{stream:true}))).split('\n');
            tail=lines.pop();
            for(const line of lines){
                if(!line.startsWith('data:'))continue;
                try {
                    const {usage:u,timings,choices}=JSON.parse(line.slice(5));
                    if(process.env.FRONTAGENT_F62||process.env.FRONTAGENT_QUAL||process.env.FB11_DIR)usage.raw=(usage.raw??'')+(choices?.[0]?.delta?.content??'');
                    const total=u?.total_tokens??(timings?.prompt_n+timings?.predicted_n);
                    if(Number.isSafeInteger(total)&&total>0)usage.total=total;
                }catch{} // Non-JSON markers such as [DONE] have no usage.
            }
        },
    }));
}
let usage;
let binding,upstream,packet;
const header='x-frontbase-continuation';
try{
    binding=target==='fixture'?fixture:await open(target);
    const runner={model:binding.model,hosted:binding.hosted,contextWindow:4096,async run(model,input,signal){
        made++;
        upstream=signal;
        if(mode==='custom')packet=input;
        guard.signal.throwIfAborted();
        assert.equal(model,binding.model);
        assert.equal(input.stream,true);
        assert(!/WORKSPACE_ONLY|frontbase_session|workspace-qa|example\.test/.test(JSON.stringify(input)));
        if(visitor){
            assert.equal(input.messages[0].content,prompt);
            assert(!input.tools?.length);
        }
        if(mode==='fail')throw Error('QA_FAULT_NO_LEAK');
        if(mode==='wire')return new Response('data: {"error":{"message":"QA_FAULT_NO_LEAK","type":"unavailable"}}\n\ndata: [DONE]\n\n').body;
        const stream=await binding.run(model,input,signal);
        return usage ? observe(stream,usage) : stream;
    }};
    app=await application(runner);
    const {auth,host,send,ok}=app;
    const w=await freeze(app,process.env.FRONTAGENT_QUAL?(await import('./independent-cases.mjs')).labels:undefined);
    let observeTurn;
    let expected,reads=0;
    const original=host.app.fetch;
    host.app.fetch=async(req,...args)=>{
        if(new URL(req.url).pathname===root+'profile/tool'){
            const op=await req.clone().json();
            if(observeTurn){
                if(!expected||op.name!==expected.name||op.args?.id!==expected.id){
                    observeTurn.invalid=true;
                    observeTurn.wrong=op.name==='pages_get'||op.name==='pages_list';
                }else observeTurn.correct=(observeTurn.correct??0)+1;
            }
            assert.deepEqual({name:op.name,id:op.args?.id},expected,'Unexpected or wrong-source tool');
            assert(!req.headers.has(inspectionHeader));
            reads++;expected=null;
        }
        return original(req,...args);
    };
    const ask=(content,token,cookie=auth.cookie,signal=guard.signal)=>send(root+'chat',{
        source:'binding:local-edge',model:binding.model,harness:true,...(mode==='custom' && {screen:'settings'}),
        messages:[...(mode==='custom' ? [
            {role:'user',content:'Trim this exchange.'},{role:'assistant',content:'Dropped.'},
            {role:'user',content:'We are talking about directions.'},{role:'assistant',content:'Understood.'}
        ] : []),{role:'user',content}]
    },{cookie,[inspectionHeader]:'1',...(token&&{[header]:token})},'POST',signal);
    const turn=async(q,{after,op,id,generate=false,audit}={})=>{
        observeTurn=audit;
        const start=performance.now(),before=made;
        expected=op?{name:op,id}:null;
        if(process.env.FRONTAGENT_F5||process.env.FRONTAGENT_F61||process.env.FRONTAGENT_F62||audit)usage={};
        const res=await ask(q,after?.token);
        let wire='',first;
        for await(const part of res.body.pipeThrough(new TextDecoderStream())){
            wire+=part;
            if(first===undefined && wire.includes('"text-delta"'))first=Math.round(performance.now()-start);
        }
        assert.equal(res.status,200,q+' '+res.status+' '+wire.slice(0,88));
        if(!audit)assert.equal(expected,null,q+' missing read');
        const report=readInspection(res.headers.get(inspectionHeader));
        assert(report,q+' missing report');
        if(process.env.FRONTAGENT_M4)assert.equal(res.headers.get('x-frontbase-workspace-view'),
            report.route==='page-count' && process.env.FRONTAGENT_M4==='views'?'pages.total':null);
        const events=wire.split('\n').filter(s=>s.startsWith('data: {')).map(s=>JSON.parse(s.slice(6)));
        assert(!events.some(e=>e.type==='tool-input-available'),q+' unexpected tool');
        const strict=process.env.FRONTAGENT_F63?.startsWith('64-');
        const blocked=events.find(e=>e.type==='finish' && ['length','error','content-filter'].includes(e.finishReason));
        const incomplete=!events.some(e=>e.type==='finish')||events.some(e=>['abort','error'].includes(e.type))||Boolean(strict&&blocked);
        if(strict&&incomplete){
            // Keep just the phase and elapsed time. No workspace data.
            const reason=blocked?.finishReason??(events.some(e=>e.type==='abort')?'abort':'interrupted');
            console.log('F6.4 hosted stop',JSON.stringify({reason,elapsed:Math.round(performance.now()-start),
                receivedText:first!==undefined,signal:!!upstream?.aborted}));
        }
        if(incomplete && process.env.FRONTAGENT_F5==='full' && generate && made-before===1)
            throw Object.assign(Error('Incomplete generation'),{incomplete:true});
        assert(!incomplete,q+' incomplete turn');
        if(audit){
            observeTurn=null;
            expected=null;
            generate=!!report.passes;
        }
        if(generate==='extract')generate=report.route!=='clarify';
        if(generate==='field')generate=!['inline','missing'].includes(report.route);
        assert.equal(made-before,Number(generate),q+' generation count');
        assert.equal(report.deadline,45000);
        const deltas=events.filter(e=>e.type==='text-delta');
        const token=res.headers.get(header);
        if(token)assert(!wire.includes(token));
        return {route:report.route,report,token,stop:blocked?.finishReason,text:deltas.map(e=>e.delta).join('').trim(),
            tokens:usage?.total,raw:usage?.raw,first,updates:deltas.length,ms:Math.round(performance.now()-start)};
    };
    await qualify(w,turn,pilot?2:20);
    console.log('Reads verified',reads,'calls',made);
    const askPage=async()=>turn('Get a page slug.',{after:await turn('List my pages',{op:'pages_list'})});
    const stale=async(token,cookie,code=409)=>{
        assert(token);const before=made;
        const res=await ask('Option 1',token,cookie);
        assert.equal(res.status,code);
        assert(!res.headers.has(inspectionHeader)&&!res.headers.has(header));
        assert(!(await res.text()).includes(w.pages[0].slug));
        assert.equal(made,before);
    };
    const opened=await askPage();
    await stale(opened.token,await host.login('unrelated'));
    await turn('Option 1',{after:opened,op:'pages_get',id:w.pages[0].id});
    await stale(opened.token);
    const next=await askPage();
    await w.restrict();
    await stale(next.token);
    await w.rollback();
    await stale(next.token);
    const revokedAsk=await askPage();
    const password=crypto.randomUUID()+'Aa1!';
    await host.users('_root').updatePasswordAndInvalidateSessions('primary',await hashPassword(password),new Date().toISOString());
    host.accounts.get('primary').password=password;
    await stale(revokedAsk.token,auth.cookie,401);
    auth.cookie=await host.login('primary');
    revoked=true;
    if(process.env.FRONTAGENT_VERIFY_SETTINGS==='1'){
        await w.publish(custom);
        assert.deepEqual((await w.profile()).profile,custom);
        mode='custom';
        const result=await turn('What does a compass do?',{generate:true});
        checkCustom(result);
        assert.equal(packet.messages[0].content,'Current screen: settings\nAnswer the question briefly.\nUse one short sentence.');
        assert.deepEqual(packet.messages.slice(1).map(m=>m.content),
            ['We are talking about directions.','Understood.','What does a compass do?']);
        assert.equal(packet.temperature,0.2);
        assert.equal(packet.top_p,0.88);
        assert.equal(packet.max_tokens,48);
        assert.deepEqual(packet.stop,['END_OF_RESPONSE']);
        assert(!packet.tools?.length && !('browserThreads' in packet) && !('browserMinP' in packet));
        console.log('PASS published custom revision, block order, one prior turn, Direct and sampler packet',result.updates);
        packet=undefined;
        mode='live';
    }
    await w.direct();
    const direct=await turn('What direction is opposite east?',{generate:true});
    assert.equal(direct.report.mode,'direct');assert.equal(direct.report.passes,1);assert.equal(direct.report.offered,0);
    const start=made;
    const cancel=new AbortController();
    const live=await ask('Write four sentences about a lighthouse by the sea.',null,auth.cookie,
        AbortSignal.any([cancel.signal,guard.signal]));
    assert.equal(live.status,200);
    const reader=live.body.pipeThrough(new TextDecoderStream()).getReader();
    let partial='';
    while(!partial.includes('"type":"text-delta"')){
        const {done,value}=await reader.read();
        assert(!done,'No generated text to cancel');
        partial+=value;
    }
    cancel.abort();
    await reader.cancel().catch(()=>{});
    if(binding.hosted)assert(upstream?.aborted,'Docker signal did not propagate');
    assert.equal(made,start+1);
    console.log('PASS cancelled after a text delta. Docker signal observed',!!upstream?.aborted);
    for(const type of ['fail','wire']){
        mode=type;
        const prior=made;
        const fail=await ask('Describe a cloudy day.');
        const failure=await fail.text();
        assert(fail.status>=500||failure.includes('"type":"error"'),type+' did not fail safely');
        assert(!failure.includes('QA_FAULT_NO_LEAK'));
        assert.equal(made,prior+1);
    }
    mode='live';
    const prior=made;
    const tooLarge=await ask('Describe this document. '+' abcde'.repeat(3900));
    const error=await tooLarge.text();
    assert.equal(tooLarge.status,200);
    assert(error.includes('"type":"error"')&&error.includes('context budget'),'Expected a context refusal, not a transport error');
    assert.equal(made,prior);
    console.log('PASS oversized input blocked before generation',tooLarge.status);
    await w.rollback();
    assert.equal((await turn('Calculate 48 plus 7')).text,'55');
    console.log('PASS consumed and foreign continuation, revocation, login, policy change, rollback, Direct and provider failure');
    if(process.env.FB11_DIR){
        console.log('FB11 server measurements',JSON.stringify(binding.measurement?.()));
    }else if(binding.hosted){
        visitor=true;
        const {endpoint}=await publishVisitor(app,'docker');
        const messages=[{role:'user',content:'What does a compass do?'}];
        const before=made;
        for(const extra of [{system:'fake'},{tools:['pages_list']},{loop:{mode:'tools'}}])
            assert.equal((await send(endpoint,{messages,...extra})).status,400);
        assert.equal(before,made);
        mode='fail';
        const failed=await send(endpoint,{messages});
        assert.equal(failed.status,503);
        assert(!(await failed.text()).includes('QA_FAULT_NO_LEAK'));
        assert.equal(made,before+1);
        mode='live';
        const res=await send(endpoint,{messages});
        assert.equal(res.status,200);
        const wire=await res.text();
        const tokens=wire.split('\n').filter(s=>s.startsWith('data: {')).map(s=>JSON.parse(s.slice(6)).choices[0].delta.content).filter(Boolean);
        assert.equal(made,before+2);
        assert(wire.includes('[DONE]')&&tokens.length);
        console.log('Visitor stream',tokens.length,clean(tokens.join('')).slice(0,150));
        if(target!=='fixture')assert(tokens.length>1&&/north|direction|navigat/i.test(tokens.join('')));
    }else{
        const before=made;
        const {endpoint}=await publishVisitor(app,'docker',undefined,false,true);
        const hidden=await send(endpoint,{messages:[{role:'user',content:'Hello'}]});
        console.log('Remote only. Unavailable Docker visitor GET 404, POST',hidden.status);
        assert([401,403,404,405].includes(hidden.status));
        assert(!hidden.headers.has(inspectionHeader));
        assert(!/WORKSPACE_ONLY|Public assistant/.test(await hidden.text()));
        assert.equal(before,made);
    }
    assert(revoked);
    guard.signal.throwIfAborted();
    console.log('PASS',target,'minimum free MiB',minimum);
}finally{
    clearInterval(tick);
    try{app?.close();}finally{await binding?.close();}
}
