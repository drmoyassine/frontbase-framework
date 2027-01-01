import {postgresStateRunner,sqliteRunner,issueSession,createResolvePrincipal} from '@frontbase/edge-infra';
import {createApiApp,migrateUp,cloudWorkspacePilot} from '../dist/index.js';
import {TenantStore} from '../dist/db/tenants.js';
import {UserStore} from '../dist/db/users.js';
import assert from 'node:assert/strict';
const url=process.env.FRONTBASE_PILOT_DISPOSABLE_PG;
if(url){
    const address=new URL(url);
    assert.equal(address.hostname,'127.0.0.1');
    assert.equal(address.pathname,'/pilot_test');
}
const db=url?postgresStateRunner({connectionString:url,schema:'pilot_'+crypto.randomUUID().replaceAll('-','')}):sqliteRunner(':memory:');
await migrateUp(db);
const clock=new Date().toISOString();
const now=()=>clock, secret=crypto.randomUUID()+crypto.randomUUID();
const tenantStore=new TenantStore(db),users=t=>new UserStore(db,t);
for(const t of ['atlas','beta'])await tenantStore.createTenant(t,t,now());
let calls=0;
const deps={makeRunner:async()=>db,now,sessionSecret:secret,userStoreFor:users,
resolvePrincipal:createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'}),
workspaceAI:{model:'fixture',hosted:true,async run(){calls++;throw Error('No inference allowed')}},
externalFetch:async()=>{throw Error('No network')}};
const projects=[];
const depsCloud={...deps,cloudMode:true};
const cloud=await createApiApp({...depsCloud,cloudWorkspace:{projects}});
const disabled=await createApiApp(depsCloud);
async function actor(tenant,role){
 const email=role+'@'+tenant+'.test';
 const {id}=await users(tenant).createUser({email,role,passwordHash:'test',now:now()});
 const jwt=await issueSession({sub:id,email,role,tenant_slug:tenant,session_version:0},secret,Math.floor(Date.now()/1000));
 return {id,cookie:'frontbase_session='+jwt};
}
const owner=await actor('atlas','owner'),editor=await actor('atlas','editor'),other=await actor('beta','owner');
const req=(app,user,path,body,project)=>app.fetch(new Request('https://example.test'+path,{method:body?'POST':'GET',
headers:{cookie:user?.cookie??'',origin:'https://example.test','content-type':'application/json',...(project?{'X-Project-Id':project}:{})},
body:JSON.stringify(body)}));
await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',['atlas','_limits',JSON.stringify({projects:2}),now()]);
const first=await req(cloud,owner,'/api/projects',{name:'Other project'});if(!first.ok)throw Error('setup '+first.status);
const project=(await first.json()).project.id;

