import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { registerWorkspaceModels } from '../dist/compat/routes/workspace-models.js';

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
console.log('Pinned workspace weights HEAD, partial GET, range validation and credential isolation passed');
