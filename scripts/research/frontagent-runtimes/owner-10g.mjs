// Exercise authenticated dispatch through the real application and SQLite. No external network.
import assert from 'node:assert/strict';
import {application} from './application.mjs';
import {root} from './bank.mjs';
import {stream} from '../../../packages/backend/test/discovery-cases.mjs';
import {ownerConnection} from '../../../packages/agent/dist/owner-connection.js';
import {connectCustomModel} from '../../../packages/agent/dist/custom-model.js';

const owner={tenant:'_root',agent:'workspace',revision:'1',connection:'lab',origin:'https://lab.example.test',grantVersion:'1'};
const model={id:'custom-lab',alias:'lab',revision:'a'.repeat(40),compatibleWith:'mini',
    sha256:'b'.repeat(64),bytes:1000,context:4096,template:'embedded-jinja',format:'GGUF',license:'test-only',tools:false};
let active=true,posted=0;
const calls=[];
const connection=ownerConnection(owner,{resolve:async id=>id==='lab'&&active?{
    ...owner,async send(url,init){
        assert.equal(url.origin,owner.origin);
        assert.equal(init.redirect,'error');
        assert.equal(init.credentials,'omit');
        assert.equal(new Headers(init.headers).has('cookie'),false);
        calls.push(url.pathname);
        if(url.pathname==='/v1/models')return Response.json({data:[{id:'lab'}]});
        assert.equal(url.pathname,'/v1/chat/completions');
        const body=JSON.parse(init.body);
        assert.equal(body.model,model.alias);
        assert.equal(body.stream,true);
        posted++;
        return stream('Confirmed');
    }}:null});
const binding=await connectCustomModel(JSON.stringify(model),connection,async()=>true,new AbortController().signal);
const app=await application(binding);
try{
    const payload={model:'lab',source:'binding:local-edge',harness:true,messages:[{role:'user',content:'Say confirmed.'}]};
    const send=(auth=app.auth,input=payload)=>app.send(root+'chat',input,auth,'POST',AbortSignal.timeout(15000));
    assert([401,403].includes((await send({})).status));
    assert.equal((await send(app.auth,{...payload,model:'other'})).status,404);
    assert.equal(posted,0);
    const response=await send();
    const text=await response.text();
    assert.equal(response.status,200);
    assert.match(text.replace(/[^a-z]/gi,''),/Confirmed|nfirmed/);
    active=false;
    const denied=await send();
    assert(!(await denied.text()).includes('nfirmed'));
    assert.deepEqual(calls,['/v1/models','/v1/chat/completions']);
    assert.equal(posted,1);
    console.log('Signed-in owner adapter · 1 stream, anonymous, mismatched and revoked denied');
}finally{app.close();}
