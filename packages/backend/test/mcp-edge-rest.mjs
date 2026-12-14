import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp } from '../dist/api/app.js';
import { migrateUp } from '../dist/db/migrations.js';
import { methods, schemas } from '../dist/api/ads-v26.js';
import { adsRest, resolveAds } from '../dist/api/ads-rest.js';

const customer='1234567890';
test('every v26 method resolves to a fixed route and traverses MCP with a simulated transport', async()=>{
    assert.equal(Object.keys(methods).length,177);
    const calls=[];
    let plan;
    const client=adsRest(customer,'fixture',async(url,init)=>{
        calls.push(new Request(url,init));
        return Response.json({fixture:true});
    },async p=>{plan=p;});
    const handler=client.integration.handler({tenant:'a',authenticate:async()=>({
        tenant:'a',subject:'b',permissions:['ads.catalog','ads.read','ads.propose'],
    }),approve:async()=>true});
    async function tool(name,args) {
        const rpc=await (await handler(new Request('https://example.com',{method:'POST',headers:{'content-type':'application/json'},
            body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}))).json();
        assert.ok(rpc.result?.structuredContent,JSON.stringify([args,rpc]));
        return rpc.result.structuredContent;
    }
    for(const [method,m] of Object.entries(methods)) {
        const parameters={};
        for(const [k,p] of Object.entries(m.parameters)){
            if(k==='customerId')continue;
            parameters[k]=p.pattern?.slice(1,-1).replaceAll('[^/]+','42').replace('customers/42','customers/'+customer)??'1';
        }
        if(m.request)assert.ok(schemas[m.request]);
        const args={method,parameters,body:{}};
        const route=resolveAds(customer,args);
        const {tool:name}=await tool('ads_catalog',{method});
        const count=calls.length;
        await tool(name,args);
        if(name==='ads_propose'){
            assert.equal(calls.length,count);
            assert.equal(plan.action,method);
            await client.apply(plan);
        }
        assert.equal(calls.length,count+1);
        assert.equal(calls.at(-1).url,'https://googleads.googleapis.com/'+route.path);
        assert.equal(calls.at(-1).method,m.verb);
    }
    assert.equal(calls.length,177);
    const method='googleads.customers.campaigns.mutate';
    for (const input of [{method,parameters:{customerId:'0000000000'}},{method,parameters:{access_token:'x'}},
        {method,body:{customerId:'0000000000'}},{method:'constructor'},{method:'googleads.customers.operations.delete',
            parameters:{name:'customers/1234567890/operations/..'}}])
        assert.throws(()=>resolveAds(customer,input));
});

const origin='https://workspace.example', base='/api/mcp-servers', edge=base+'/marketplace/edge';
const source='export default { async fetch(request) { const rpc=await request.json(); return Response.json({id:rpc.id,jsonrpc:"2.0",result:{tools:[{name:"echo"}]}}); } };';
const pkg={id:'fixture',version:'1.0.0',title:'Fixture',url:'https://cdn.example.org/package.mjs',
    sha256:createHash('sha256').update(source).digest('hex')};
async function setup(transport){
    const db=sqliteRunner(':memory:');
    await migrateUp(db);
    const app=await createApiApp({makeRunner:async()=>db, sessionSecret:'fixture-abc-012345678900-abcdefghijklm',
        resolvePrincipal:async r=>({user:{id:'owner',role:r.headers.get('role')},tenant:r.headers.get('tenant')}),
        mcpEdgeCatalog:JSON.stringify([pkg]),externalFetch:transport});
    return (path,data,tenant='_root',role='owner',method=data?'POST':'GET')=>app.fetch(new Request(origin+path,
        {method,headers:{origin,tenant,role,'content-type':'application/json'},body:data?JSON.stringify(data):undefined}));
}
test('simulation survives proposal review, never calls external transport, rejects replay',async()=>{
    let count=0;
    const req=await setup(async()=>{count++;throw Error();});
    const created=await req(base,{name:'sim',slug:'sim',url:'frontbase://google-ads-rest/0.1.0/simulation'});
    assert.equal(created.status,201,await created.clone().text());
    const {id}=await created.json();
    const profile='/api/edge-workspace-models/profile',name='mcp:'+id+':ads_propose';
    const granted=await req(profile,{name:'Tester',systemPrompt:'Test',tools:[name],skills:[]},'_root','owner','PUT');
    assert.equal(granted.status,204,JSON.stringify([id,await granted.text(),await (await req(base+'/'+id+'/tools')).text()]));
    const args={method:'googleads.customers.campaigns.mutate',body:{operations:[{remove:'customers/1234567890/campaigns/42'}]}};
    assert.match(await (await req(profile+'/tool',{name,args})).text(),/approvalRequired/);
    const review=base+'/'+id+'/search-review';
    const {plan}=await (await req(review,{action:'review'})).json();
    assert.equal(plan.currency,'Simulation');
    const apply={action:'apply',customer,id:plan.id};
    const result=await (await req(review,apply)).json();
    assert.equal(result.simulated,true);
    assert.deepEqual(result.request.body,args.body);
    assert.equal((await req(review,apply)).status,404);
    assert.equal(count,0);
});

