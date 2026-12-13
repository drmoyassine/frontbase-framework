import assert from 'node:assert/strict';
import { Phase2Store } from '../dist/db/phase2-store.js';
import { r2Fixture } from '../../edge-infra/test/r2-fixture.mjs';
import { createNativeR2Storage, NATIVE_R2_PROVIDER_ID, sqliteRunner, issueSession, createResolvePrincipal } from '@frontbase/edge-infra';
import { createApiApp, migrateUp } from '../dist/index.js';
import { UserStore } from '../dist/db/users.js';
import { createSecretCipher } from '../dist/db/secret-cipher.js';
import { TenantStore } from '../dist/db/tenants.js';
import { observedFetch } from './full-calls.mjs';

const db=sqliteRunner(':memory:');
await migrateUp(db);
const now=()=> '2026-12-13T00:00:00.000Z';
const tenants=new TenantStore(db);
const accounts=t=>new UserStore(db,t);
const secret='test-cloud-project-cookie-secret-local';
const deps={makeRunner:async()=>db, now, sessionSecret:secret,userStoreFor:accounts,
    resolvePrincipal:createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'}),
    externalFetch:async()=>{throw Error('unexpected external request')}};
const bridge=createNativeR2Storage(r2Fixture(),secret);
const cloud=await createApiApp({...deps,cloudMode:true,storageProviderFor:bridge.providerFor,
    envServices:{queue:{provider:'qstash',token:'q-token',signingKey:'sig_cur',nextSigningKey:'sig_next'},
        publicUrl:'https://example.test',queueCallbackSecret:'project-test-secret'}});
