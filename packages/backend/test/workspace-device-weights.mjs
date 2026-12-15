import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { browserModel, browserModelByPath, browserModels, miniLMAssets } from '@frontbase/agent/browser-models';
import { registerWorkspaceModels } from '../dist/api/routes/workspace-models.js';

const path='/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf';
const cdn='https://us.aws.cdn.hf.co/weights.gguf';
const untouched=()=>{ throw Error('unexpected storage access'); };
const requests=[];
const app=new Hono();
registerWorkspaceModels(app,untouched,untouched,async (input,init,options)=>{
    const url=String(input),headers=new Headers(init.headers);
    requests.push({url,method:init.method||'GET',range:headers.get('range')});
    assert.equal(headers.get('authorization'),null);
    assert.equal(headers.get('cookie'),null);
    assert.equal(options?.streamingDownload, init.method==='HEAD' ? undefined : true);
    if(url.startsWith('https://huggingface.co/'))return Response.redirect(cdn,302);
    assert.equal(url,cdn);
    if(init.method==='HEAD'){
        // The Node egress adapter reconstructs the response and leaves url empty.
        return new Response(null,{headers:{'content-length':'532517120'}});
    }
    assert.equal(headers.get('range'),'bytes=0-3');
    return new Response('GGUF',{status:206,headers:{'content-range':'bytes 0-3/532517120','content-length':'4'}});
},()=>new Date().toISOString());
const req=(method,range)=>app.request(path,{method,headers:{cookie:'operator=fixture',authorization:'Bearer fixture',...(range?{range}:{})}});
const head=await req('HEAD');
assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'532517120');
assert.equal(requests.length,2);
const partial=await req('GET','bytes=0-3');
assert.equal(partial.status,206);assert.equal(await partial.text(),'GGUF');assert.equal(partial.headers.get('content-range'),'bytes 0-3/532517120');
assert.equal((await req('GET','bytes=1,2')).status,416);
assert.equal(requests.length,5);
const rejected=new Hono();
let outbound=0;
registerWorkspaceModels(rejected,untouched,untouched,async ()=>{
    outbound++;
    return Response.redirect('https://unexpected.example/weights.gguf');
},()=>new Date().toISOString());
assert.equal((await rejected.request(path,{headers:{range:'bytes=0-3'}})).status,502);
assert.equal(outbound,1,'an unexpected redirect host must never reach outbound transport');

