import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { sqliteRunner, issueSession, createResolvePrincipal } from '@frontbase/edge-infra';
import { createApiApp, migrateUp } from '../dist/index.js';
import { UserStore } from '../dist/db/users.js';
import { TenantStore } from '../dist/db/tenants.js';
import { ProjectPublishing } from '../dist/api/project-publishing.js';
import { PagesStore } from '../dist/api/pages-store.js';
const db=sqliteRunner(':memory:');
await migrateUp(db);
const now=()=>new Date().toISOString(), secret='temporary-project-test-key-unique-123456';
const userStoreFor=t=>new UserStore(db,t);
const stores={},bindings=[];
const project=crypto.randomUUID(), other=crypto.randomUUID();
for(const tenant of ['atlas','beta']) await new TenantStore(db).createTenant(tenant,tenant,now());
for(const [tenant,id] of [['_root',project],['_root',other],['beta',project]]) {
 await db.exec('INSERT INTO cloud_projects(tenant_slug,id,name,created_at) VALUES(?,?,?,?)',[tenant,id,'App',now()]);
 const scope=tenant+':project:'+id;
 await new PagesStore(db,scope).create({slug:'same',name:'Test',layout_data:{content:[],root:{}}},crypto.randomUUID(),now());
 for(const environment of ['production','staging']){
    const i=bindings.length, engine=crypto.randomUUID(), worker='app-'+i,host=worker+'.test',binding='FB_PUBLISH_'+i;
    const store=stores[binding]=new DatabaseSync(':memory:');
    store.exec(fs.readFileSync(new URL('../../../examples/project-engine/schema.sql',import.meta.url),'utf8'));
    store.prepare('INSERT INTO fb_project_target VALUES(1,?,?,?,?,?)').run(engine,host,scope,environment,worker);
    await db.exec("INSERT INTO edge_resources (id,tenant_slug,kind,name,provider,config,status,created_at,updated_at) VALUES(?,?,'engine',?,'cloudflare','{}','active',?,?)",[engine,scope,worker,now(),now()]);
    bindings.push({tenant,project:id,engine,worker,environment,host,binding,reservedPaths:['/redirect']});
 }
}
function adapter(conn){return {prepare:q=>({bind(...values){let statement=conn.prepare(q);return {all:async()=>({results:statement.all(...values)}),run:async()=>({meta:statement.run(...values)})}}})}}
const projectHosting={manifest:JSON.stringify(bindings),binding:key=>adapter(stores[key])};
assert.throws(()=>new ProjectPublishing(db,{...projectHosting,manifest:JSON.stringify([...bindings,bindings[0]])}));
const batches=[], catalogReads=[];
const read=db.query.bind(db);
db.query=async (sql,params)=>{
 if(params?.[1]==='frontend_copy:active:v1')catalogReads.push(params[0]);
 return read(sql,params);
};
const app=await createApiApp({makeRunner:async()=>db,now,sessionSecret:secret,userStoreFor,cloudMode:true,projectHosting,
 enrichPageLayouts:async (scope,layouts)=>{
    batches.push([scope,layouts.length]);
    return layouts.map(layout=>({...layout,scope}));
 },
 resolvePrincipal:createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'}),
 externalFetch:async()=>{throw Error('No network expected')}});