const base='/api/workspace-agent',profile=base+'/profile';
{
    assert.equal(cloudWorkspacePilot(),undefined);
    assert.equal(cloudWorkspacePilot('bad',undefined,undefined,true),undefined);
    const opts=cloudWorkspacePilot(undefined,undefined,undefined,true);
    const enabled=await createApiApp({...depsCloud,cloudWorkspace:opts});
    const fresh=await req(enabled,owner,profile,undefined,project);
    assert.equal(fresh.status,200);
    const initial=await fresh.json();
    assert.equal(initial.profile.name,'Workspace Agent');
    assert.deepEqual(initial.profile.tools.sort(),['pages_get','pages_list']);
    assert.ok(initial.routingTag);
    assert.deepEqual(initial.draftAccount,{tenant:'atlas:project:'+project,user:owner.id});
    assert.deepEqual((await (await req(enabled,owner,base,undefined,project)).json()).sources,[]);
    assert.equal((await req(enabled,editor,profile,undefined,'default')).status,403);
    assert.equal((await req(enabled,other,profile,undefined,project)).status,404);
    const viewer=await actor('atlas','viewer');
    assert.equal((await req(enabled,viewer,profile,undefined,'default')).status,403);
    const verify=async (actor,projectId)=>enabled.fetch(new Request('https://example.test'+profile+'/verify',{method:'POST',
        headers:{cookie:actor.cookie,origin:'https://example.test','X-Project-Id':projectId,'x-frontbase-routing-tag':initial.routingTag}}));
    assert.equal((await verify(owner,project)).status,200);
    assert.equal((await verify(other,'default')).status,409);
    assert.equal((await verify(owner,'default')).status,409);
    // A manager can explicitly retire the implicit starter. Future GETs must respect that.
    await tenantStore.createTenant('retired','retired',now());
    const manager=await actor('retired','owner');
    const before=await (await req(enabled,manager,profile+'?catalogue=1',undefined,'default')).json();
    const save=await enabled.fetch(new Request('https://example.test'+profile+'/revisions',{
        method:'PUT',headers:{cookie:manager.cookie,origin:'https://example.test','X-Project-Id':'default','Content-Type':'application/json'},
        body:JSON.stringify({version:before.revisions.version,profile:null})}));
    assert.equal(save.status,200);
    const publish=await req(enabled,manager,profile+'/revisions',{version:(await save.json()).version,action:'publish'},'default');
    assert.equal(publish.status,200);
    const after=await (await req(enabled,manager,profile,undefined,'default')).json();
    assert.equal(after.profile,null);
    assert(!after.routingTag&&!after.draftAccount);
    console.log('PASS automatic Cloud browser agent, manager scope, isolation and explicit disable');
}
const pilot={tenant:'atlas',project,editors:[],generation:'v1'};
projects.push(pilot,{tenant:'atlas',project:'default',editors:[],generation:'v1'});
const call=async(user,path,status=200,body,method=body?'POST':'GET',scope=project,tag)=>{
    const headers={'Content-Type':'application/json',origin:'https://example.test',cookie:user?.cookie??'','X-Project-Id':scope};
    if(tag)headers['x-frontbase-routing-tag']=tag;
    const r=await cloud.fetch(new Request('https://example.test'+path,{method,headers,body:JSON.stringify(body)}));
    const text=await r.text();
    assert.equal(r.status,status,method+' '+path+' '+r.status+' '+text.slice(0,160));
    return text && (text.startsWith('{')?JSON.parse(text):text);
};
assert.equal((await req(disabled,owner,profile,undefined,project)).status,404);
const create=async(scope,title)=>(await call(owner,'/api/pages/',201,{name:'Identical',title,slug:'page'},'POST',scope)).data;
const page=await create(project,'Orchid');
const distractor=await create('default','Cedar');
const catalogue=profile+'?catalogue=1';
const studio=await call(owner,catalogue);
assert.deepEqual(studio.tools.map(t=>t.name).sort(),['local_date','pages_get','pages_list']);
const draft={name:'Atlas guide',generation:{temperature:0,topP:null,maxOutputTokens:128},systemPrompt:'Say TULIP when asked for the code word.',skills:[],tools:['pages_get'],loop:{mode:'smart'}};
const publish=async(profileValue,version)=>{
    const saved=await call(owner,profile+'/revisions',200,{version,profile:profileValue},'PUT');
    return call(owner,profile+'/revisions',200,{version:saved.version,action:'publish'});
};
const published=await publish(draft,studio.revisions.version);
const current=await call(owner,profile);
assert.equal(current.profile.systemPrompt,draft.systemPrompt);
const read=(id,tag,status=200,u=owner,p=project)=>call(u,profile+'/tool',status,{name:'pages_get',args:{id}},'POST',p,tag);
assert.equal(JSON.parse((await read(page.id,current.routingTag)).result).data.id,page.id);
await read(distractor.id,current.routingTag,422);
await read(page.id,current.routingTag,409,owner,'default');
await read(page.id,undefined,403);
await call(other,profile,404);
await call(null,profile,401);
const revoked=await publish({...draft,tools:[]},published.version);
await read(page.id,current.routingTag,409);
await read(page.id,(await call(owner,profile)).routingTag,403);
assert.equal(calls,0);
console.log('Cloud P0.1 profile, exact read, denied source and revoked revision passed.');

