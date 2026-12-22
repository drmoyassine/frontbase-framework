// Imported only by the short-lived loopback test process, before the Node app.
// Do not contact a real provider or read credentials from the developer machine.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
assert(process.env.FRONTBASE_TEST_HYBRID==='isolated' && process.env.HOST==='127.0.0.1');
// The bundled Node host injects a separate HTTP transport. Substitute its
// factory only in this disposable child, before it can make a real request.
import {registerHooks} from 'node:module';
registerHooks({resolve(specifier,context,next){
    if(specifier==='@frontbase/edge-infra/node-http')
        return {shortCircuit:true,url:'data:text/javascript,export const createNodeHttpTransport=()=>globalThis.fetch'};
    return next(specifier,context);
}});
const delivered=new Set();
globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init);
    if(req.url==='https://inference.example.org/v1/models')
        return Response.json({data:[{id:'test-primary'},{id:'test-next'}]});
    assert.equal(req.url,'https://inference.example.org/v1/chat/completions');
    const body=await req.json();
    assert.equal(body.messages.length,2);
    assert.equal(body.tools?.length??0,0);
    const text=body.messages[1].content;
    assert.match(text,/^approved-(restart|stop|[0-9]+)$/);
    assert(!JSON.stringify(body).includes('PRIVATE'));
    assert(!delivered.has(text));
    delivered.add(text);
    await sleep(text==='approved-stop'?15000:text==='approved-restart'?2000:100,undefined,{signal:req.signal});
    const content=body.model+' received '+text;
    const delta=JSON.stringify({choices:[{index:0,delta:{content},finish_reason:'stop'}]});
    return new Response('data: '+delta+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
};
