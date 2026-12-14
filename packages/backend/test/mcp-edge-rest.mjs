import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp } from '../dist/api/app.js';
import { migrateUp } from '../dist/db/migrations.js';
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
        {method,headers:{origin,tenant,role,'X-Frontbase-ID':'1','content-type':'application/json'},body:data?JSON.stringify(data):undefined}));
}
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

test('central catalog only exposes metadata and fails closed on subscription, stale hash or invalid metadata',async()=>{
    let access='paid';
    const req=await setup(async url=>{
        assert.equal(String(url),'https://frontbase-marketplace.frontbase.workers.dev/v1/catalog');
        return Response.json({version:1,templates:[],packages:[{...pkg,access,mode:'simulation',
            pricing:'monthly',summary:'Example',tools:[]}]});
    });
    const listing=await (await req('/api/mcp-marketplace')).json();
    assert.equal(listing.packages[0].url,undefined);
    assert.equal(listing.packages[0].access,'paid');
    const cmd={action:'deploy',provider:'local',central:'yes',id:pkg.id,sha256:pkg.sha256};
    assert.equal((await req(edge,cmd)).status,403);
    access='preview';
    assert.equal((await req(edge,{...cmd,sha256:'0'.repeat(64)})).status,403);
    assert.equal((await req(edge,cmd)).status,400); // No local service configured.
    assert.equal((await req(base,{slug:'old',name:'Old',url:'frontbase://retired/1'})).status,400);
    access='unrecognized';
    assert.equal((await req('/api/mcp-marketplace')).status,503);
});

test('linked Cloudflare releases keep a single installation through upgrade, rollback and removal',async()=>{
    let body=source,active;
    const versions=new Map();
    const sha=()=>createHash('sha256').update(body).digest('hex');
    const req=await setup(async(url,init)=>{
        const r=new Request(url,init),u=new URL(r.url);
        if(u.host==='frontbase-marketplace.frontbase.workers.dev')return Response.json({version:1,templates:[],packages:[
            {...pkg,sha256:sha(),summary:'Preview',version:body===source?'1.0.0':'1.1.0',access:'preview',pricing:'monthly',mode:'simulation',tools:[]}]});
        if(u.host==='app.frontbase.dev'){
            const input=await r.json();
            if(input.action==='release')return new Response(body);
            if(input.action==='access')return Response.json({allowed:true});
            return Response.json({...input,plan:'free',activated:new Date().toISOString()});
        }
        if(u.host.endsWith('.workers.dev')){
            const {worker,env}=versions.get(active);
            return worker.fetch(r,env,{});
        }
        assert.equal(u.host,'api.cloudflare.com');
        if(r.method==='PUT'){
            const data=await r.formData();
            const code=await data.get('package.mjs').text();
            const meta=JSON.parse(await data.get('metadata').text());
            const wrapper=(await data.get('worker.mjs').text()).replace('./package.mjs','data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
            active=crypto.randomUUID();
            versions.set(active,{worker:(await import('data:text/javascript;base64,'+Buffer.from(wrapper).toString('base64'))).default,env:{MCP_KEY:meta.bindings[0].text}});
        }
        if(u.pathname.endsWith('/deployments')){
            if(r.method==='POST')active=(await r.json()).versions[0].version_id;
            return Response.json({success:true,result:{deployments:[{versions:[{version_id:active,percentage:100}]}]}});
        }
        return Response.json({success:true,result:{subdomain:'fixture'}});
    });
    const activate=await req('/api/frontbase-id',{action:'activate',code:'a'.repeat(32)+'.'+'b'.repeat(48)},'_root','master_admin');
    assert.equal(activate.status,200,await activate.clone().text());
    await req('/api/edge-providers/',{provider:'cloudflare',name:'CF',config:{account_id:'a'.repeat(32),api_token:'cf-fixture'}});
    const provider=(await (await req(edge)).json()).providers[0].id;
    const deployed=await req(edge,{action:'deploy',provider,id:pkg.id,central:'yes',sha256:sha()});
    assert.equal(deployed.status,201,await deployed.clone().text());
    const {id}=await deployed.json(),original=active;
    body+='\n// second revision';
    const change={action:'update',server:id,expected:pkg.sha256,target:sha()};
    assert.equal((await req(edge,change,'other')).status,404);
    assert.equal((await req(edge,change)).status,200);
    assert.notEqual(active,original);
    assert.equal((await req(edge,change)).status,409);
    assert.equal((await req(edge,{action:'rollback',server:id,expected:sha(),target:pkg.sha256})).status,200);
    assert.equal(active,original);
    assert.equal((await req(edge,{action:'remove',server:id})).status,200);
});
