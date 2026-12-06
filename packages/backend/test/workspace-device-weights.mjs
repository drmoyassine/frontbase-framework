import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { registerWorkspaceModels } from '../dist/compat/routes/workspace-models.js';

const path='/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf';
const cdn='https://us.aws.cdn.hf.co/weights.gguf';
const untouched=()=>{ throw Error('unexpected storage access'); };
const requests=[];
const app=new Hono();
registerWorkspaceModels(app,untouched,untouched,async (input,init)=>{
    const url=String(input),headers=new Headers(init.headers);
    requests.push({url,method:init.method||'GET',range:headers.get('range')});
    assert.equal(headers.get('authorization'),null);
    assert.equal(headers.get('cookie'),null);
    if(url.startsWith('https://huggingface.co/'))return Response.redirect(cdn,302);
    assert.equal(url,cdn);
    if(init.method==='HEAD'){
        const response=new Response(null,{headers:{'content-length':'532517120'}});
        Object.defineProperty(response,'url',{value:cdn});
        return response;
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
console.log('Pinned workspace weights HEAD, partial GET, range validation and credential isolation passed');
