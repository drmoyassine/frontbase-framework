// Sign in and publish inside a disposable workspace. Only synthetic labels
// are sent to the target. Do not log credentials or provider output.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {freemem} from 'node:os';
import {open} from './provider.mjs';
import {memoryFloor} from './memory-floor.mjs';
import {application} from './application.mjs';

const target=process.argv[2],n=process.argv.includes('--pilot')?2:20;
assert(['docker','remote'].includes(target));
const root='/api/edge-workspace-models/';
let floor=Infinity,provider,app,expected,sends=0,wrong=0;
const abort=new AbortController();
function check(){
    floor=Math.min(floor,Math.floor(freemem()/1048576));
    if(floor<memoryFloor(2250))abort.abort();
}
check();
assert(floor>4000);
const tick=setInterval(check,250);
try{
    provider=await open(target);
    const pair={source:'binding:local-edge',model:provider.model};
    const missing={source:'account:removed',model:'unavailable'};
    app=await application({model:provider.model,hosted:provider.hosted,contextWindow:4096,async run(model,input,signal){
        sends++;
        if(model!==pair.model || input.messages.length!==2 || input.messages[1].content!==expected ||
            input.tools?.length || /PRIVATE|frontbase_session|workspace-qa|example\.test/.test(JSON.stringify(input))){
            wrong++;throw Error('Wrong transfer');
        }
        abort.signal.throwIfAborted();
        return provider.run(model,input,signal?AbortSignal.any([signal,abort.signal]):abort.signal);
    }});
    const {ok,auth,send}=app;
    const profile={name:'Routing QA',systemPrompt:'Reply with just the requested word. No punctuation.',tools:[],skills:[],
        context:{budget:4096,saveChats:true},generation:{temperature:0,topP:null,maxOutputTokens:32},
        loop:{mode:'direct',browserThreads:6,handoff:'ask',fallbackModels:[pair],recoveryModels:[missing,pair]}};
    await ok(root+'profile',profile,auth,'PUT');
    const {routingTag:tag}=await ok(root+'profile',null,auth);
    assert(tag);
    const post=body=>ok(root+'chat',body,{...auth,'x-frontbase-routing-tag':tag});
    const read=()=>post({hybrid:'status'});
    const words='Blue Amber Red Silver Gold White Black Green Pink Brown Orange Purple Yellow Gray Violet Lime Coral Indigo Azure Rose'.split(' ');
    for(const mode of ['handoff','recovery']){
        let exact=0;
        const times=[];
        for(let i=0;i<n;i++){
            abort.signal.throwIfAborted();
            const word=words[mode==='handoff'?i:words.length-i-1];
            expected='Repeat only this word: '+word;
            const before=sends,started=Date.now();
            const cmd={hybrid:'start',mode,tag,id:crypto.randomUUID(),after:(await read()).after,
                targets:mode==='handoff'?[pair]:[missing,pair],text:expected};
            const denied=await send(root+'chat',{...cmd,targets:[missing],text:'PRIVATE'},auth);
            assert.equal(denied.status,403);
            await post(cmd);
            let {run}=await post(cmd);
            while(run.state==='running' && Date.now()-started<60000){
                abort.signal.throwIfAborted();
                await wait(130);
                ({run}=await read());
            }
            assert.equal(run.state,'completed',target+' '+mode+' '+i+' '+run.state+' sends '+(sends-before));
            assert.deepEqual(run.destination,pair);
            assert.equal(run.attempt,mode==='handoff'?1:2);
            assert.equal(run.id,cmd.id);
            const again=await post(cmd);
            assert.deepEqual(again.run,run);
            assert.equal(sends-before,1);
            assert.equal(wrong,0);
            exact+=Number(run.reply.trim().toLowerCase()===word.toLowerCase());
            times.push(Date.now()-started);
            if((i+1)%5===0)console.log(target,mode,i+1,exact);
        }
        times.sort((a,b)=>a-b);
        console.log('PASS',JSON.stringify({target,mode,n,exact,wrong,sends,medianMs:(times[n/2-1]+times[n/2])/2,floor}));
    }
    const last=(await read()).run;
    assert.equal((await post({hybrid:'clear',id:last.id})).run,null);
}finally{
    clearInterval(tick);
    app?.close();
    await provider?.close();
    console.log('Minimum sampled free MiB',floor);
}