const manager=await actor('atlas','admin');
const settings='/api/agent/settings';
const prefs=async(u,p=project)=>(await call(u,settings,200,undefined,'GET',p)).settings;
const original=await prefs(owner);
const update={...original,general:{...original.general,temperature:0.36},scope:'user'};
await call(owner,settings,200,update,'PUT');
assert.equal((await prefs(owner)).general.temperature,0.36);
assert.deepEqual(await prefs(manager),original);
assert.deepEqual(await prefs(owner,'default'),original);
await call(owner,settings,200,undefined,'DELETE');
assert.deepEqual(await prefs(owner),original);
const saved=await call(owner,profile+'/revisions',200,{version:revoked.version,profile:{...draft,systemPrompt:'private-draft-sentinel'}},'PUT');
await call(owner,profile+'/revisions',409,{version:revoked.version,action:'publish'});
const restored=await call(owner,profile+'/revisions',200,{version:saved.version,action:'rollback',revision:published.activeRevision});
assert.equal(restored.active.systemPrompt,draft.systemPrompt);
assert.equal(restored.draft.systemPrompt,'private-draft-sentinel');
const currentGrant=(await call(owner,profile)).routingTag;
await read(page.id,current.routingTag,409);
await read(page.id,currentGrant,409,manager);
const membership=role=>call(owner,'/api/projects/'+project+'/members',200,{user_id:editor.id,role});
await membership('editor');
await call(editor,profile,403);
pilot.editors.push(editor.id);
const member=await call(editor,profile);
assert(!JSON.stringify(member).includes('private-draft-sentinel'));
assert.equal(member.revisions,undefined);
assert.deepEqual(member.tools.map(t=>t.name),['pages_get']);
await call(editor,catalogue,403);
await call(editor,profile+'/revisions',403,{version:restored.version,action:'publish'});
await call(editor,profile,403,draft,'PUT');
await call(editor,settings,403,{...update,scope:'tenant'},'PUT');
await read(page.id,currentGrant,409,editor);
assert.equal(member.draftAccount,undefined);
await read(page.id,member.routingTag,200,editor);
await call(editor,profile+'/tool',403,{name:'triggerWorkflow',args:{}},'POST',project,member.routingTag);
await call(editor,profile+'/tool',403,{name:'pages_update',args:{id:page.id,title:'NO'}},'POST',project,member.routingTag);
await membership('viewer');
await read(page.id,member.routingTag,403,editor);
await membership('editor');
pilot.generation='v2';
await read(page.id,member.routingTag,409,editor);
assert.equal((await req(cloud,owner,profile)).status,403);
await call(owner,profile,403,{...draft,tools:['list_engines']},'PUT');
const betaPilot={tenant:'beta',project:'default',generation:'v2',editors:[]};
projects.push(betaPilot);
await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',['beta','_limits',JSON.stringify({projects:2}),now()]);
const beta=(await call(other,'/api/projects',200,{name:'Secondary'},'POST','default')).project.id;
projects.push({...betaPilot,project:beta});
for(const p of ['default',beta]){
    assert.equal((await call(other,profile,200,undefined,'GET',p)).profile,null);
    await call(other,'/api/pages/',201,{name:'Identical',title:'Other tenant',slug:'page'},'POST',p);
    await read(page.id,currentGrant,409,other,p);
}
await call(owner,profile,404,undefined,'GET',beta);
console.log('P0.2–3 draft rollback, preference, assignment, viewer, revocation and competing tenant checks passed.');

// Old credentials and operator-only identities never receive project authority.
const master=await actor('atlas','master_admin');
await call(master,profile,403);
const disabledAccess=pilot.generation;
pilot.generation='';
await call(owner,profile,403);
pilot.generation=disabledAccess;
assert.equal((await call(owner,profile)).profile.systemPrompt,draft.systemPrompt);
const old=pilot.editors;
pilot.editors=[];
await call(editor,profile,403);
pilot.editors=old;
const [mine,theirs]=await Promise.all([call(owner,profile),call(owner,profile,200,undefined,'GET','default')]);
assert.equal(mine.profile.name,draft.name);assert.equal(theirs.profile,null);

export {cloud,owner,call,page,distractor,project,profile,base,pilot,db,draft,projects,manager,editor};