async function actor(tenant,role){
 const email=role+'@example.test';
 const {id}=await userStoreFor(tenant).createUser({email,role,passwordHash:'none',now:now()});
 const jwt=await issueSession({sub:id,email,role,tenant_slug:tenant,session_version:0},secret,Math.floor(Date.now()/1000));
 return 'frontbase_session='+jwt;
}
const root=await actor('_root','master_admin'),owner=await actor('beta','owner'),editor=await actor('_root','editor');
const api=async (actor,p,method,path,body,expected=200)=>{
 const r=await app.fetch(new Request('https://app.example.test/api/'+path,{method,headers:{cookie:actor,'X-Project-Id':p,'content-type':'application/json'},body:JSON.stringify(body)}));
 const text=await r.text();
 assert.equal(r.status,expected,method+' '+path+' '+r.status+' '+text.slice(0,150));
 return text?JSON.parse(text):null;
};
const pages=async (actor,p)=>(await api(actor,p,'GET','pages/')).data;
const first=(await pages(root,project))[0], second=(await pages(root,other))[0];
assert.notEqual(first.id,second.id);
assert.equal((await api(root,project,'GET','edge-engines/active/by-scope/full')).length,2);
const post=(actor,scope,page,engine,expected=200,action='publish')=>api(actor,scope,'POST','pages/'+page+'/'+action+'/'+engine+'/',undefined,expected);
const [a,staging,b]=bindings.map(t=>t.engine);
const guarded=new ProjectPublishing(db,projectHosting);
const namespace='_root:project:'+project;
const original=await new PagesStore(db,namespace).get(first.id);
for (const slug of ['redirect','api/secret','static/img','react/hydrate.js','../escape','..','bad?query']) {
 assert.equal(await guarded.write(namespace,a,{...original,slug,is_homepage:0},now()),null);
}
await post(root,project,first.id,a);
await post(root,project,first.id,staging);
await post(root,other,second.id,b);
assert.equal((await pages(root,project))[0].deployments.length,2);
await post(owner,project,first.id,a,409);
await post(root,project,first.id,b,409);
await post(editor,project,first.id,a,404);
await post(root,project,second.id,a,404);
await post(root,project,first.id,'local',409);
await post(root,project,first.id,b,409,'unpublish');
await api(root,project,'DELETE','edge-engines/'+a,undefined,409);
await api(root,project,'DELETE','projects/'+project,undefined,409);
const snapshot=i=>stores['FB_PUBLISH_'+i].prepare("SELECT document FROM fb_public_pages WHERE path='/same'").get()?.document;
const status=async()=>(await api(root,project,'GET','project/pages-workspace/')).entries.find(e=>e.pageId===first.id).publicationStatus;
assert.equal(await status(),'published');
await api(root,project,'DELETE','pages/'+first.id+'/',undefined,409);
await api(root,project,'PUT','pages/'+first.id+'/',{isPublic:false},409);
const initial=snapshot(0);
assert.ok(initial);
await api(root,project,'PUT','pages/'+first.id+'/',{layoutData:{root:{},content:[{type:'Text',id:'a',props:{content:'draft'}}]}});
assert.equal(snapshot(0),initial);
assert.equal(await status(),'changes-pending');
await post(root,project,first.id,staging);
assert.ok(snapshot(1).includes('draft'));
assert.equal(snapshot(0),initial);
await post(root,project,first.id,a,200,'unpublish');
assert.equal(snapshot(0),undefined);
assert.equal(await status(),'draft');
assert.ok(snapshot(1));
assert.equal(snapshot(2),initial);
assert.equal(snapshot(4),undefined);
stores.FB_PUBLISH_0.exec("UPDATE fb_project_target SET scope='wrong'");
await post(root,project,first.id,a,409);
assert.equal(snapshot(0),undefined);
// A real site opens all 15 layouts in Builder. Enrich within one request
// and one project, including when a sibling owns an identically named page.
const scope='_root:project:'+project;
for(let i=1;i<15;i++)await new PagesStore(db,scope).create({slug:'test-'+i,name:'Page '+i,layout_data:{content:[],root:{}}},crypto.randomUUID(),now());
batches.length=0;catalogReads.length=0;
const many=await pages(root,project), sibling=await pages(root,other);
assert.equal(many.length,15);
assert.deepEqual(batches,[[scope,15],['_root:project:'+other,1]]);
assert.deepEqual(catalogReads,[scope,'_root:project:'+other]);
assert.ok(many.every(p=>p.layoutData.scope===scope && p.id!==second.id));
assert.equal(sibling[0].layoutData.scope,'_root:project:'+other);
assert.equal(sibling[0].id,second.id);
await db.exec("UPDATE cloud_projects SET archived_at=? WHERE id=? AND tenant_slug='_root'",[now(),project]);
await post(root,project,first.id,staging,404);
assert.equal(stores.FB_PUBLISH_1.prepare('select count(*) n from fb_public_history').get().n,2);
console.log('PASS project and tenant separation, cross-engine denials, history, independent environments, drafts, archive, withdrawal, target identity');
for(const conn of Object.values(stores))conn.close();
await db.close?.();