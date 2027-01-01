// One isolated browser at a time. Each runtime uses its own matched JS/WASM.
// Pass an existing local media path, one catalog ID and either cpu or webgpu.
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {open} from 'node:fs/promises';
import {freemem} from 'node:os';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {stockProfile} from '../../../packages/agent/dist/model-registry.js';
import {verifyMediaFile} from '../../self-host/model-media.mjs';

const [media,id,engine]=process.argv.slice(2);
assert(media&&id&&['cpu','webgpu'].includes(engine));
const {decoder}=stockProfile(id);
assert(freemem()>=(id==='qwen'?4800:4100)*1048576,'Insufficient free RAM before media verification');
const file=join(media,decoder.name);
const handle=await open(file,'r');
try{await verifyMediaFile(handle,decoder,new AbortController().signal);}finally{await handle.close();}
const {chromium}=createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const gpu=engine==='webgpu';
const dir=gpu?'packages/console/node_modules/@wllama/wllama/esm':'packages/console/wllama';
const routes=new Map([['/runtime.js',[gpu?dir+'/index.js':dir+'/index.mjs','application/javascript']],
    ['/engine.wasm',[gpu?dir+'/wasm/wllama.wasm':dir+'/wllama.wasm','application/wasm']],['/model.gguf',[file,'application/octet-stream']]]);
const server=createServer((req,res)=>{
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html>');}
    const route=routes.get(req.url);
    if(!route){res.writeHead(404);return res.end();}
    res.setHeader('Content-Type',route[1]);
    if(route[0]===file)res.setHeader('Content-Length',decoder.bytes);
    if(req.method==='HEAD')return res.end();
    const src=createReadStream(route[0]);
    res.once('close',()=>src.destroy());src.pipe(res);
}).listen(0,'127.0.0.1');
await once(server,'listening');
let browser,floor=freemem();
const monitor=setInterval(()=>{floor=Math.min(floor,freemem());if(floor<2304*1048576)void browser?.close();},120);
try{
    assert(floor>=(id==='qwen'?4800:4100)*1048576,'Waiting for sufficient free RAM');
    browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-sync','--disable-extensions',
        '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+server.address().port);
    // Run the scoped-evidence comparison separately from the original
    // two-record stress probe. Require the same decoder and thread counts.
    const scoped=process.argv.includes('--scoped');
    const result=await page.evaluate(async ({useGPU,scoped})=>{
        let offloaded=0;
        if(useGPU){
            const gpu=await navigator.gpu?.requestAdapter();
            if(!gpu||gpu.info?.isFallbackAdapter||/swiftshader|llvmpipe/i.test(gpu.info?.architecture??''))
                return {unsupported:'No hardware WebGPU adapter'};
        }
        const {Wllama}=await import('/runtime.js');
        const logger=(...args)=>{
            const n=/offloaded (\d+)(?:\/\d+)? layers to GPU/i.exec(args.join(' '));
            if(n)offloaded=Math.max(offloaded,Number(n[1]));
        };
        const runtime=new Wllama({default:location.origin+'/engine.wasm'},
            {logger:{debug:logger,log:logger,warn:logger,info:logger,error:logger}});
        const start=performance.now();
        try{
            const blob=await fetch('/model.gguf').then(r=>r.blob());
            const bytesMs=performance.now()-start;
            await runtime.loadModel([blob],{n_ctx:4096,n_threads:6,n_gpu_layers:useGPU?999:0,
                offload_kqv:useGPU,warmup:false,n_parallel:1,n_batch:32,n_ubatch:32});
            const setupMs=performance.now()-start;
            const threads=runtime.getNumThreads(),context=runtime.getLoadedContextInfo().n_ctx;
            if(useGPU&&!offloaded)return {unsupported:'Hardware layer offload unconfirmed',setupMs,threads,context};
            const turns=[];
            for(const [name,answer,other] of [['Atlas','Align lens','Attach cable'],['Orion','Attach cable','Align lens'],
                ['Pear','Tag branches','Sharpen shears'],['Plum','Sharpen shears','Tag branches']]){
                const t=performance.now();let firstMs=null,timings,reply='';
                await runtime.createChatCompletion({messages:[{role:'system',content:'Use the evidence. Return the exact action only.'},
                    {role:'user',content:(scoped?'':'Other record: '+other+'. ')+name+' action: '+answer+'. What is the '+name+' action?'}],
                    stream:true,temperature:0,max_tokens:24,chat_template_kwargs:{enable_thinking:false},
                    onData:chunk=>{
                        const token=chunk.choices[0]?.delta?.content;
                        if(token){firstMs??=performance.now()-t;reply+=token;}
                        timings=chunk.timings??timings;
                    }});
                turns.push({firstMs,elapsedMs:performance.now()-t,timings,exact:reply.trim().replace(/\.$/,'')===answer,
                    competitor:reply.toLowerCase().includes(other.toLowerCase())});
            }
            return {bytesMs,setupMs,threads,context,offloaded,turns};
        }finally{await runtime.exit();}
    },{useGPU:gpu,scoped});
    console.log(JSON.stringify({id,engine,scoped,sha256:decoder.sha256,version:browser.version(),result,minFreeMiB:Math.floor(floor/1048576)}));
    if(!result.unsupported){assert.equal(result.threads,6);assert.equal(result.context,4096);assert(result.turns.every(t=>!t.competitor));}
}finally{clearInterval(monitor);await browser?.close();server.close();}
