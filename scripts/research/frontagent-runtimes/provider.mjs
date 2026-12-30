import {createRequire} from 'node:module';
import {execFileSync,spawnSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {createReadStream,readFileSync} from 'node:fs';
import {availableParallelism} from 'node:os';
import {resolve,join,dirname} from 'node:path';
import assert from 'node:assert/strict';
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:45000}).trim();

export async function open(target){
    if(target==='remote'){
        const {getPlatformProxy}=createRequire(resolve('package.json'))('wrangler');
        const configPath=resolve(process.env.FRONTAGENT_AI_CONFIG);
        const cfg=JSON.parse(readFileSync(configPath,'utf8'));
        assert(cfg.ai?.remote && cfg.ai.binding==='AI');
        assert(Object.keys(cfg).every(k=>['name','account_id','ai','compatibility_date'].includes(k)));
        const proxy=await getPlatformProxy({configPath,persist:false,remoteBindings:true});
        return {hosted:false,model:'@cf/google/gemma-4-26b-a4b-it',close:()=>proxy.dispose(),
            run:(model,payload)=>proxy.env.AI.run(model,{...payload,chat_template_kwargs:{enable_thinking:false}})};
    }
    assert.equal(target,'docker');
    const {stockProfile}=await import('../../../packages/agent/dist/model-registry.js');
    const profile=stockProfile(process.env.FB11_DIR?process.env.FB11_MODEL:'qwen');
    const file=resolve(process.env.Q_STOCK),model=profile.alias;
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(file))hash.update(chunk);
    assert.equal(hash.digest('hex'),profile.decoder.sha256);
    // The entrypoint is overridden below, so only the pinned llama.cpp base matters.
    // FRONTAGENT_IMAGE lets a qualification name the image it actually verified.
    const image=docker('image','inspect',process.env.FRONTAGENT_IMAGE||'frontbase-frontagent:local','--format','{{.Id}}');
    console.log('Local image',image);
    // Optional test-only comparison. Do not change the default server command.
    const cap=process.env.FRONTAGENT_F5_CACHE_MIB;
    if(cap)assert.equal(cap,'128');
    let projector;
    if(process.env.FB11_VISION==='1'){
        assert(process.env.FB11_DIR&&profile.id==='vision'&&profile.projector);
        projector=join(dirname(file),profile.projector.name);
        const hash=createHash('sha256');
        for await(const chunk of createReadStream(projector))hash.update(chunk);
        assert.equal(hash.digest('hex'),profile.projector.sha256);
    }
    const cpus=Math.min(6,availableParallelism());
    const threads=Number(process.env.FRONTAGENT_TEST_THREADS||cpus);
    assert(Number.isInteger(threads) && threads>=1 && threads<=6);
    const id=docker('run','--rm','--pull=never','-d','--publish','127.0.0.1::8080','--cpus',String(cpus),
        '--memory','2304m','--memory-swap','2304m','--read-only','--tmpfs','/tmp:size=48m',
        '--mount','type=bind,source='+file+',target=/models/model.gguf,readonly',
        ...(projector?['--mount','type=bind,source='+projector+',target=/models/mmproj.gguf,readonly']:[]),
        '--entrypoint','/app/llama-server',image,'--model','/models/model.gguf','--alias',model,
        '--host','0.0.0.0','--port','8080','--threads',String(threads),'--threads-batch',String(threads),'--ctx-size','4096',
        ...(projector?['--mmproj','/models/mmproj.gguf','--no-mmproj-offload']:[]),
        '--parallel','1','--n-gpu-layers','0','--jinja','--no-warmup',
        ...(process.env.FRONTAGENT_F61_NO_SPIN==='1'?['--poll','0','--poll-batch','0']:[]),...(cap?['--cache-ram',cap]:[]));
    assert.match(id,/^[0-9a-f]{64}$/);
    const close=()=>{if(docker('ps','-q','--filter','id='+id))docker('stop','--time','2',id);};
    try{
        let turns=0;
        const addr=docker('port',id,'8080/tcp');
        assert.match(addr,/^127\.0\.0\.1:\d+$/);
        const url='http://'+addr;
        const attempts=process.env.FRONTAGENT_F61?175:75;
        for(let i=0;i<attempts;i++){
            if(await fetch(url+'/health',{signal:AbortSignal.timeout(2000)}).then(r=>r.ok,()=>false))break;
            if(i===attempts-1){
                console.log('Isolated Docker state',docker('inspect',id,'--format','{{.State.Status}} OOM:{{.State.OOMKilled}}'));
                throw Error('Docker did not become ready');
            }
            await wait(800);
        }
        const props=await (await fetch(url+'/props')).json();
        assert.equal(props.default_generation_settings.n_ctx,4096);
        if(process.env.FRONTAGENT_F61_TEMPLATE){
            const {tokenizeDocker}=await import('./f61-template.mjs');
            await tokenizeDocker(url,props.chat_template,process.env.FRONTAGENT_F61_TEMPLATE);
        }
        console.log('Docker ready, 4096 tokens, '+cpus+' CPUs, '+threads+' threads requested');
        return {hosted:true,model,close,measurement(){
            // Only the disposable server opened above. Never return raw logs.
            const log=spawnSync('docker',['logs',id],{encoding:'utf8',windowsHide:true,timeout:15000});
            assert.equal(log.status,0);
            const output=log.stdout+'\n'+log.stderr;
            const counts=[...output.matchAll(/\bn_threads(?:_batch)?\s*=\s*(\d+)/g)].map(m=>Number(m[1]));
            assert(counts.every(value=>value===threads),'Server applied different thread settings');
            const timings=pattern=>{
                const ms=[...output.matchAll(pattern)].map(m=>Number(m[1])).sort((a,b)=>a-b);
                return ms.length?{count:ms.length,p50:ms[Math.ceil(ms.length*.5)-1],p95:ms[Math.ceil(ms.length*.95)-1]}:null;
            };
            return {image,cpus,requested:threads,observed:counts[0]??null,
                prefillMs:timings(/prompt eval time\s*=\s*([\d.]+) ms/g),
                decodeMs:timings(/^(?!.*prompt eval).*?\beval time\s*=\s*([\d.]+) ms/gm)};
        },async run(model,input,signal){
            if(cap && turns++%10===0){
                try{
                    const stats=docker('exec',id,'sh','-c','cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.events 2>/dev/null; cat /sys/fs/cgroup/memory.pressure 2>/dev/null || true');
                    console.log('F5 cache',JSON.stringify({cap,completed:turns-1,bytes:Number(stats.split('\n')[0]),
                        maxEvents:Number(/^max (\d+)/m.exec(stats)?.[1]),stall:Number(/^full avg10=([\d.]+)/m.exec(stats)?.[1])||null}));
                }catch{}
            }
            const response=await fetch(url+'/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},
                body:JSON.stringify({...input,model,chat_template_kwargs:{enable_thinking:false}}),redirect:'error',signal});
            assert(response.ok,'Docker '+response.status);
            return response.body;
        }};
    }catch(e){close();throw e;}
}