const self=await createApiApp({...deps,cloudMode:false});
async function actor(tenant,role) {
    const email=role+'@'+tenant+'.test';
    const {id}=await accounts(tenant).createUser({email,role,passwordHash:'test',now:now()});
    const jwt=await issueSession({sub:id,email,role,tenant_slug:tenant,session_version:0},secret,Math.floor(Date.now()/1000));
    return {id,cookie:'frontbase_session='+jwt};
}
const req=(who,method,path,body,project,app=cloud)=>observedFetch(app,new Request('https://example.test'+path,{
    method,headers:{cookie:who?.cookie??'','content-type':'application/json',...(project?{'X-Project-Id':project}:{})},
    body:JSON.stringify(body),
}));
async function call(who,method,path,body,project,status=200) {
    const res=await req(who,method,path,body,project);
    assert.equal(res.status,status,method+' '+path+' expected '+status+' got '+res.status);
    return res.json();
}
try {
    for (const t of ['atlas','beta']) await tenants.createTenant(t,t,now());
    const owner=await actor('atlas','owner'), editor=await actor('atlas','editor'), other=await actor('beta','owner');
    const projects='/api/projects', me='/api/tenants/me';
    for(const path of [projects,me]) {
        assert.equal((await req(null,'GET',path)).status,401);
        assert.equal((await req(owner,'GET',path,undefined,undefined,self)).status,404);
    }
    await call(editor,'PUT',me,{name:'Bad'},null,403);
    await call(owner,'PUT',me,{settings:{plan:'pro'}},null,422);
    assert.equal((await call(owner,'PUT',me,{name:'Atlas Lab',settings:{timezone:'Asia/Kuwait'}})).success,true);
    assert.equal((await call(editor,'GET',me)).tenant.settings.timezone,'Asia/Kuwait');
    assert.equal((await call(other,'GET',me)).tenant.name,'beta');
    assert.equal((await call(owner,'GET',projects)).projects[0].is_default,true);
    await call(owner,'DELETE',projects+'/default',undefined,null,409);
    await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
        ['atlas','_limits',JSON.stringify({projects:2}),now()]);
    await call(editor,'POST',projects,{name:'Denied'},null,403);
    const created=await Promise.all(['One','Two'].map(name=>req(owner,'POST',projects,{name})));
    assert.deepEqual(created.map(r=>r.status).sort(),[200,402]);
    const {project:{id}}=await created.find(r=>r.ok).json();
    const item=projects+'/'+id;
    assert.equal((await call(owner,'PATCH',item,{name:'Lab'})).project.name,'Lab');
    await call(other,'PATCH',item,{name:'Wrong'},null,404);
    await call(editor,'PATCH',item,{name:'Wrong'},null,403);
    await call(other,'GET',item+'/members',undefined,null,404);
    await call(owner,'POST',item+'/members',{user_id:other.id,role:'admin'},null,404);
    await call(owner,'POST',item+'/members',{user_id:owner.id,role:'viewer'},null,404);
    assert.equal((await call(editor,'GET',projects)).projects.length,1);
    await call(editor,'GET','/api/pages/',undefined,id,404);
    await call(owner,'POST',item+'/members',{user_id:editor.id,role:'viewer'});
    assert.equal((await call(owner,'GET',item+'/members')).members.find(m=>m.user_id===editor.id).role,'viewer');
    await call(editor,'PUT','/api/project/',{name:'Denied'},id,403);
    await call(owner,'PUT','/api/project/',{name:'Primary'});
    await call(owner,'PUT','/api/project/',{name:'Secondary'},id);
    assert.equal((await call(editor,'GET','/api/project/',undefined,id)).name,'Secondary');
    assert.equal((await call(owner,'GET','/api/project/')).name,'Primary');
    await call(owner,'POST','/api/pages/',{name:'Draft',slug:'draft'},id,201);
    assert.equal((await call(editor,'GET','/api/pages/',undefined,id)).data.length,1);
    assert.equal((await call(owner,'GET','/api/pages/')).data.length,0);
    await call(other,'GET','/api/pages/',undefined,id,404);
    await call(owner,'DELETE',item+'/members/'+editor.id);
    await call(editor,'GET','/api/project/',undefined,id,404);
    // Resource access must survive neither header omission nor revocation.
    const endpoint='/api/storage/signed-url?bucket=files&path=same.txt&provider_id='+NATIVE_R2_PROVIDER_ID;
    const signed=async project=>(await call(owner,'GET',endpoint,undefined,project)).signedUrl;
    const partition='atlas:project:'+id;
    for(const [tenant,content] of [['atlas','public site'],[partition,'draft site']]) {
        await bridge.providerFor(tenant).put({bucket:'files',key:'same.txt',bytes:new TextEncoder().encode(content),contentType:'text/plain'});
    }
    const redeem=async project=>(await bridge.fetchAccess(new Request(await signed(project)))).text();
    assert.equal(await redeem(id),'draft site');
    assert.equal(await redeem(null),'public site');
    await call(other,'GET',endpoint,undefined,id,404);
    await call(editor,'GET',endpoint,undefined,id,404);
    await call(owner,'GET',endpoint,undefined,partition,404);

    // Edge inventory is an explicit, revocable projection. There is no
    // authority to access a shared engine's config or mutate the original.
    const engines='/api/edge-engines/';
    const primary=await call(owner,'POST',engines,{name:'Primary engine',url:'https://main.example.test'},null,201);
    const secondary=await call(owner,'POST',engines,{name:'Lab engine',url:'https://lab.example.test'},id,201);
    assert.ok((await call(owner,'GET',engines,undefined,id)).some(e=>e.id===secondary.id));
    assert.ok(!(await call(owner,'GET',engines)).some(e=>e.id===secondary.id));
    const inventory=item+'/edge-resources';
    await call(owner,'POST',inventory,{resource_id:primary.id});
    await call(owner,'POST',inventory,{resource_id:secondary.id},null,404);
    await call(owner,'POST',item+'/members',{user_id:editor.id,role:'viewer'});
    assert.deepEqual(await call(editor,'GET',inventory),{
        granted:[{id:primary.id,kind:'engine',name:'Primary engine'}],available:[]});
    await call(owner,'DELETE',engines+primary.id,undefined,id,404);
    await call(owner,'DELETE',inventory+'/'+primary.id);
    assert.deepEqual((await call(editor,'GET',inventory)).granted,[]);
    await call(owner,'DELETE',item+'/members/'+editor.id);
    await call(editor,'GET',inventory,undefined,null,404);

    const settings='/api/agent/settings';
    await call(owner,'PUT',settings,{general:{max_tokens:777}},id);
    assert.equal((await call(owner,'GET',settings,undefined,id)).settings.general.max_tokens,777);
    assert.notEqual((await call(owner,'GET',settings)).settings.general.max_tokens,777);
    await call(editor,'GET',settings,undefined,id,404);
    const visitorId=crypto.randomUUID();
    for(const tenant of ['atlas','beta',partition]) {
        await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
            [tenant,'agent_profiles',JSON.stringify([{id:visitorId,name:'Visitor',visitor_instructions:tenant}]),now()]);
    }
    const hosted=await createApiApp({...deps,cloudMode:true,requestTenant:async()=> 'atlas'});
    const visitor='/api/frontagent/visitor/'+visitorId;
    assert.equal((await (await req(null,'GET',visitor,undefined,null,hosted)).json()).instructions,'atlas');
    assert.equal((await req(null,'GET',visitor+'?tenant=beta',undefined,null,hosted)).status,404);
    assert.equal((await req(null,'GET',visitor,undefined,id,hosted)).status,404);
    assert.equal((await req(null,'GET',visitor,undefined,null,cloud)).status,404);
    const execute='/api/data/execute';
    const request={fetchStrategy:'proxy',datasourceId:'atlas'};
    await call(null,'POST',execute,request,id,404);
    await call(other,'POST',execute,request,id,404);
    await call(owner,'POST',execute,request,id,403);
    await call(owner,'POST','/api/project/site-configuration/publication/activate/',{},id,409);

    const drafts='/api/actions/drafts';
    const graph={name:'Same name',nodes:[{id:'a',name:'Start',type:'trigger',inputs:[],outputs:[],position:{x:0,y:0}}],edges:[]};
    const flow=await call(owner,'POST',drafts,graph,id,201);
    const mainFlow=await call(owner,'POST',drafts,graph,null,201);
    assert.notEqual(flow.id,mainFlow.id);
    await call(owner,'GET',drafts+'/'+mainFlow.id,undefined,id,404);
    await call(owner,'GET',drafts+'/'+flow.id,undefined,null,404);
    assert.deepEqual((await call(owner,'GET',drafts,undefined,id)).drafts.map(d=>d.id),[flow.id]);
    const jobs=new Phase2Store(db,partition);
    const receive=async (tenant,executionId,workflowId=flow.id)=>{
        const response=await cloud.fetch(new Request('https://example.test/api/system/queue/receive',{
            method:'POST',headers:{'x-frontbase-callback-secret':'project-test-secret'},
            body:JSON.stringify({type:'execution',tenant,executionId,workflowId}),
        }));
        assert.equal(response.status,200);
        return response.json();
    };
    await jobs.createExecution('job1',flow.id,'manual',now());
    assert.equal((await receive('atlas','job1')).skipped,true);
    assert.equal((await receive(partition,'job1',mainFlow.id)).skipped,true);
    assert.equal((await jobs.getExecution('job1')).status,'running');
    assert.deepEqual(await receive(partition,'job1'),{ok:true});
    assert.equal((await jobs.getExecution('job1')).status,'completed');
    const exported=async project=>{
        const response=await req(owner,'GET','/api/actions/executions/export',undefined,project);
        assert.equal(response.status,200);
        return response.text();
    };
    assert.match(await exported(id),/job1/);
    assert.doesNotMatch(await exported(null),/job1/);
    await jobs.createExecution('job2',flow.id,'manual',now());
    for(const t of ['atlas','beta']) {
        await db.exec('INSERT INTO datasources(id,tenant_slug,name,kind,config,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
            [t,t,'Source','sql','private-test-value',now(),now()]);
        await db.exec('INSERT INTO edge_resources(id,tenant_slug,name,kind,config,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
            [t,t,'Account','provider','private-test-value',now(),now()]);
    }
    for (const kind of ['datasources','connected-accounts']) {
        const path=item+'/'+kind;
        await call(owner,'POST',path,{resource_id:'beta'},null,404);
        await call(owner,'POST',path,{resource_id:'atlas'});
        const data=await call(owner,'GET',path);
        assert.deepEqual(data.granted.map(x=>x.id),['atlas']);
        assert.equal(JSON.stringify(data).includes('private-test-value'),false);
        await call(editor,'GET',path,undefined,null,403);
        await call(owner,'DELETE',path+'/atlas');
        assert.equal((await call(owner,'GET',path)).granted.length,0);
    }
    await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
        [partition,'wp_import:local',JSON.stringify({id:'local',status:'completed'}),now()]);
    await call(owner,'GET','/api/sync/wordpress/import/local/',undefined,null,404);
    await call(owner,'GET','/api/sync/wordpress/import/local/',undefined,id);
    await call(owner,'POST','/api/sync/wordpress/import/',{datasource_id:'atlas',options:{postTypes:['post']}},id,404);
    // The secondary project's database resolver must check BOTH grants.
    const cipher=await createSecretCipher(secret);
    const config=await cipher.encrypt(JSON.stringify({provider_account_id:'atlas',url:'https://example.test',serviceKey:'fake-secret'}));
    await db.exec("UPDATE datasources SET kind='supabase',config=? WHERE tenant_slug=? AND id=?",[config,'atlas','atlas']);
    const connections=async()=> (await call(owner,'GET','/api/database/connections/',undefined,id)).data.supabase;
    assert.equal((await connections()).connected,false);
    await call(owner,'POST',item+'/datasources',{resource_id:'atlas'});
    assert.equal((await connections()).connected,false);
    await call(owner,'POST',item+'/connected-accounts',{resource_id:'atlas'});
    const connection=await connections();
    assert.equal(connection.connected,true);
    assert.equal(JSON.stringify(connection).includes('fake-secret'),false);
    await call(owner,'DELETE',item+'/connected-accounts/atlas');
    assert.equal((await connections()).connected,false);
    await call(owner,'DELETE',item+'/datasources/atlas');
    const master=await actor('_root','master_admin');
    const audit=JSON.stringify([{user_id:owner.id,action:'LOGIN_SUCCESS',created_at:now()}]);
    await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',['atlas','auth_security_audit',audit,now()]);
    const directory=await call(master,'GET','/api/admin/tenants/');
    const stats=directory.tenants.find(t=>t.slug==='atlas');
    assert.equal(stats.owner_last_login_at,now());
    assert.equal(stats.project_count,2);
    assert.equal(stats.active_resources.pages,1);
    assert.equal(stats.active_resources.app_users,null);
    assert.equal((await call(master,'GET','/api/admin/tenants/atlas')).tenant.project_id,'default');
    await call(other,'DELETE',item,undefined,null,404);
    await call(owner,'DELETE',item);
    assert.equal((await receive(partition,'job2')).skipped,true);
    assert.equal((await jobs.getExecution('job2')).status,'running');
    await call(owner,'GET',endpoint,undefined,id,404);
    await call(owner,'GET','/api/project/',undefined,id,404);
    assert.equal((await call(owner,'GET',projects)).projects.length,1);
    const invitePath='/api/tenants/me/invites';
    const extra=await call(owner,'POST',projects,{name:'Test project'});
    const nextId=extra.project.id;
    const shared=await call(owner,'POST',invitePath,{email:'new-joiner@example.test',role:'editor',project_ids:[nextId]},null,201);
    const token=new URL(shared.link,'https://example.test').searchParams.get('token');
    const accepted=await req(null,'POST','/api/auth/accept-invite',{token,password:'LocalFixtureTest!5490'});
    assert.equal(accepted.status,200);
    const seat={cookie:accepted.headers.get('set-cookie').split(';')[0]};
    assert.deepEqual((await call(seat,'GET',projects)).projects.map(p=>p.id),[nextId]);
    await call(seat,'GET','/api/pages/',undefined,null,404);
    await call(seat,'GET','/api/pages/',undefined,nextId);
    for(const path of [settings,endpoint,'/api/themes/','/api/project/templates/status/']) {
        await call(seat,'GET',path,undefined,null,404);
    }
    await call(seat,'POST',execute,request,null,404);
    await call(seat,'GET',settings,undefined,nextId);
    await call(owner,'POST',invitePath,{email:'owner@beta.test',role:'editor'},null,409);
    console.log('Cloud workspace and project isolation: PASS');
} finally {db.close();}
