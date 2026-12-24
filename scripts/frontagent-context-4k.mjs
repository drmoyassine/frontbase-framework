// Local CPU-only Nano replay. Serve only the pinned fixture and an in-memory test build.
import assert from 'node:assert/strict';
import {memoryFloor} from './research/frontagent-runtimes/memory-floor.mjs';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {freemem} from 'node:os';
import {statSync,createReadStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const capacity=process.argv.includes('--capacity')?await import('./frontagent-capacity.mjs'):null;
const reasoning=process.argv.includes('--reasoning');
const semantic=reasoning&&process.argv.includes('--semantic');
const discovery=process.argv.includes('--discover');
const continuity=process.argv.includes('--continuity');
import {miniLMAssets,nanoModel,miniModel} from '../packages/agent/dist/browser-models.js';

const selection=semantic&&process.argv.includes('--selection');
const profile=selection&&process.argv.includes('--mini')?miniModel:nanoModel;
const model=resolve(process.argv[2],profile===miniModel?'lfm350.gguf':'lfm230.gguf');
assert.equal(statSync(model).size,profile.bytes);
const free=()=>Math.floor(freemem()/1048576);
assert(free()>=2600,'Wait until 2600 MiB of physical memory is free.');
const root=resolve('packages/console');
const consolePackage=createRequire(join(root,'package.json'));
const {build}=await import(pathToFileURL(consolePackage.resolve('vite/package.json').replace('package.json','dist/node/index.js')));
const {chromium}=createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const out=await build({root,configFile:false,publicDir:false,logLevel:'error',worker:{format:'es'},
    plugins:[{name:'context-4k',
        resolveId(id){ if(id==='context4k') return join(root,'context4k.ts').replaceAll('\\','/'); },
        load(id){ if(id.endsWith('/context4k.ts')) return [
            'import {WllamaSession} from "./src/components/agent/wllamaSession";',
            'window.session=new WllamaSession();',
            ...(reasoning?[
                'import {execute,answerLine,chooseMath,explicitResult} from "../../scripts/frontagent-reasoning-tool.mjs";',
                'import {integerArithmetic} from "./src/components/agent/system1Requests";',
                'window.explicitResult=explicitResult;',
                'window.chooseMath=chooseMath;window.executeMath=execute;window.arithmetic=integerArithmetic;window.answerLine=answerLine;',
            ]:[]),
            ...(semantic?[
                'import {adviseWorkspaceTurn,disposeMiniLM} from "./src/components/agent/miniLM";',
                'import {rank} from "../../scripts/frontagent-reasoning-semantic.mjs";',
                'window.advise=adviseWorkspaceTurn;window.disposeMiniLM=disposeMiniLM;window.rankMath=rank;',
            ]:[]),
            ...(discovery?[
                'import {rankKnowledge} from "./src/components/agent/miniLM";',
                'import {readWllamaCompletion} from "./src/components/agent/wllamaCompletion";',
                'window.rankKnowledge=rankKnowledge;window.readCompletion=readWllamaCompletion;',
            ]:[]),
            ...(continuity?[
                'import {adviseWorkspaceTurn,disposeMiniLM} from "./src/components/agent/miniLM";',
                'import {encryptedCodec,OfflineStore} from "../frontagent/src/offline/client";',
                'import {openDatabase} from "../frontagent/src/offline/database";',
                'import * as working from "../agent/src/control-plane/working-state";',
                'window.lab={adviseWorkspaceTurn,disposeMiniLM,openDatabase,OfflineStore,encryptedCodec,...working};',
            ]:[]),
        ].join('\n'); },
    }],build:{write:false,minify:false,target:'es2022',rollupOptions:{input:'context4k',output:{entryFileNames:'run.js'}}}});
const bundle=new Map(out.output.map(a=>['/'+a.fileName,a.code ?? a.source]));
const server=createServer((req,res)=>{
    if(req.headers.host!=='127.0.0.1:'+server.address().port) return res.writeHead(403).end();
    const p=req.url;
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    if(p==='/')return res.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><script type="module" src="/run.js"></script>');
    if(bundle.has(p)) return res.writeHead(200,{'content-type':p.endsWith('.wasm')?'application/wasm':'text/javascript'}).end(bundle.get(p));
    if(continuity||discovery||semantic){
        const file=p===miniLMAssets.encoder.path?'mini.onnx':p===miniLMAssets.tokenizer.path?'mini.tokenizer.json':'';
        if(file){
            const asset=resolve(process.argv[2],file);
            res.setHeader('content-length',statSync(asset).size);
            return createReadStream(asset).pipe(res);
        }
        if(/^\/frontbase-admin\/frontagent\/offline-db\/(?:[\w-]+\/)*[\w-]+\.[\w.]+$/.test(p)){
            const asset=resolve(root,'dist',p.slice('/frontbase-admin/'.length));
            res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.wasm')?'application/wasm':'application/octet-stream');
            return createReadStream(asset).on('error',()=>res.writeHead(404).end()).pipe(res);
        }
    }
    const entry=capacity?capacity.matrix.find(m=>m.path===p):p===profile.path?{...profile,file:model}:null;
    if(!entry)return res.writeHead(404).end();
    const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start=range?Number(range[1]):0,end=range?.[2]?Number(range[2]):entry.bytes-1;
    if(range)res.setHeader('content-range','bytes '+start+'-'+end+'/'+entry.bytes);
    res.writeHead(range?206:200,{'content-length':end-start+1,'content-type':'application/octet-stream',
        'accept-ranges':'bytes',etag:'"' +entry.bytes+'"'});
    if(req.method==='HEAD')return res.end();
    createReadStream(entry.file,{start,end}).on('error',e=>res.destroy(e)).pipe(res);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
let browser;
let minimum=free();
const sample=setInterval(()=>{minimum=Math.min(minimum,free());},500);
try{
    if(capacity){
        await capacity.browserMatrix(chromium,'http://127.0.0.1:'+server.address().port);
    }else if(discovery){
        const {runDiscovery}=await import('./frontagent-discovery.mjs');
        await runDiscovery({chromium,origin:'http://127.0.0.1:'+server.address().port,path:nanoModel.path,free});
    }else if(process.argv.includes('--episodes')){
        const {runEpisodes}=await import('./frontagent-episodes.mjs');
        await runEpisodes({chromium,origin:'http://127.0.0.1:'+server.address().port,path:nanoModel.path,free});
    }else if(continuity){
        const {runContinuity}=await import('./frontagent-continuity.mjs');
        await runContinuity({chromium,origin:'http://127.0.0.1:'+server.address().port,path:nanoModel.path,free});
    } else {
    browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-gpu','--disable-sync',
        '--disable-extensions','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const page=await browser.newPage();
    page.on('pageerror',error=>console.error(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.waitForFunction(()=>window.session&&window.crossOriginIsolated,undefined,{timeout:12000});
    if (selection) {
        const {compareSelection}=await import('./frontagent-selection.mjs');
        await compareSelection(page,profile,free);
    } else if (reasoning) {
        const {runReasoning}=await import('./frontagent-reasoning.mjs');
        await runReasoning(page,nanoModel.path,free);
    } else if (process.argv.includes('--refresh')) {
        const {compareRefresh}=await import('./frontagent-context-refresh.mjs');
        await compareRefresh(page,nanoModel.path,free,assert,process.argv.includes('--held-out'));
    } else for(const test of ['short','overflow','custom','smart','retry']){
        assert(free()>=memoryFloor(1750),'Low RAM. Stopping before next replay.');
        const row=await page.evaluate(async({test,path})=>{
            const history=Array.from({length:32},(_,i)=>[
                {role:'user',content:'Review application '+i+'. '+'Check the date and confirm that the applicant has signed the form. '.repeat(3)},
                {role:'assistant',content:'For application '+i+', the submitted form is complete. '+'The date and signature are present. '.repeat(3)},
            ]).flat();
            const messages=[{role:'system',content:'Reply briefly. Follow the latest request.'},
                ...(['short','overflow'].includes(test)?[]:history),
                {role:'user',content:test==='overflow'?' word'.repeat(3400):'Reply with the single word London.'}];
            const snapshot=JSON.stringify(messages);
            const allocation=test==='custom'?{mode:'custom',sections:{recent:{fixed:350,borrow:false}}}:{mode:'smart'};
            const clock=performance.now();
            let updates=0;
            try{
                const result=await window.session.run({context:4096,threads:6,url:location.origin+path,messages,
                    signal:AbortSignal.timeout(180000),completion:{messages,contextLimits:{allocation}},
                    render:()=>updates++,maxTokens:12,conversationId:'serial'});
                const {plan,timings,measurement,threads,context,text,warm}=result;
                return {test,threads,context,warm,measurement,updates,before:plan.before,planned:plan.used,
                    ceiling:plan.ceiling,compacted:plan.compacted,actual:timings.prompt_n+timings.cache_n,
                    reused:timings.cache_n,prefill:timings.prompt_ms,decoded:timings.predicted_n,
                    elapsed:Math.round(performance.now()-clock),text,unchanged:JSON.stringify(messages)===snapshot};
            }catch(e){
                if(test==='overflow'&&e.name==='ContextBudgetError')return {test,denied:true,updates};
                throw e;
            }
        },{test,path:nanoModel.path});
        console.log(JSON.stringify(row));
        if(test==='overflow'){assert(row.denied&&!row.updates);continue;}
        assert.equal(row.context,4096);
        assert.equal(row.threads,6);
        assert(row.unchanged && row.updates && row.actual>0 && row.actual<=row.planned && row.planned<=3072);
        assert.match(row.measurement,/tokenized text/);
        assert.equal(row.text.trim(),'London');
        if(test==='smart'||test==='retry')assert(row.actual>=1638 && row.actual<=1843);
        if(test!=='short')assert(row.warm && row.compacted && row.before>=2458 && row.planned<=1843);
        if(test==='custom')assert(row.planned<=550);
        if(process.argv.includes('--short')&&test==='custom')break;
    }
    await page.evaluate(()=>window.session.close());
    }
}finally{
    if(browser) await browser.close();
    server.closeAllConnections();
    server.close();
    clearInterval(sample);
    console.log('Minimum observed free MiB',minimum);
}