const pinned = [
    ['lfm25-230m-q4km-v1',153406304,'LFM2.5-230M-GGUF/resolve/03502067c64ce32ac4fe87b0cec0310a1a13d3e9/LFM2.5-230M-Q4_K_M.gguf'],
    ['lfm25-350m-q4km-v1',229312224,'LFM2.5-350M-GGUF/resolve/657e078c94084481950a2d555a941481f715536b/LFM2.5-350M-Q4_K_M.gguf'],
    ['lfm25-vl-450m-q4km-v1',229313568,'LFM2.5-VL-450M-GGUF/resolve/1abed04b6fe71314d8c446a1371c03d7c332266d/LFM2.5-VL-450M-Q4_K_M.gguf'],
    ['lfm25-vl-450m-mmproj-q8-v1',102815168,'LFM2.5-VL-450M-GGUF/resolve/1abed04b6fe71314d8c446a1371c03d7c332266d/mmproj-LFM2.5-VL-450m-Q8_0.gguf'],
];
assert.deepEqual(browserModels.map(m=>m.id),['nano','mini','vision','qwen']);
for(const entry of browserModels){
    assert.equal(browserModel(entry.model),entry);
    assert.equal(browserModelByPath(entry.path),entry);
    assert.equal(browserModelByPath(entry.upstreamUrl),undefined);
    assert.equal(Boolean(entry.projectorPath),['qwen','vision'].includes(entry.id));
    if(entry.projectorPath) assert.equal(browserModelByPath(entry.projectorPath),undefined);
}
for(const [id,bytes,hub] of pinned) {
    const liquid=new Hono();
    const route='/api/edge-workspace-models/weights/'+id+'.gguf';
    let calls=0;
    let contentLength=bytes;
    registerWorkspaceModels(liquid,untouched,untouched,async (input,init)=>{
        calls++;
        const request=new Request(input,init);
        assert.equal(request.headers.get('cookie'),null);
        assert.equal(request.headers.get('authorization'),null);
        if(request.method==='HEAD'){
            assert.equal(request.url,'https://huggingface.co/LiquidAI/'+hub);
            return new Response(null,{headers:{'content-length':String(contentLength)}});
        }
        assert.equal(request.url,'https://huggingface.co/LiquidAI/'+hub);
        assert.equal(request.headers.get('range'),'bytes=0-3');
        return new Response('GGUF',{status:206,headers:{'Content-Range':'bytes 0-3/'+bytes,'Content-Length':'4'}});
    },()=>new Date().toISOString());
    assert.equal((await liquid.request(route+'.other')).status,404);
    assert.equal((await liquid.request(route,{headers:{range:'bytes='+bytes+'-'}})).status,416);
    assert.equal(calls,0);
    const metadata=await liquid.request(route,{method:'HEAD'});
    assert.equal(metadata.status,200);
    assert.equal(metadata.headers.get('content-length'),String(bytes));
    assert.equal(metadata.headers.get('etag'),'"'+id+'"');
    assert.equal(calls,1,'metadata must never download a projector or model');
    const chunk=await liquid.request(route,{headers:{range:'bytes=0-3',cookie:'private',authorization:'Bearer test'}});
    assert.equal(chunk.status,206);
    assert.equal(await chunk.text(),'GGUF');
    assert.equal(chunk.headers.get('content-range'),'bytes 0-3/'+bytes);
    assert.equal(calls,3);
    contentLength--;
    assert.equal((await liquid.request(route)).status,502);
    assert.equal(calls,4,'do not stream a model when its length differs from the pin');
}
for (const [file,asset,size] of [['onnx/model_int8.onnx',miniLMAssets.encoder,22972370],['tokenizer.json',miniLMAssets.tokenizer,711661]]) {
    const hub='https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/'+file;
    assert.equal(browserModelByPath(asset.path),undefined);
    const retrieval=new Hono();
    const methods=[];
    registerWorkspaceModels(retrieval,untouched,untouched,async (url,init)=>{
        const req=new Request(url,init);
        methods.push(req.method);
        assert.equal(req.url,hub);
        assert.equal(req.headers.get('cookie'),null);
        assert.equal(req.headers.get('authorization'),null);
        if (file==='tokenizer.json') assert.equal(req.headers.get('accept-encoding'),'identity');
        if (req.method==='HEAD') return new Response(null,{headers:{'content-length':String(size)}});
        return new Response('test',{status:206,headers:{'content-length':'4','content-range':'bytes 0-3/'+size}});
    },()=>new Date().toISOString());
    const res=await retrieval.request(asset.path,{headers:{cookie:'private',authorization:'Bearer fixture',range:'bytes=0-3'}});
    assert.equal(res.status,206);
    assert.equal(res.headers.get('content-range'),'bytes 0-3/'+size);
    assert.deepEqual(methods,['HEAD','GET']);
}
// Some edge transports omit content-length for compressed JSON or reject HEAD.
// Exercise the full GET contract without depending on an external download.
{
    const {verifiedTokenizer}=await import('../dist/api/routes/workspace-models.js');
    const bytes = new TextEncoder().encode('short tokenizer fixture');
    const pin = {bytes:bytes.length, sha256: (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex')};
    assert.deepEqual(await verifiedTokenizer(new Response(bytes),pin),bytes);
    await assert.rejects(verifiedTokenizer(new Response(bytes.slice(1)),pin),/incomplete/);
    await assert.rejects(verifiedTokenizer(new Response(new Uint8Array(bytes.length)),pin),/mismatch/);
    let cancelled=false;
    const excess=new ReadableStream({start(c){c.enqueue(bytes);c.enqueue(bytes);},cancel(){cancelled=true;}});
    await assert.rejects(verifiedTokenizer(new Response(excess),pin),/too_large/);
    assert.equal(cancelled,true);
    const retrieval=new Hono(),calls=[];
    registerWorkspaceModels(retrieval,untouched,untouched,async (url,init)=>{
        const req=new Request(url,init);
        calls.push([req.method,req.headers.has('cookie'),req.headers.has('authorization')]);
        return new Response(new Uint8Array(miniLMAssets.tokenizer.bytes));
    },()=>new Date().toISOString());
    const res=await retrieval.request(miniLMAssets.tokenizer.path,{headers:{cookie:'private',authorization:'Bearer fixture'}});
    assert.equal(res.status,502,'corrupt same-sized tokenizer refused');
    assert.deepEqual(calls,[['GET',false,false]]);
}
console.log('Pinned workspace weights HEAD, partial GET, range validation and credential isolation passed');
