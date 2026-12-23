// Sprint 3E. Exercise the production session, browser router and OPFS loader.
// The lab's model paths, deadlines and counters are never exported to an app.
import {Wllama,ModelManager} from '../../../packages/console/wllama/index.mjs';
import {WllamaSession} from '../../../packages/console/src/components/agent/wllamaSession';
import {browserRoute} from '../../../packages/console/src/components/agent/workspaceDialogue';
import {browserModels} from '../../../packages/agent/dist/browser-models.js';

import {localQueue} from './queue.mjs';
const manager=new ModelManager({allowOffline:true});
const urls=Object.fromEntries(browserModels.map(m=>[m.id,location.origin+m.path]));
urls.horizon=location.origin+'/lab/horizon.gguf';
const bytes=Object.fromEntries(browserModels.map(m=>[m.id,m.bytes]));
bytes.horizon=532517120;
const live=new Set();
let peak=0,loads=0,exits=0,active,session=new WllamaSession();
const clock=()=>Math.round(performance.now());
const proto=Wllama.prototype;
const load=proto.loadModel, exit=proto.exit, generate=proto.createChatCompletion;
proto.loadModel=async function(...args){
    if(live.size)throw Error('Overlapping generators');
    live.add(this);loads++;peak=Math.max(peak,live.size);
    active.onLoad();
    if(active.id==='horizon')args[1]={...args[1],reasoning_budget_tokens:512};
    return load.apply(this,args);
};
proto.exit=async function(...args){
    const start=clock();
    await exit.apply(this,args);
    if(live.delete(this))exits++;
    if(active)active.exitMs+=clock()-start;
};
proto.createChatCompletion=async function(params){
    const emit=params.onData;
    return generate.call(this,{...params,
        ...(params.chat_template_kwargs?.enable_thinking?{seed:37,temperature:0.6,top_k:20,top_p:0.95,presence_penalty:1.5,reasoning_budget_tokens:512}:{}),
        onData:chunk=>{
        const delta=chunk.choices?.[0]?.delta;
        if(delta?.reasoning_content)active.reason++;
        if(chunk.choices?.[0]?.finish_reason)active.stop=chunk.choices[0].finish_reason;
        emit(chunk);
    }});
};
const state=()=>({peak,live:live.size,loads,exits});
async function prepare(id){
    const start=clock();
    const model=await manager.getModelOrDownload({url:urls[id]},{connections:1});
    if(model.size!==bytes[id])throw Error('Unexpected model size');
    return clock()-start;
}
async function ready(id){
    return (await manager.getModels()).some(m=>m.url===urls[id]&&m.size===bytes[id]);
}
const chats=new Map();
async function read({registry,chat,q}){
    const context=chats.get(chat)??{chat};
    chats.set(chat,context);
    const response=await browserRoute(registry,context,q,AbortSignal.timeout(8000),()=>{});
    return {kind:response?.kind,text:response?.text,reason:response?.reason,cursor:!!context.cursor};
}
// Guard the gap between preflight and open too. Only explicit preparation can fetch.
const get=ModelManager.prototype.getModelOrDownload;
let cacheOnly=false;
ModelManager.prototype.getModelOrDownload=async function(spec,...args){
    if(!cacheOnly||this===manager)return get.call(this,spec,...args);
    const m=(await this.getModels()).find(m=>m.url===spec.url&&!m.mmprojUrl&&!m.draftUrl&&!m.loraUrls?.length&&m.size===bytes[active.id]);
    if(!m)throw new Error('Offline model changed');
    return m;
};
async function drop(){
    const previous=session;
    session=new WllamaSession();
    await previous.close();
}
async function execute({id,q,history=[],chat='A',think=false,row},job){
    active=row;
    job.loading(true);
    const result=await session.run({
        url:urls[id],context:4096,threads:6,conversationId:chat,thinking:think,
        signal:job.signal,messages:[...history,{role:'user',content:q}],maxTokens:think?1024:32,
        status(text){
            if(text.startsWith('Reading prompt')){
                job.loading(false);
                row.readyMs=clock()-row.start;
            }
        },
        render:job.emit
    });
    row.context=result.context;row.threads=result.threads;row.warm=result.warm;
    row.tokens=result.timings?.predicted_n;
    if(row.stop!=='stop'||!result.text.trim()||/<\/?think>/i.test(result.text))return {status:'incomplete'};
    return {status:'ok',text:result.text.trim()};
}
const queue=localQueue({ready,execute,drop});
async function run({id,q,history=[],chat='A',cancel,baseline=false,think=false,queued=false}){
    const start=clock(),control=new AbortController(),signal=AbortSignal.any([control.signal,AbortSignal.timeout(90000)]);
    const before=loads;
    let timer,abortTime;
    const stop=()=>{abortTime=clock();control.abort();};
    const row={id,start,reason:0,exitMs:0,updates:0,late:0,onLoad(){
        if(cancel==='load')timer=setTimeout(stop,15);
    }};
    try{
        cacheOnly=!baseline;
        const owner={signal,current:()=>!signal.aborted,emit(){
            if(signal.aborted){row.late++;return;}
            row.firstMs??=clock()-start;
            row.updates++;
            if(cancel==='stream'&&row.updates===2)stop();
        }};
        const request={id,q,history,chat,think,row};
        if(baseline){
            Object.assign(row,await execute(request,{signal,emit:owner.emit,loading(){}}));
        }else{
            const reply=queue.submit(request,owner);
            if(queued){
                const other=new AbortController();
                const skipped=queue.submit({id:id==='horizon'?'nano':'horizon'},{
                    signal:other.signal,current:()=>true,emit(){throw Error('Canceled queue emitted');}
                }).then(()=>'ran',e=>e.name);
                other.abort();
                row.queued=await skipped;
            }
            Object.assign(row,await reply);
        }
    }catch(error){
        row.status=control.signal.aborted?'aborted':'failed';
        if(row.status==='failed')row.error=error.name;
    }finally{
        clearTimeout(timer);
        delete row.onLoad;delete row.start;
        Object.assign(row,state(),{ms:clock()-start,started:loads-before});
        if(abortTime)row.abortMs=clock()-abortTime;
        active=null;
    }
    return row;
}
window.lab={prepare,ready,state,run,read,async close(){await queue.close();return state();}};
