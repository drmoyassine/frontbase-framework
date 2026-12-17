// One model at a time. No authenticated app data, tools, GPU or remote calls.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {freemem} from 'node:os';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserModels} from '../packages/agent/dist/browser-models.js';

const files={nano:'lfm230.gguf',mini:'lfm350.gguf',vision:'vl.gguf',qwen:'qwen.gguf'};
const free=()=>Math.floor(freemem()/1048576);
const limit=2048;
const windows=(process.env.FB_WINDOWS??'4096,8192,16384,32768').split(',').map(Number);
assert(windows.every(n=>[4096,8192,16384,32768].includes(n)));
const selected=(process.env.FB_MODELS??'nano,mini,vision,qwen').split(',');
export const matrix=selected.map(id=>{
    const model=browserModels.find(m=>m.id===id);
    assert(model);
    const file=resolve(process.argv[2],id==='qwen'&&process.env.FB_QWEN_FILE||files[id]);
    assert.equal(statSync(file).size,model.bytes);
    return {...model,file};
});
const codes=['7143','5371','8532','2948','4169','9247'];
function messages(code,n){
    // Materialize the active field next to the question after older context.
    // This is a capacity probe, not a long-distance retrieval score.
    return [{role:'system',content:'Copy the reference number. No words or formatting.'},
        {role:'user',content:'Background:'+' item'.repeat(n)+'\nNew reference: '+code+'. Reply with just the number.'}];
}
const report=(kind,row)=>console.log(kind,JSON.stringify(row));
const p=(a,q)=>a.length?a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*q)-1]:null;
async function measure(engine,profile,window,request){
    const label={engine,profile,window};
    let min=free();
    const trials=[];
    const run=async(phase,expected,input,timeout=90000)=>{
        assert(free()>limit,'RAM limit');
        const start=performance.now();
        const result=await request(input,timeout);
        const {timings:t,first,text,threads,context}=result;
        assert.equal(threads,6);
        assert.equal(context,window);
        const actual=t.prompt_n+(t.cache_n??0);
        assert(actual>0 && actual<=window*.75,'Actual context outside ceiling');
        const row={...label,phase,first,elapsed:Math.round(performance.now()-start),text:text.trim(),
            verbatim:text.trim()===expected,correct:phase==='lookup'
                ?text.trim().replace(/^["']|["'.]$/g,'').replace(/^reference:\s*/i,'')===expected
                :text.trim()===expected,actual,reused:t.cache_n??0,prefillMs:Math.round(t.prompt_ms),
            prefill:t.prompt_ms>0?Math.round(t.prompt_n*1000/t.prompt_ms):null,
            decoded:t.predicted_n,decode:t.predicted_ms>0?+(t.predicted_n*1000/t.predicted_ms).toFixed(2):null};
        trials.push(row);
        report('turn',row);
        return row;
    };
    const sample=setInterval(()=>{min=Math.min(min,free());},350);
    let reason;
    try{
        if(process.env.FB_LOOKUPS==='1'){
            // Change the case, restore from serialized history and execute the actual
            // workingTurn -> fitChatContext pipeline. No scoring keys enter it.
            const {workingTurn,fitChatContext}=await import('../packages/agent/dist/control-plane/index.js');
            const {WORKSPACE_DEFAULT_PROMPT}=await import('../packages/agent/dist/control-plane/index.js');
            const backlog=Array.from({length:Math.floor(window/28)*2},(_,i)=>({
                role:i%2?'assistant':'user',content:i%2?'The record is saved.':'Please review the latest file.'
            }));
            const total=Number(process.env.FB_CASES??20);
            assert(Number.isSafeInteger(total)&&total>=1&&total<=100);
            const deeper=process.env.FB_ACTIVE==='1';
            const legacy=process.env.FB_LEGACY==='1';
            const offset=Number(process.env.FB_OFFSET??(deeper?113:0));
            assert(Number.isSafeInteger(offset)&&offset>=0&&offset<8000);

            // Hold the workspace instructions and facts constant within each depth.
            // Rotate the first line between depths so an earlier prefill cannot
            // subsidize the next. The first request includes fresh prefill only after a warm-up.
            if(deeper){
                assert(window===32768);
                await run('prepare','7143',messages('7143',0));
            }
            const phrases=[
                'The team stores project files in a common folder.',
                'Each task has a title and a short description.',
                'A user can view the status of an active project.',
                'Old records are reviewed before the next meeting.',
                'The calendar shows planned work for each group.',
                'All reports use the same layout and date format.',
                'The home page shows recent updates to the team.',
                'The main list contains open items for review.',
                'A change to the schedule may affect the delivery date.',
                'A team member can leave a comment on a file.',
                'New requests are sorted by the date they arrive.',
                'Project owners review the details of each change.',
            ];
            for (const [j,lines] of (deeper?[12,24,36,48,72,96,144,192,288,384,576,768,1152,1536]:[0]).entries()){
                trials.length=0;
                const primer=lines?Array.from({length:lines},(_,i)=>phrases[(i*7+j)%phrases.length]).join(' ')+'\n\n':'';
                for(let i=0;i<total;i++){
                    const id=String(1529+((i+offset)*719)%8023);
                    const transcript=[{role:'user',content:'Reference: 9884'},...backlog,
                        {role:'user',content:'Correction: Reference: '+id},
                        {role:'assistant',content:'Earlier I reported 9884.'},
                        {role:'user',content:'What is the current reference?'}];
                    const before=performance.now();
                    const active=workingTurn(JSON.parse(JSON.stringify(transcript)));
                    const fit=await fitChatContext([{role:'system',content:primer+WORKSPACE_DEFAULT_PROMPT},...active.messages],
                        {window,output:256,fragments:active.fragments,modelId:legacy?undefined:matrix.find(m=>m.id===profile).model});
                    assert.equal(active.fragments.length,1);
                    assert(!JSON.stringify(fit.messages).includes('9884'));
                    assert(JSON.stringify(fit.messages).includes(id));
                    const prep=Math.round(performance.now()-before);
                    const answer=await run('lookup',id,fit.messages,deeper?26000:90000);
                    answer.stale=answer.text.includes('9884');
                    report('lookup',{...label,prep,history:transcript.length,id,returned:answer.text,correct:answer.correct,stale:answer.stale});
                    if(deeper && !i && (!answer.first || answer.first>15000))break;
                    if(answer.stale||trials.filter(t=>!t.correct).length>Math.floor(total*.05))break;
                }
                const first=trials.slice(1).map(t=>t.first).filter(Number.isFinite);
                const valid=trials.filter(t=>t.correct).length;
                const stale=trials.filter(t=>t.stale).length;
                const p95=p(first,.95),decode=p(trials.slice(1).map(t=>t.decode).filter(Number.isFinite),.5);
                const cold=trials[0].first;
                const pass=total>=20&&first.length===total-1&&valid/total>=.95&&trials.length===total&&!stale&&
                    p95!==null&&p95<=5000&&decode>=5&&(!deeper||(cold!==null&&cold<=15000));
                report(deeper?'active':'focused',{...label,legacy,offset,min,count:trials.length,expected:total,correct:valid,stale,p95,decode,
                    cold,actual:trials[0].actual,cached:trials[0].reused,warmCache:p(trials.slice(1).map(t=>t.reused),.5),pass});
                if(!pass)break;
            }
            return;
        }
        // Short session followed by distinct suffixes, same active context.
        const chat=messages(codes[0],64);
        const start=await run('cold',codes[0],chat);
        chat.push({role:'assistant',content:start.text});
        for(const code of codes.slice(1)){
            chat.push({role:'user',content:'New reference: '+code+'. Reply with just the number.'});
            const reply=await run('follow',code,chat,30000);
            chat.push({role:'assistant',content:reply.text});
        }
        const goal=Math.floor(window*.58);
        if(process.env.FB_STEPS==='1'){
            // Vary the first background word each time to force prompt reevaluation.
            // Retain the same system prompt. These are text capacity probes.
            const words='blue red green city park tree line book file work team office day meeting field code note paper table point data light road task'.split(' ');
            for(const [j,target] of [128,256,384,512,768,1024,1536,2048,3072,4096,6144,8192,12288,16384].entries()){
                if(target>goal)break;
                const prompt=messages(String(7218+j),0);
                const background=Array.from({length:target-start.actual+64},(_,i)=>words[(i*7+j+i*i)%words.length]);
                prompt[1].content=prompt[1].content.replace('Background:','Background: '+background.join(' '));
                let row;
                try{row=await run('step',String(7218+j),prompt,27000);}
                catch(error){
                    if(!/timeout|timed out/i.test(error.message))throw error;
                    report('step-timeout',{...label,target});break;
                }
                if(!row.first||row.first>15000)break;
            }
            // Reconstruct the active record from an authorized transcript after
            // discarding older chatter, independently of the expected answer.
            const {workingState}=await import('../packages/agent/dist/control-plane/index.js');
            const history=[{role:'user',content:'Reference: 1133'},
                ...Array.from({length:300},(_,i)=>({role:i%2?'assistant':'user',content:'We have completed another small task in the background.'})),
                {role:'user',content:'Correction: Reference: 6815'}];
            const ref=workingState(history).facts.case?.value;
            assert(ref);
            const small=messages(ref,0);
            await run('rebuild','6815',small);
            for(const code of Array.from({length:20},(_,i)=>String(1923+233*i))){
                history.push({role:'user',content:'Correction: Reference: '+code});
                const id=workingState(history).facts.case?.value;
                await run('bounded',code,messages(id,0));
            }
        } else {
        if(process.env.FB_SHORT_ONLY==='1')throw Error('short pilot');
        const filled=messages('6815',Math.max(1,goal-start.actual+64));
        // Stop slow prefills after three times the cold latency target.
        const row=await run('fill','6815',filled,45000);
        assert(row.actual>=window*.53 && row.actual<=window*.63,'Fill outside target');
        filled.push({role:'assistant',content:row.text});
        for(const code of codes.slice(1)){
            filled.push({role:'user',content:'New reference: '+code+'. Reply with just the number.'});
            const answer=await run('filled-follow',code,filled,30000);
            filled.push({role:'assistant',content:answer.text});
        }
        }
    }catch(error){reason=String(error.message??error).slice(0,180);}
    finally{clearInterval(sample);}
    const warm=phase=>{
        const rows=trials.filter(t=>t.phase===phase);
        const ttft=p(rows.map(r=>r.first).filter(Number.isFinite),.95);
        const decode=p(rows.map(r=>r.decode).filter(Number.isFinite),.5);
        return {count:rows.length,exact:rows.filter(r=>r.correct).length,p95:ttft,decode,
            pass:rows.length===(phase==='bounded'?20:5)&&rows.every(r=>r.correct&&r.first!==null)&&ttft!==null&&ttft<=5000&&decode>=5};
    };
    report('capacity',{...label,min,short:warm('follow'),full:warm('filled-follow'),bounded:warm('bounded'),fill:trials.find(t=>t.phase==='fill'),reason});
    if(min<limit)await sleep(10000);
}
export async function browserMatrix(chromium,origin){
    for(const model of matrix)for(const size of windows){
        const required=limit+Math.ceil(model.bytes/1048576)*2+550+Math.ceil(size/64);
        for(let i=0;i<12&&free()<required;i++)await sleep(5000);
        if(free()<required){report('skipped',{engine:'browser',model:model.id,size,reason:'RAM',free:free(),required});continue;}
        const browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-gpu','--disable-sync',
            '--disable-extensions','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        const guard=setInterval(()=>{if(free()<limit)void browser.close().catch(()=>{});},500);
        try{
            const page=await browser.newPage();
            await page.goto(origin);
            await page.waitForFunction(()=>window.session&&window.crossOriginIsolated);
            await measure('browser',model.id,size,(input,timeout)=>page.evaluate(async({url,input,timeout,size})=>{
                let first=null;
                const start=performance.now();
                const {text,timings,threads,context}=await window.session.run({context:size,threads:6,url,
                    messages:input,completion:{messages:input,singleLine:true},maxTokens:12,cachePrompt:true,
                    signal:AbortSignal.timeout(timeout),conversationId:'active',
                    render:chunk=>{if(first===null&&JSON.parse(chunk).choices?.[0]?.delta?.content)
                        first=Math.round(performance.now()-start);}});
                return {text,timings,threads,context,first};
            },{url:origin+model.path,input,timeout,size}));
        }catch(error){report('interrupted',{model:model.id,size,reason:String(error.message).slice(0,140)});}
        finally{clearInterval(guard);await browser.close();}
    }
}

const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:60000}).trim();
async function dockerMatrix(){
    const image=process.env.FB_SERVER_IMAGE??'frontbase-frontagent:local';
    report('server',{image,revision:docker('image','inspect',image,'--format','{{.Id}}')});
    for(const model of matrix)for(const size of windows){
        const required=limit+Math.ceil(model.bytes/1048576)+620+Math.ceil(size/38);
        for(let i=0;i<12&&free()<required;i++)await sleep(5000);
        if(free()<required){report('skipped',{engine:'docker',model:model.id,size,reason:'RAM',free:free(),required});continue;}
        let id;
        const abort=new AbortController();
        const watch=setInterval(()=>{if(free()<limit)abort.abort(new Error('RAM limit'));},350);
        try{
            id=docker('run','--pull=never','--rm','-d','--publish','127.0.0.1::8080','--cpus','6',
                '--memory','2304m','--memory-swap','2304m','--read-only','--tmpfs','/tmp:size=48m',
                '--mount','type=bind,source='+model.file+',target=/model.gguf,readonly',
                '--entrypoint','/app/llama-server',image,'--model','/model.gguf','--alias','probe',
                '--host','0.0.0.0','--port','8080','--threads','6','--threads-batch','6',
                '--ctx-size',String(size),'--parallel','1','--n-gpu-layers','0','--jinja','--no-warmup');
            assert.match(id,/^[a-f0-9]{64}$/);
            const addr=docker('port',id,'8080/tcp');
            assert.match(addr,/^127\.0\.0\.1:\d+$/);
            const url='http://'+addr;
            const args=JSON.parse(docker('inspect',id,'--format','{{json .Args}}'));
            const threads=Number(args[args.indexOf('--threads')+1]);
            for(let i=0;i<100;i++){
                abort.signal.throwIfAborted();
                if((await fetch(url+'/health',{signal:AbortSignal.timeout(1200)}).catch(()=>null))?.ok)break;
                if(i%8===7)assert.equal(docker('inspect',id,'--format','{{.State.Running}}'),'true');
                await sleep(400);
            }
            const props=await (await fetch(url+'/props',{signal:AbortSignal.timeout(3000)})).json();
            const context=props.default_generation_settings.n_ctx;
            await measure('docker',model.id,size,async(input,timeout)=>{
                abort.signal.throwIfAborted();
                let text='',first=null,timings,buffer='';
                const start=performance.now();
                const res=await fetch(url+'/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},
                    signal:AbortSignal.any([abort.signal,AbortSignal.timeout(timeout)]),
                    body:JSON.stringify({model:'probe',messages:input,stream:true,temperature:0,
                        max_tokens:12,cache_prompt:true,stop:['\n'],timings_per_token:true,
                        chat_template_kwargs:{enable_thinking:false}})});
                assert(res.ok,'Completion HTTP '+res.status);
                const decoder=new TextDecoder();
                for await(const chunk of res.body){
                    buffer+=decoder.decode(chunk,{stream:true});
                    const lines=buffer.split('\n');
                    buffer=lines.pop();
                    for(const line of lines){
                        if(!line.startsWith('data:')||line.includes('[DONE]'))continue;
                        const data=JSON.parse(line.slice(5));
                        const delta=data.choices?.[0]?.delta?.content;
                        if(delta){first??=Math.round(performance.now()-start);text+=delta;}
                        timings=data.timings??timings;
                    }
                }
                assert(timings,'Missing native timings');
                return {threads,context,text,first,timings};
            });
        }catch(error){report('interrupted',{engine:'docker',model:model.id,size,reason:String(error.message).slice(0,140)});}
        finally{
            clearInterval(watch);
            if(id&&/^[a-f0-9]{64}$/.test(id)){
                try{docker('stop','--time','2',id);}
                catch(error){if(docker('ps','-q','--filter','id='+id))throw error;}
            }
        }
    }
}
if(process.argv.includes('--docker'))await dockerMatrix();
