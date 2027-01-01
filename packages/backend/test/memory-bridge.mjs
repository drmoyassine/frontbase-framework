import assert from 'node:assert/strict';
import { memoryBridge, workspaceMemoryResolver } from '../dist/api/memory-bridge.js';
import { KeyValueStore } from '../dist/api/store.js';
import { workspaceDefinition } from '../dist/api/agent-revisions.js';
import { migrateUp } from '../dist/db/migrations.js';
import { offlineDatabase } from './offline-database.mjs';
import { runBrowserAgentTurn } from '@frontbase/agent/browser-turn';
import { runHostedWorkspaceHarness } from '../dist/api/routes/workspace-harness.js';
import { validMemoryPreset } from '@frontbase/agent/control-plane';

const {db,dispose}=await offlineDatabase();
try{
    await migrateUp(db);
    const secret=crypto.randomUUID();
    const bridge=await memoryBridge(db,secret);
    const tenant='_root',kv=new KeyValueStore(db,tenant);
    const destinations=['browser','docker','remote'];
    const preset={preset:'record',space:'work',source:'inventory',entity:'job'};
    const profile={name:'Service',systemPrompt:'Answer using the given job reference.',tools:[],skills:[],context:{memory:preset}};
    for(const wrong of [{...preset,record:'x'},{...preset,space:''},{preset:'shared',space:'y'},{preset:'personal',space:'a',owner:'user'}])
        assert(!validMemoryPreset(wrong));
    async function publish(id,revision){
        const definition=workspaceDefinition(profile,tenant);
        assert(definition);
        await kv.setJson('agent-definition:workspace-frontagent-profile-v1:'+id,
            {version:revision,revisions:[{revision,definition,publishedAt:new Date().toISOString()}]},new Date().toISOString());
    }
    const owner='dispatch',peer='operator';
    await publish(owner,1);await publish(peer,2);
    let record='job-1',current=owner,actor=true,agent=true,remote=true;
    const assignments={
        async currentRecord({tenant,workspace,preset}){
            return {...preset,tenant,workspace,record};
        },
        async actorGrant({scope,actor:user}){
            return actor?{actor:user,scope,access:'write',destinations}:null;
        },
        async agentGrant({scope,agent:profile}){
            return agent?{agent:profile,scope,access:'write',destinations:remote?destinations:['browser','docker']}:null;
        },
    };
    const resolve=subject=>workspaceMemoryResolver(db,async()=>({tenant,user:{role:'owner',id:subject()}}),assignments);
    const from=resolve(()=>current),to=resolve(()=>peer);
    let generation='one',online=true;
    const device=async()=>online?{id:'enrolled',generation}:null;
    const permit=await bridge.issue(from,device);
    assert(permit);
    const renewed=await bridge.issue(from,device,permit.expires-1000);
    assert.equal(renewed.slot,permit.slot);
    assert.notEqual(renewed.seal,permit.seal);
    assert.equal(await bridge.exchange(from,device,{...permit,expires:renewed.expires}).load('reference'),'denied');
    const edit=(text,base=0)=>({op:crypto.randomUUID(),base,key:'reference',value:text?{kind:'fact',text}:null});
    const change=edit('Reference 7162');
    const exchange=bridge.exchange(from,device,permit);
    assert.equal(await exchange.save(change),'accepted');
    assert.equal(await exchange.save(change),'accepted');
    assert.equal((await exchange.load(change.key)).text,change.value.text);
    assert.equal(await exchange.save(edit('Other value')),'conflict');
    // Real authenticated app registration with a model boundary capture.
    const {createApiApp}=await import('../dist/api/app.js');
    const calls=[];
    const app=await createApiApp({
        makeRunner:async()=>db,sessionSecret:secret,workspaceMemory:async ({tenant,user})=>
            tenant==='_root'&&user===owner?{...assignments,key:'reference'}:null,
        resolvePrincipal:async req=>({tenant,user:{role:'owner',id:req.headers.get('user')}}),
        workspaceAI:{model:'qwen3.5-0.8b',hosted:true,async run(_,payload){
            calls.push(payload);
            return new Response('data: {"choices":[{"index":0,"delta":{"content":"verified"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n').body;
        }},
    });
    const origin='https://fixture.invalid';
    const call=(path,user=owner,body)=>app.fetch(new Request(origin+'/api/edge-workspace-models/'+path,{
        method:body?'POST':'GET',headers:{origin,user,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,
    }));
    const live=await call('linked-memory?key=unrelated');
    assert.equal(live.status,200);
    assert.match(live.headers.get('cache-control'),/no-store/);
    assert.deepEqual((await live.json()).fact,change.value);
    assert.equal((await call('linked-memory',peer)).status,403);
    assert.deepEqual(await (await call('linked-memory?history=1')).json(),{history:[]});
    const chat={source:'binding:local-edge',model:'qwen3.5-0.8b',harness:true,
        messages:[{role:'user',content:'Private text'},{role:'assistant',content:'Earlier reply'},
            {role:'user',content:'Give the current job reference.'}]};
    const output=await call('chat',owner,chat);
    assert.equal(output.status,200);
    assert.match(await output.text(),/verified/);
    assert.equal(calls.length,1);
    assert.match(JSON.stringify(calls[0]),/Reference 7162/);
    assert.doesNotMatch(JSON.stringify(calls[0]),/Private text|Earlier reply|inventory|workspace.dispatch/);
    actor=false;
    assert.equal((await call('linked-memory')).status,403);
    assert.equal((await call('chat',owner,chat)).status,403);
    assert.equal(calls.length,1);
    actor=true;
    const requests=[];
    const complete=async(url,init)=>{
        requests.push(await new Request(url,init).json());
        const data=JSON.stringify({choices:[{index:0,delta:{content:'7162'},finish_reason:null}]});
        return new Response('data: '+data+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
    };
    for(const destination of destinations){
        const link=await bridge.transfer(from,to,change.key,destination);
        assert(link);
        const messages=[{role:'user',content:'Other case 4031'},{role:'assistant',content:'Other response 8912'},
            {role:'user',content:'What is the current reference?'}];
        const response=destination==='browser'?await runBrowserAgentTurn({...profile,messages,memory:link.memory,complete,
            context:{fragments:[{section:'retrieved',text:'Stale content 7922'}]},
            signal:AbortSignal.timeout(5000)}):await runHostedWorkspaceHarness({
                request:new Request('https://fixture.invalid/workspace'),modelId:'fixture',complete,
                dispatch:async()=>Response.json({profile,tools:[],skills:[]}),messages,memory:link.memory,
                toolCalling:false,inferenceDestination:destination});
        assert.match(await response.text(),/7162/);
        const payload=JSON.stringify(requests.at(-1));
        assert(payload.includes('Reference 7162'));
        assert(!/job-1|workspace.operator|dispatch|enrolled|inventory|Other case 4031|Other response 8912|Stale content 7922/.test(payload));
        link.close();
    }
    assert.equal(requests.length,3);
    const link=await bridge.transfer(from,to,change.key,'remote');
    assert.equal(await link.memory.source.read(link.memory.recipient,'browser',AbortSignal.timeout(5000)),null);
    const different=workspaceMemoryResolver(db,async()=>({tenant,user:{role:'owner',id:peer}}),{
        ...assignments,currentRecord:async ctx=>({...await assignments.currentRecord(ctx),record:'unrelated'}),
    });
    assert.equal(await bridge.transfer(from,different,change.key,'browser'),null);
    const sender=await bridge.transfer(from,to,change.key,'browser');
    current=peer;
    assert.equal(await sender.memory.source.read(sender.memory.recipient,'browser',AbortSignal.timeout(5000)),null);
    current=owner;
    sender.close();
    const read=()=>link.memory.source.read(link.memory.recipient,'remote',AbortSignal.timeout(5000));
    assert.deepEqual(await read(),change.value);
    remote=false;
    assert.equal(await read(),null);
    assert.equal(await bridge.transfer(from,to,change.key,'remote'),null);
    remote=true;
    for(const [disable,enable] of [
        [()=>generation='two',()=>generation='one'],[()=>online=false,()=>online=true],
        [()=>current=peer,()=>current=owner],[()=>record='job-2',()=>record='job-1'],
        [()=>actor=false,()=>actor=true],[()=>agent=false,()=>agent=true],
    ]){
        disable();
        assert.equal(await exchange.load(change.key),'denied');
        assert.equal(await exchange.save(edit(null,1)),'denied');
        enable();
    }
    for(const mutation of [{expires:permit.expires+1000},{slot:'1'.repeat(64)},{seal:'0'.repeat(64)},{writable:false}]){
        assert.equal(await bridge.exchange(from,device,{...permit,...mutation}).load(change.key),'denied');
    }
    assert.equal(await bridge.issue(from,device,Date.now()-1),null);
    const old=await bridge.transfer(from,to,change.key,'browser');
    assert.equal(await exchange.save(edit(null,1)),'accepted');
    assert.equal(await old.memory.source.read(old.memory.recipient,'browser',AbortSignal.timeout(5000)),null);
    await publish(owner,3);
    assert.equal(await exchange.save(edit('Stale',2)),'denied');
    assert.equal(await exchange.load(change.key),'denied');
    old.close();link.close();
    console.log('Memory bridge passed. Three intercepted transfers, live revocation, deletion, signed device replay and published revision binding.');
}finally{await dispose();}
