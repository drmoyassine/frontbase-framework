import assert from 'node:assert/strict';
import test from 'node:test';
import {customModel,connectCustomModel} from '../dist/custom-model.js';
export const data={id:'custom-orbit',alias:'orbit',revision:'a'.repeat(40),compatibleWith:'mini',
    sha256:'b'.repeat(64),bytes:1000,context:4096,template:'embedded-jinja',format:'GGUF',license:'test-only',tools:false};
export const json=JSON.stringify(data);
export const input={messages:[{role:'user',content:'hello'}],max_tokens:50,stream:true};
export const signal=new AbortController().signal;
export function endpoint(){
    let allowed=true,calls=0;
    return {authorized:async()=>allowed,revoke(){allowed=false;},calls:()=>calls,async send(path,init){
        assert.equal(init.redirect,'error');
        assert(allowed);
        if(path==='/models')return Response.json({data:[{id:data.alias}]});
        assert.equal(path,'/chat/completions');
        calls++;
        assert.equal(JSON.parse(init.body).model,data.alias);
        return new Response('data: {"ok":true}\n\n',{headers:{'content-type':'text/event-stream'}});
    }};
}
test('A model declaration is never enough to access an endpoint',async()=>{
    assert.equal(customModel(json).alias,'orbit');
    for(const change of [{url:'https://example.test'},{template:'custom'},{revision:7},{sha256:null},{bytes:-1},
        {compatibleWith:'xx'},{alias:'../../foo'},{license:''},{id:'mini'},{context:Infinity}]){
        assert.throws(()=>customModel(JSON.stringify({...data,...change})));
    }
    const wire=endpoint();
    await assert.rejects(connectCustomModel(json,wire,async()=>false,signal),/unverified/);
    await assert.rejects(connectCustomModel(json,{...wire,send:async()=>Response.json({data:[]})},async()=>true,signal),/unavailable/);
    const client=await connectCustomModel(json,wire,async()=>true,signal);
    await assert.rejects(client.run('wrong',input),/Unsupported/);
    await assert.rejects(client.run(data.alias,{...input,tools:[{}]}),/Unsupported/);
    assert.equal(wire.calls(),0);
    const stream=await client.run(data.alias,input);
    wire.revoke();
    await assert.rejects(new Response(stream).text(),/revoked/);
    await assert.rejects(client.run(data.alias,input),/revoked/);
    assert.equal(wire.calls(),1);
});
