import {createRequire} from 'node:module';
import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=createRequire(realpathSync(join(root,'node_modules/wrangler/package.json')))('miniflare');
const email='operator@example.test',password=randomUUID()+'Aa1!',origin='https://fixture.example';
const opts=convertV4MiniflareOptions({name:'vu-fixture',modulesRoot:join(root,'examples/cf-full/dist'),modules:['worker.mjs','pg-worker.mjs'].map(name=>({type:'ESModule',path:join(root,'examples/cf-full/dist',name)})),
 compatibilityDate:'2026-09-14',compatibilityFlags:['nodejs_compat'],host:'127.0.0.1',port:0,
 d1Databases:{DB:'team-disposable'},bindings:{FRONTBASE_TEAM_ORIGIN:'https://public.example',ADMIN_EMAIL:email,ADMIN_PASSWORD:password,ADMIN_ROLE:'owner',SESSION_SECRET:randomUUID()},
 outboundService:()=>new Response('Offline',{status:403})});
const mf=new Miniflare({...opts,telemetry:{enabled:false}});
try{
 let cookie='';
 const call=(path,method='GET',body)=>mf.dispatchFetch(origin+'/api/'+path,{method,headers:{cookie,origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
 const report=async()=>{const r=await call('visitors/report');assert.equal(r.status,200);return r.json()};
 assert.equal((await call('visitors/report')).status,401);
 const auth=await call('auth/login','POST',{email,password});assert.equal(auth.status,200);
 cookie=auth.headers.get('set-cookie').split(';')[0];
const post=(name,data)=>call('team/'+name,'POST',data);
const owner=cookie;
const person={email:'team@example.invalid',password:randomUUID()+'aA!'};
const invite=await post('invite',{email:person.email,role:'team_custom_ra',method:'code'});
assert.equal(invite.status,201);
const {code,activationUrl}=await invite.json();
assert.equal(activationUrl,'https://public.example/frontbase-admin/activate-team');
cookie='';
assert.equal((await post('activate',{...person,code})).status,403,'unconfigured host denied');
const site=new URL(activationUrl).origin;
const activate=()=>mf.dispatchFetch(site+'/api/team/activate',{method:'POST',
 headers:{origin:site,'content-type':'application/json'},body:JSON.stringify({...person,code})});
assert.equal((await activate()).status,201);
assert.equal((await activate()).status,400);
const login=await call('auth/login','POST',person);
assert.equal(login.status,200);
const member=login.headers.get('set-cookie').split(';')[0];
cookie=member;
assert.equal((await call('team/pages')).status,200);
assert.equal((await call('visitors/summary')).status,200);
for(const path of ['team','visitors/report','settings/privacy/','pages/','admin/tenants/','project/live-layout/']){
 assert([401,403].includes((await call(path)).status),path);
}
assert([401,403].includes((await post('invite',{email:'other@example.invalid',role:'admin',method:'link'})).status));
cookie=owner;
const {members}=await (await call('team')).json();
const {id}=members.find(m=>m.email===person.email);
assert.equal((await post('member',{id,role:'team_viewer'})).status,200);
cookie=member;
assert.equal((await call('auth/me')).status,401);
cookie=owner;
assert.equal((await post('member',{id,role:null})).status,200);
console.log('Disposable workerd D1 team code activation and replay, custom grants, denials, role change and removal passed');
} finally {await mf.dispose()}
