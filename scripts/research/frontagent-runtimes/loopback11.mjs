// Test-owned loopback TLS endpoint and an existing pinned Docker CPU image.
// Requires openssl and a verified local fixture. No public listener, production secrets or billing.
import {open} from './provider.mjs';
import {application} from './application.mjs';
import {root} from './bank.mjs';
import {stockProfile} from '../../../packages/agent/dist/model-registry.js';
import {ownerConnection} from '../../../packages/agent/dist/owner-connection.js';
import {withCompute} from '../../../packages/agent/dist/managed-compute.js';
import {createServer,request} from 'node:https';
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir,freemem} from 'node:os';
import {Readable} from 'node:stream';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';

assert.equal(process.env.FB11_MODEL,'nano');
assert(process.env.FB11_DIR&&freemem()>4096*1048576);
const pin=stockProfile('nano');
const dir=mkdtempSync(join(tmpdir(),'stock11-'));
let engine,server,live=true,starts=0,stops=0,calls=0;
const keyPath=join(dir,'key.pem'),certPath=join(dir,'cert.pem');
try{
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
        '-addext','subjectAltName=IP:127.0.0.1','-keyout',keyPath,'-out',certPath],{stdio:'ignore'});
    const cert=readFileSync(certPath);
    server=createServer({cert,key:readFileSync(keyPath)},async(req,res)=>{
        try{
            if(!live||req.headers.cookie||req.headers.authorization||!engine)throw Error('scope');
            if(req.method==='GET'&&req.url==='/v1/models'){
                res.writeHead(200,{'content-type':'application/json'});
                return res.end(JSON.stringify({data:[{id:engine.model}]}));
            }
            assert.equal(req.url,'/v1/chat/completions');assert.equal(req.method,'POST');
            let data='';for await(const part of req){data+=part;assert(data.length<8192);}
            const body=JSON.parse(data);
            assert.equal(body.model,pin.alias);assert.equal(body.stream,true);
            const abort=new AbortController();
            res.once('close',()=>abort.abort());
            calls++;
            const stream=await engine.run(body.model,body,abort.signal);
            res.writeHead(200,{'content-type':'text/event-stream'});
            for await(const chunk of stream)res.write(chunk);
            res.end();
        }catch{res.writeHead(403);res.end();}
    }).listen(0,'127.0.0.1');
    await once(server,'listening');
    const owner={tenant:'_root',agent:'workspace',revision:'1',connection:'runner',grantVersion:'1',
        origin:'https://127.0.0.1:'+server.address().port};
    const connection=ownerConnection(owner,{resolve:async id=>live&&id===owner.connection?{...owner,
        send:(url,init)=>new Promise((resolve,reject)=>{
            assert.equal(url.origin,owner.origin);assert.equal(init.redirect,'error');
            const req=request(url,{method:init.method,headers:init.headers,signal:init.signal,ca:cert,agent:false},
                r=>resolve(new Response(Readable.toWeb(r),{status:r.statusCode,headers:r.headers})));
            req.on('error',reject);req.end(init.body);
        })
    }:null});
    const work={model:pin.id,revision:pin.decoder.sha256,window:4096,tools:false,vision:false};
    const grant={tenant:owner.tenant,agent:owner.agent,revision:owner.revision,approved:['on-premises'],regions:['lab'],
        boundary:'approved-cloud',order:'latency',maxMicros:0};
    const resource={...work,id:'on-premises',kind:'on-premises',region:'lab',context:4096,
        available:true,qualified:true,latencyMs:1,costMicros:0};
    const job={work,grant,resource,manifest:JSON.stringify(pin),authorize:async()=>live,
        ttlMs:150000,readyMs:90000,idleMs:90000};
    const provider={async reserve({maxMicros}){
        assert.equal(maxMicros,0);
        starts++;
        engine=await open('docker');
        return {connection,ready:async()=>!!engine,attest:async p=>p.sha256===pin.decoder.sha256&&p.alias===engine.model,
            async stop(){if(engine){engine.close();engine=null;stops++;}}};
    }};
    await withCompute(job,provider,AbortSignal.timeout(160000),async binding=>{
        const a=await application(binding);
        try{
            const ask=(auth=a.auth)=>a.send(root+'chat',{model:binding.model,source:'binding:local-edge',harness:true,
                messages:[{role:'user',content:'Say hello.'}]},auth);
            assert([401,403].includes((await ask({})).status));assert.equal(calls,0);
            const r=await ask(),text=await r.text();
            assert.equal(r.status,200);assert(text.includes('text-delta')&&!text.includes('"type":"error"'));assert.equal(calls,1);
            live=false;
            await assert.rejects(()=>connection.send('/models',{}),/revoked/);
            const denied=await ask();assert(!(await denied.text()).includes('text-delta'));
            assert.equal(calls,1);
        }finally{a.close();}
    });
    assert.equal(starts,1);assert.equal(stops,1);
    await assert.rejects(()=>withCompute(job,provider,AbortSignal.timeout(2000),async()=>{}),/revoked/);
    assert.equal(starts,1);
    console.log('10G/10H loopback TLS, stock CPU inference, anonymous/revoked denied, lease released',JSON.stringify({starts,calls,stops}));
}finally{
    engine?.close();server?.close();
    for(const path of [keyPath,certPath])try{unlinkSync(path);}catch(e){if(e.code!=='ENOENT')throw e;}
    rmdirSync(dir);
}