test('Cloudflare marketplace isolates accounts, verifies digest and Worker module, cleans up on failure and removal',async()=>{
    const calls=[];
    let corrupt=true,fail=false,worker,env;
    const req=await setup(async(url,init)=>{
        const r=new Request(url,init),u=new URL(r.url);
        calls.push([r.method,u.host,u.pathname]);
        if(u.hostname==='cdn.example.org')return new Response(corrupt?'bad':source);
        if(u.hostname.endsWith('.workers.dev'))return worker.fetch(r,env,{});
        if(u.hostname!=='api.cloudflare.com')throw Error('unexpected host');
        if(r.method==='PUT'){
            const data=await r.formData();
            assert.equal(await data.get('package.mjs').text(),source);
            const meta=JSON.parse(await data.get('metadata').text());
            env={MCP_KEY:meta.bindings[0].text};
            const wrapper=(await data.get('worker.mjs').text()).replace('./package.mjs','data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
            worker=(await import('data:text/javascript;base64,'+Buffer.from(wrapper).toString('base64'))).default;
            assert.equal((await worker.fetch(new Request('https://example.com/mcp',{method:'POST'}),env,{})).status,403);
        }
        if(fail && r.method==='POST')return Response.json({success:false});
        return Response.json({success:true,result:{subdomain:'fixture'}});
    });
    const account=await req('/api/edge-providers/',{provider:'cloudflare',name:'CF',config:{account_id:'a'.repeat(32),api_token:'cf-fixture'}});
    const {providers,packages}=await (await req(edge)).json();
    assert.equal(providers.length,1,await account.text());
    assert.equal(packages[0].url,undefined);
    const cmd={action:'deploy',provider:providers[0].id,id:pkg.id,sha256:pkg.sha256};
    calls.length=0;
    assert.equal((await req(edge,cmd,'other')).status,404);
    assert.equal((await req(edge,cmd,'_root','viewer')).status,403);
    assert.equal(calls.length,0);
    assert.equal((await req(edge,cmd)).status,502);
    assert.equal(calls.length,1);
    corrupt=false;fail=true;
    assert.equal((await req(edge,cmd)).status,502);
    assert.equal(calls.at(-1)[0],'DELETE');
    fail=false;
    const deployed=await req(edge,cmd);
    assert.equal(deployed.status,201,await deployed.clone().text());
    const {id,url}=await deployed.json();
    assert.equal(url,'https://fb-mcp-'+id+'.fixture.workers.dev/mcp');
    assert.doesNotMatch(await (await req(base+'/'+id)).text(),new RegExp(env.MCP_KEY+'|cf-fixture'));
    assert.match(await (await req(base+'/'+id+'/tools')).text(),/echo/);
    assert.equal((await req(base+'/'+id,undefined,'_root','owner','DELETE')).status,409);
    assert.equal((await req(edge,{action:'remove',server:id},'other')).status,404);
    assert.equal((await req(edge,{action:'remove',server:id})).status,200);
    assert.equal(calls.at(-1)[0],'DELETE');
    assert.equal((await req(base+'/'+id)).status,404);
});
