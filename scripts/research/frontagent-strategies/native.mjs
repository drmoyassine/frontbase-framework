// Optional CPU-only fallback. Synthetic tasks, no outbound requests, one in-process controller.
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {randomBytes,createHash} from 'node:crypto';
import {appendFileSync,existsSync,readFileSync,createReadStream} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {freemem} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {digest} from './extra.mjs';
import {first,revise} from './policy.mjs';

const [bank,mode]=process.argv.slice(2);
const dir=fileURLToPath(new URL('.',import.meta.url));
const file=s=>resolve(dir,s);
const free=()=>Math.floor(freemem()/1048576);
const server=process.env.LLAMA_SERVER??file('native/llama-server.exe');
const vision=bank==='visual';
const model=resolve(process.env.B_MODELS,vision?'vl.gguf':'lfm350.gguf');
const projector=resolve(process.env.B_MODELS,'mmproj.gguf');
const hash=createHash('sha256');
for await(const chunk of createReadStream(model))hash.update(chunk);
if(vision){
    assert.equal(hash.digest('hex'),'1093f1331319199bbcacdbd7ecc9aa6e5678db6b55073948d0f508be90c8ab68');
    const projection=createHash('sha256');
    for await(const chunk of createReadStream(projector))projection.update(chunk);
    assert.equal(projection.digest('hex'),'ebfc428baa37efad8bae93864f914b2634a09009f91ad59f974fe1a1565d8561');
}else assert.equal(hash.digest('hex'),'7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4');
const items=vision||bank==='dialogue'?[]:JSON.parse(readFileSync(file(bank+'.json')));
const records=file(bank+'.jsonl');
const logs=existsSync(records)?readFileSync(records,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
assert(logs.every(x=>x.engine==='cpp-b13513'),'do not mix engines');
const needed=vision?3250:2820;
for(let count=0;free()<needed&&count<90;count++)await delay(2000);
assert(free()>=needed,'insufficient RAM before load');
const probe=createServer();
probe.listen(0,'127.0.0.1');
await once(probe,'listening');
const port=probe.address().port;
probe.close();
await once(probe,'close');
const base='http://127.0.0.1:'+port;
const api=randomBytes(32).toString('hex');
const args=['-m',model,'--host','127.0.0.1','--port',String(port),'--no-webui','-np','1','-c','4096',
    '-t','6','-tb','6','-ngl','0','--cache-ram','0','-b','256','-ub','128','--api-key',api];
if(vision)args.push('--mmproj',projector,'--no-mmproj-offload');
let low=free(),info='';
const proc=spawn(server,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
const exited=once(proc,'exit');
for(const stream of [proc.stdout,proc.stderr])stream.on('data',d=>{
    if(info.length<40000)info+=String(d).replaceAll(api,'[local]');
});
const stop=()=>{if(proc.exitCode===null)proc.kill()};
const monitor=setInterval(()=>{low=Math.min(low,free());if(low<2290)stop()},100);
process.once('exit',stop);
async function request(path,body){
    const resp=await fetch(base+path,{method:body?'POST':'GET',redirect:'error',
        headers:{Authorization:'Bearer '+api,'Content-Type':'application/json'},
        ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)});
    if(!resp.ok)throw Error(resp.status+' '+(await resp.text()).slice(0,250));
    return resp.json();
}
async function ask(id,phase,job){
    const {menu,messages}=job;
    const hash=digest(job);
    const saved=logs.find(row=>row.id===id&&row.phase===phase);
    if(saved){assert.equal(saved.hash,hash);return saved.pick}
    assert(free()>=2290);
    const grammar=menu&&'root ::= '+menu.map(x=>JSON.stringify(x)).join(' | ');
    const start=performance.now();
    const raw=await request('/v1/chat/completions',{messages,grammar,temperature:0,max_tokens:menu?16:40,cache_prompt:true,seed:0,stream:false});
    const ms=Math.round(performance.now()-start);
    const pick=raw.choices[0].message.content.trim();
    const t=raw.timings;
    assert(menu?menu.includes(pick):pick.length>0,JSON.stringify({id,pick,phase}));
    assert(t&&t.prompt_n+t.cache_n<=3072,JSON.stringify(t));
    if(phase==='warmup')return;
    const r={id,phase,hash,pick,engine:'cpp-b13513',ms,prompt:t.prompt_n,cache:t.cache_n,tokens:t.predicted_n,
        prefill:t.prompt_ms,decode:t.predicted_ms};
    appendFileSync(records,JSON.stringify(r)+'\n');
    logs.push(r);
    if(logs.length%8===0)console.log('trials',logs.length,'MiB',low);
    return pick;
}
try{
    let props;
    for(let i=0;i<220&&!props;i++){
        if(proc.exitCode!==null)throw Error('Server exited');
        try{props=await request('/props')}catch{await delay(200)}
    }
    assert.equal(props?.default_generation_settings?.n_ctx,4096);
    const details=info.split('\n').filter(s=>/n_threads|n_ctx_slot|n_gpu_layers|build.*13513/.test(s));
    console.log('Context',props.default_generation_settings.n_ctx,details);
    assert(/n_threads\s*=\s*6\b/.test(info),'thread count unavailable');
    await ask('warm','warmup',{menu:['yes','no'],messages:[{role:'user',content:'Is red a color?'}]});
    if(vision||bank==='dialogue'){
        const {runSet}=await import('./supplement.mjs');
        await runSet(bank,ask);
    }else if(mode.startsWith('c')){
        const previous=new Map();
        for(let step=1;step<=Number(mode.slice(1));step++){
            for(const item of items){
                const picks=previous.get(item.id)??[];
                if(new Set(picks).size<picks.length)continue;
                const job=step===1?first(item):revise(item,picks.at(-1));
                picks.push(await ask(item.id,'c'+step,job));
                previous.set(item.id,picks);
            }
        }
    }else{
        const {strategyTrials}=await import('./strategies.mjs');
        await strategyTrials(items,mode,ask);
    }
}catch(e){console.log(info.slice(-1400));throw e}
finally{
    clearInterval(monitor);
    stop();
    await exited;
    console.log('Exited. Minimum free MiB',low);
}
