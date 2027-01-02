import assert from 'node:assert/strict';
import {postgresStateRunner,sqliteRunner,createResolvePrincipal,issueSession} from '@frontbase/edge-infra';
import {createApiApp,migrateUp} from '../dist/index.js';
import {TenantStore} from '../dist/db/tenants.js';
import {UserStore} from '../dist/db/users.js';
import {pathToFileURL} from 'node:url';

// Use only a fresh, disposable database. Exercise the real session and role middleware.
export async function supportSessions(db){
    await migrateUp(db);
    const now=()=>new Date().toISOString();
    const secret=crypto.randomUUID()+crypto.randomUUID();
    const tenants=new TenantStore(db),users=t=>new UserStore(db,t);
    const mail=[];
    for(const tenant of ['atlas','delta','_root'])await tenants.createTenant(tenant,tenant,now());
    const app=await createApiApp({cloudMode:true,makeRunner:async()=>db,sessionSecret:secret,userStoreFor:users,
        resolvePrincipal:createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'}),
        inquiryMail:async msg=>{mail.push(msg.to)}});
    async function actor(tenant,role){
        const email=role+'@'+tenant.replace('_','')+'.test';
        const {id}=await users(tenant).createUser({email,role,passwordHash:'fixture',now:now()});
        const token=await issueSession({sub:id,email,role,tenant_slug:tenant,session_version:0},secret,Math.floor(Date.now()/1000));
        return {id,cookie:'frontbase_session='+token,email};
    }
    const owner=await actor('atlas','owner'),peer=await actor('atlas','editor'),other=await actor('delta','owner'),staff=await actor('_root','master_admin');
    async function call(user,op,input,status=200){
        const r=await app.request('https://example.test/api/support',{method:'POST',headers:{origin:'https://example.test',cookie:user.cookie,'content-type':'application/json'},body:JSON.stringify({op,input})});
        assert.equal(r.status,status,op+' responded '+r.status);
        return r.json();
    }
    const status=await app.request('https://example.test/api/public/support/status');
    assert.deepEqual(await status.json(),{email:true});
    const draft={request:crypto.randomUUID(),source:'Portal',category:'Bug',title:'Fixture',body:'Private report',consent:true};
    const t=await call(owner,'new',draft);
    await call(owner,'new',draft,409);
    for(const u of [peer,other])await call(u,'read',t.id,404);
    await call(owner,'staff.list',undefined,403);
    const note=await call(staff,'staff.change',{id:t.id,version:t.version,action:'note',body:'internal fixture'});
    const reply=await call(staff,'staff.change',{id:t.id,version:note.version,action:'reply',body:'Reviewed'});
    const mine=await call(owner,'read',t.id);
    assert.deepEqual(mine.history.map(x=>x.body),['Private report','Reviewed']);
    assert.deepEqual(mail,[owner.email]);
    assert.equal(reply.version,mine.version);
    const card=await call(staff,'staff.post',{title:'Public fixture',category:'Product',body:'Approved text',article:false,approved:true});
    await call(owner,'react',{card:card.id,follow:true,vote:true});
    const visible=await (await app.request('https://example.test/api/public/support/board')).json();
    assert.equal(visible[0].votes,1);
    assert.ok(!JSON.stringify(visible).includes('fixture@')&&!JSON.stringify(visible).includes('Private report'));
    await db.exec('UPDATE users SET role=? WHERE tenant_slug=? AND id=?',['editor','_root',staff.id]);
    await call(staff,'staff.read',t.id,401);
    console.log('Signed sessions, requester isolation, staff revocation, delivery and public projection passed');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
    const url=process.env.FRONTBASE_TEST_POSTGRES_URL;
    if(url){
        assert.equal(new URL(url).hostname,'127.0.0.1');
        assert.equal(new URL(url).pathname,'/frontagent_test');
    }
    const db=url?postgresStateRunner({connectionString:url,schema:'support_'+crypto.randomUUID().replaceAll('-','')}):sqliteRunner(':memory:');
    try{await supportSessions(db)}finally{await db.close?.()}
}
