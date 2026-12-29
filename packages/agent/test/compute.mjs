import {generationProfiles} from '../dist/model-registry.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {endpoint,data,signal,input,json} from './custom-model.mjs';
import {selectCompute,exportPin,updatePin,importPin} from '../dist/placement.js';
import {withCompute} from '../dist/managed-compute.js';
import {ownerConnection} from '../dist/owner-connection.js';

const aliases=['wasm','webgpu','docker-cpu','docker-gpu','on-premises','serverless','dedicated'];
const work={model:data.id,revision:data.sha256,window:4096,tools:false,vision:false};
const grant={tenant:'one',agent:'assistant',revision:'2',approved:aliases,regions:['west'],
    boundary:'approved-cloud',order:'latency',maxMicros:0};
const resources=aliases.map((kind,i)=>({id:kind,kind,model:work.model,revision:work.revision,
    region:'west',available:true,qualified:true,context:4096,tools:false,vision:false,
    latencyMs:70-i*10,costMicros:0}));
const owner={tenant:'one',agent:'assistant',revision:'2',connection:'inference',origin:'https://edge.example.test',grantVersion:'5'};
test('a scoped on-premises connection never forwards caller credentials or accepts a new destination',async()=>{
    let current=owner;
    const calls=[];
    const target=ownerConnection(owner,{resolve:async id=>id==='inference'&&current?{...current,
        send:async (url,init)=>{calls.push({url,init});return Response.json({});}}:null});
    await target.send('/models',{signal,headers:{cookie:'secret',authorization:'secret'}});
    assert.equal(calls[0].url.href,owner.origin+'/v1/models');
    assert.equal(calls[0].init.headers,undefined);
    assert.equal(calls[0].init.redirect,'error');
    await assert.rejects(target.send('//unexpected.test',{}));
    for(const change of [{agent:'x'},{tenant:'other'},{revision:'1'},{grantVersion:'6'},{origin:'https://elsewhere.test'},null]){
        current=change?{...owner,...change}:null;
        await assert.rejects(target.send('/models',{}),/revoked/);
    }
    assert.equal(calls.length,1);
    for(const origin of ['http://example.test','https://example.test/a','https://token@example.test'])
        assert.throws(()=>ownerConnection({...owner,origin},{}));
});
test('placement filters by policy, residency, capability and cost before ranking',()=>{
    for(const [boundary,kind] of [['device-only','webgpu'],['self-host-only','on-premises'],['approved-cloud','dedicated']]){
        const target=selectCompute({...grant,boundary},work,resources);
        assert.equal(target.resource.kind,kind);
        assert.equal(target.agent,grant.agent);
    }
    for(const edit of [{region:'east'},{available:false},{qualified:false},{context:2048},{costMicros:1},
       {id:'unapproved'},{revision:'changed'},{model:'other'},{latencyMs:NaN},{kind:'unknown'}]){
        assert.throws(()=>selectCompute(grant,work,[{...resources[0],...edit}]));
    }
    for(const edit of [{vision:true},{tools:true}])assert.throws(()=>selectCompute(grant,{...work,...edit},resources));
    for(const edit of [{boundary:'unknown'},{approved:[]},{regions:[]},{maxMicros:NaN}])
        assert.throws(()=>selectCompute({...grant,...edit},work,resources));
    assert.throws(()=>selectCompute(grant,work,[resources[0],resources[0]]));
    assert.throws(()=>selectCompute({...grant,boundary:'self-host-only'},work,[{...resources[5],kind:['serverless']}]));
    assert.throws(()=>selectCompute(grant,{...work,revision:42},[{...resources[0],revision:42}]));
    assert.equal(selectCompute({...grant,order:'priority'},work,resources).resource.id,'wasm');
});
test('a portable pin cannot restore a revoked grant, unknown model or endpoint',()=>{
    const first=exportPin(work,resources[0]),second=exportPin(work,resources[2]);
    const original=updatePin(null,first,grant,resources);
    const next=updatePin(original,second,grant,resources);
    assert.equal(updatePin(next,'rollback',grant,resources).current,first);
    assert.throws(()=>updatePin(next,'rollback',{...grant,approved:['docker-cpu']},resources));
    assert.throws(()=>importPin(second,{...grant,boundary:'device-only'},resources));
    for(const edit of [{version:2},{endpoint:'bad'},{revision:'mutated'},{resource:'missing'},{kind:'dedicated'}])
        assert.throws(()=>importPin(JSON.stringify({...JSON.parse(first),...edit}),grant,resources));
    assert.equal(next.current,second);
});
for(const resource of resources.slice(4)){
    test(resource.kind+' lifecycle and one dispatch',async()=>{
        const job={grant,work,resource,manifest:json,ttlMs:2000,readyMs:500,idleMs:250,authorize:async()=>true};
        let opened=0,stopped=0;
        const wire=endpoint();
        const provider={async reserve(req){
            opened++;
            assert.equal(req.maxMicros,0);
            return {connection:wire,attest:async()=>true,ready:async()=>true,stop:async()=>{stopped++;}};
        }};
        const result=await withCompute(job,provider,signal,async(binding,abort)=>{
            const s=await binding.run('orbit',input,abort);
            assert.throws(()=>binding.run('orbit',input,abort),/grant/);
            return new Response(s).text();
        });
        assert.match(result,/ok/);
        assert.equal(wire.calls(),1);
        await assert.rejects(withCompute({...job,authorize:async()=>false},provider,signal,async()=>{}));
        await assert.rejects(withCompute({...job,resource:{...resource,costMicros:10},grant:{...grant,maxMicros:10}},provider,signal,async()=>{}));
        assert.equal(opened,1);
        await assert.rejects(withCompute(job,{reserve:async()=>{throw Error('quota');}},signal,async()=>{}),/quota/);
        await assert.rejects(withCompute(job,{reserve:async req=>({...await provider.reserve(req),ready:async()=>false})},signal,async()=>{}),/ready/);
        await assert.rejects(withCompute({...job,idleMs:10},provider,signal,()=>new Promise(()=>{})),{name:'AbortError'});
        const abort=new AbortController();
        await assert.rejects(withCompute(job,provider,abort.signal,async()=>{abort.abort();}),{name:'AbortError'});
        const acquired=new AbortController();
        await assert.rejects(withCompute(job,{reserve:async req=>{
            const lease=await provider.reserve(req);
            acquired.abort();
            await new Promise(done=>setTimeout(done,15));
            return lease;
        }},acquired.signal,async()=>{}),{name:'AbortError'});
        await new Promise(done=>setTimeout(done,30));
        const keepAlive=setTimeout(()=>{},250);
        try{
            await assert.rejects(withCompute({...job,readyMs:20},{reserve:async req=>({
                ...await provider.reserve(req),ready:()=>new Promise(()=>{})
            })},signal,async()=>{}),{name:'TimeoutError'});
        }finally{clearTimeout(keepAlive);}
        assert.equal(stopped,opened);
        assert.equal(wire.calls(),1);
    });
}
test('all four stock pins use the same screened provider path, single use and revocation',async()=>{
    for(const p of generationProfiles){
        const model={...work,model:p.id,revision:p.decoder.sha256};
        const pool=resources.slice(4).map(r=>({...r,model:p.id,revision:model.revision}));
        const {resource}=selectCompute(grant,model,pool);
        const manifest=JSON.stringify(p);
        let active=true,opened=0,stopped=0,sent=0;
        const job={grant,work:model,resource,manifest,authorize:async target=>active&&target.resource.kind==='dedicated',
                   ttlMs:2000,idleMs:400,readyMs:500};
        const provider={async reserve(req){
            opened++;
            assert.equal(req.target.resource.model,p.id);
            return {ready:async()=>true,stop:async()=>{stopped++;},attest:async pin=>pin.sha256===p.decoder.sha256,
                connection:{authorized:async()=>true,send:async(path,init)=>{
                    if(path==='/models')return Response.json({data:[{id:p.alias}]});
                    sent++;
                    assert.equal(JSON.parse(init.body).model,p.alias);
                    return new Response('data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
                }}};
        }};
        await assert.rejects(withCompute({...job,manifest:JSON.stringify({...p,alias:'mutated'})},provider,signal,async()=>{}));
        await assert.rejects(withCompute(job,provider,signal,async binding=>{
            const stream=await binding.run(p.alias,input);
            active=false;
            return new Response(stream).text();
        }),/revoked/);
        assert.deepEqual([opened,stopped,sent],[1,1,1]);
    }
});
