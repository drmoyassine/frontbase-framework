import assert from 'node:assert/strict';
import {createResolvePrincipal,issueSession,sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {UserStore} from '../dist/db/users.js';
import {emptyDirectoryConfiguration} from '@frontbase/edge-core/directory/configuration';
import {SiteConfigurationStore} from '../dist/api/site-configuration-store.js';
import {PagesStore} from '../dist/api/pages-store.js';
import {teamActivationUrl} from '../dist/api/email/transactional.js';
import {teamPreview} from '../dist/api/team-preview.js';
import {teamAllows} from '../dist/api/team-policy.js';

for(const badOrigin of ['http://evil.example','https://trusted.example@evil.example','https://evil.example/path',
    'javascript:alert(1)','https://evil.example/#token','https://evil.example?arg','https://evil.example\\bad','https://evil.example\n']) {
    assert.equal(teamActivationUrl(badOrigin),undefined);
}
assert.equal(teamActivationUrl('https://SITE.example/'),'https://site.example/frontbase-admin/activate-team');
const preview=teamPreview('<head><title>Test</title><meta property="og:image" content="old"><script src="app.js"></script></head>',
    'https://workspace.example','Example <script>bad</script>');
assert(!preview.includes('<script>bad')&&!preview.includes('old')&&preview.includes('Team invitation')&&preview.includes('src="app.js"'));
const db=sqliteRunner(':memory:');
await migrateUp(db);
let time=Date.now();
const now=()=>new Date(time).toISOString();
const secret=crypto.randomUUID();
const origin='https://fixture.test';
const users=t=>new UserStore(db,t);
const actor=async (tenant,role)=>{
    const email=crypto.randomUUID()+'@example.invalid';
    const {id}=await users(tenant).createUser({email,passwordHash:'disabled',role,now:now()});
    return 'frontbase_session='+await issueSession({sub:id,role,email,tenant_slug:tenant,session_version:0},secret,Math.floor(time/1000));
};
const owner=await actor('_root','master_admin');
const other=await actor('_default','owner');
const app=await createApiApp({makeRunner:async()=>db,userStoreFor:users,sessionSecret:secret,now,
    resolvePrincipal:createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'})});
let checks=0;
async function call(path,cookie,body,status=200,source=origin){
    const request=new Request(origin+'/api/'+path,{method:body?'POST':'GET',
        headers:{'content-type':'application/json',origin:source,...(cookie?{cookie}:{})},
        body:body?JSON.stringify(body):undefined});
    let res=await app.fetch(request);
    if(res.status===307&&!body)res=await app.fetch(new Request(new URL(res.headers.get('location'),origin),{headers:request.headers}));
    const data=await res.json().catch(()=>({}));
    assert.equal(res.status,status,path+' '+res.status+' '+(data.detail??data.error??''));
    checks++;
    return {...data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
const list=()=>call('team',owner);
const email='staff@example.invalid';
const invite={email,role:'team_editor',method:'link'};
const password=crypto.randomUUID();
const create=(args=invite)=>call('team/invite',owner,args,201);
const activate=(code,status=400,account=email)=>call('team/activate',null,{code,email:account,password},status);
await call('team',null,null,401);
await call('team/invite',owner,invite,403,'https://other.invalid');
for(const role of ['master_admin','owner','team_custom_w','team_custom_p','team_custom_rp','team_bad'])
    await call('team/invite',owner,{...invite,role},422);
assert.deepEqual((await list()).mail,{provider:'none',state:'unconfigured'});
await call('team/invite',owner,{...invite,method:'email'},409);
const first=await create();
const snapshot=await list();
assert(!JSON.stringify(snapshot).includes(first.code));
assert(!JSON.stringify(await db.query("SELECT value FROM settings WHERE key LIKE 'team:invite:%'")).includes(first.code));
assert.equal(snapshot.pending.length,1);
assert.equal((await call('team',other)).pending.length,0);
const id=snapshot.pending[0].id;
await call('team/invite',owner,invite,409);
await call('team/revoke',other,{id},409);
await activate(first.code,400,'different@example.invalid');
await call('team/revoke',owner,{id});
await activate(first.code);
const inspect=(code,status=400)=>call('team/invitation',null,{code},status);
await inspect(first.code);
const previousInvite=await create();
assert.equal((await inspect(previousInvite.code,200)).email,email);
const replaceId=(await list()).pending[0].id;
await call('team/invite',other,{...invite,replaceId},409);
await call('team/invite',owner,{...invite,replaceId,role:'admin'},409);
await call('team/invitation',null,{code:previousInvite.code},403,'https://other.invalid');
const second=await create({...invite,replaceId});
await inspect(previousInvite.code);
await activate(previousInvite.code);
await call('team/invite',owner,{...invite,replaceId},409);
assert.equal((await inspect(second.code,200)).email,email);
time+=86400001;
await inspect(second.code,410);
await activate(second.code);
const third=await create();
await activate(first.code);
const payload={email,code:third.code,password};
await call('team/activate',null,{...payload,password:'tiny'},400);
const race=await Promise.all([0,1].map(()=>app.fetch(new Request(origin+'/api/team/activate',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(payload)}))));
assert.deepEqual(race.map(r=>r.status).sort(),[201,400]);
await activate(third.code);
const item=(await list()).members.find(m=>m.managed);
assert.equal(item.email,email);
assert.equal((await list()).pending.length,0);
await call('team/member',other,{id:item.id,role:null},404);
await call('team/invite',owner,invite,409);
const pages=new PagesStore(db,'_root');
const page=await pages.create({name:'Home',slug:'home',layout_data:{root:{},content:[{id:'title',type:'Heading',props:{text:'Home'}}]}},crypto.randomUUID(),now());
await pages.update(page.id,{isHomepage:true},now());
const config=emptyDirectoryConfiguration();
config.site={name:'Test',origin,locale:'en'};
config.datasourceId='source';
await new SiteConfigurationStore(db,'_root').save(config,0,now());
const input={pageIds:[page.id],locales:['en'],expectedConfigurationRevision:1};
const base='project/live-layout/';
const initial=await call(base+'prepare/',owner,input);
await call(base+'publish/',owner,{hash:initial.hash,expected:null});
let old;
for(const [role,grants] of Object.entries({team_editor:'rwp',team_contributor:'rw',team_viewer:'r',team_analyst:'a',team_custom_rwa:'rwa',admin:''})){
    await call('team/member',owner,{id:item.id,role});
    if(old)await call('auth/me',old,null,401);
    const {cookie}=await call('auth/login',null,{email,password});
    assert.ok(cookie);
    assert.equal((await call('auth/me',cookie)).user.role,role);
    await call('account/authenticator/',cookie);
    await call('team',cookie,null,403);
    await call('team/invite',cookie,invite,403);
    assert.equal((await call('team/access',cookie)).grants,grants);
    const admin=role==='admin';
    const expected=g=>admin||grants.includes(g)?200:403;
    await call('visitors/summary',cookie,null,expected('a'));
    await call('team/pages',cookie,null,expected('r'));
    await call('team/pages',cookie,{name:'Draft',slug:role.replaceAll('_','-')},expected('w')===200?201:403);
    assert.equal(teamAllows(role,'POST','/builder/api/components'),expected('w')===200);
    assert.equal(teamAllows(role,'POST','/api/project/live-layout/publish/'),expected('p')===200);
    if(role==='team_editor'){
        const {pointer}=await call(base,cookie);
        const review=await call(base+'prepare/',cookie,{...input,baseHash:pointer.hash});
        await call(base+'publish/',cookie,{hash:review.hash,expected:pointer});
    }else if(!admin)await call(base+'prepare/',cookie,input,403);
    if(!admin)for(const path of ['visitors/report','settings/general/','pages/','admin/tenants/','workspace-agent/profile','auth/security/waf/'])
        await call(path,cookie,null,403);
    old=cookie;
}
await call('team/member',owner,{id:item.id,role:null});
await call('auth/me',old,null,401);
await activate(third.code);
const code=(await create({...invite,method:'code',role:'team_viewer'})).code;
await activate(code,201);
assert.equal((await list()).members.filter(m=>m.managed).length,1);
await call('auth/me',old,null,401);
console.log('Self-hosted team checks passed',checks,'plus concurrent redemption, policy and isolation assertions');
