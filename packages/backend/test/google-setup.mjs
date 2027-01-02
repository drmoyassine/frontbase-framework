import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {createSecretCipher} from '../dist/db/secret-cipher.js';
import {sqlOAuthRelayVault} from '../dist/provider-oauth-relay-store.js';
import {createGoogleReportRelay} from '../dist/google-report-relay.js';

const origin='https://console.example.test',relayOrigin='https://relay.example.test';
const secret=()=>randomBytes(32).toString('base64url');
const receiverSecret=secret(),client='12345-console.apps.googleusercontent.com',clientSecret=secret();
const root='/api/visitors/providers/';
const db=sqliteRunner(':memory:');
await migrateUp(db);
let failReport=false,latestRefresh;
let scope='',writes=0,revoked=false,rotation=false,invalidScope=false;
const prefix='https://www.googleapis.com/auth/';
const google=async (url,init)=>{
    const u=new URL(url);
    const reply=data=>Response.json(data);
    if(u.hostname==='oauth2.googleapis.com'){
        if(revoked)return replyDenied();
        const form=new URLSearchParams(init.body);
        assert.equal(form.get('client_secret'),clientSecret);
        const edit=scope.includes('analytics.edit')||scope.endsWith('/webmasters');
        const exchange=form.get('grant_type')==='authorization_code';
        if(!exchange)latestRefresh=form.get('refresh_token');
        if(exchange)assert.ok(form.get('code_verifier').length>=43);
        return reply({token_type:'Bearer',access_token:'test-access-token',scope:invalidScope?prefix+'analytics.edit':scope,
            ...(!edit&&(exchange||rotation)&&{refresh_token:rotation?'replacement-handle':'test-refresh-token'})});
    }
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-access-token');
    if(failReport&&u.hostname==='analyticsdata.googleapis.com')return replyDenied();
    if(u.hostname==='analyticsadmin.googleapis.com'){
        if(u.pathname.endsWith('/accountSummaries'))return reply({accountSummaries:[
            {account:'accounts/10',displayName:'QA',propertySummaries:[{property:'properties/20',displayName:'Existing'}]}]});
        if(u.pathname.endsWith('/accounts/10'))return reply({name:'accounts/10'});
        if(u.pathname.endsWith('/properties')&&init.method==='POST'){writes++;return reply({name:'properties/21',parent:'accounts/10'});}
        if(u.pathname.endsWith('/dataStreams')){
            if(init.method==='GET')return reply({});
            writes++;return reply({name:'properties/20/dataStreams/30',webStreamData:{measurementId:'G-ABC123'}});
        }
    }
    if(u.hostname==='www.googleapis.com'){
        if(init.method==='PUT'){writes++;return new Response(null,{status:204});}
        if(init.method==='GET')return reply({siteEntry:[
            {siteUrl:'sc-domain:example.test',permissionLevel:'siteOwner'},
            {siteUrl:'sc-domain:unverified.test',permissionLevel:'siteUnverifiedUser'}]});
        return reply({rows:[]});
    }
    if(u.hostname==='analyticsdata.googleapis.com')return reply({rows:[]});
    throw Error('Unexpected service');
};
const replyDenied=()=>Response.json({detail:'must not surface'},{status:403});
const relay= createGoogleReportRelay({origin:relayOrigin,clientId:client,clientSecret,receivers:[{origin,secret:receiverSecret}],
    cipher:await createSecretCipher(secret()),vault:await sqlOAuthRelayVault(sqliteRunner(':memory:')),fetch:google});
const mock=(url,init)=>new URL(url).origin===relayOrigin?relay.fetch(new Request(url,init)):google(url,init);
const sessionSecret=secret();
const server=(googleReporting,dashboardOrigins)=>createApiApp({dashboardOrigins,makeRunner:()=>db,sessionSecret,googleReporting,externalFetch:mock,
    resolvePrincipal:async req=>({tenant:req.headers.get('tenant'),user:{role:req.headers.get('role'),id:req.headers.get('actor')}})});
let app=await server();
const api=(path,data,opts={})=>app.fetch(new Request((opts.dashboard??origin)+root+path,{
    method:opts.method??(data?'POST':'GET'),headers:{origin,role:'owner',actor:'one',tenant:'example','content-type':'application/json',...opts.headers},
    body:data&&JSON.stringify(data)}));
const body=async r=>{
    const text=await r.text();
    for(const bad of [receiverSecret,clientSecret,'test-refresh-token','test-access-token','must not surface'])assert.ok(!text.includes(bad));
    assert.equal(r.status,200,text.slice(0,120));
    return JSON.parse(text);
};
const read={analytics:true,search:true};
const inventory=async()=>body(await api('google/inventory'));
assert.equal((await api('google/start',read)).status,409);
assert.equal((await api('google/start',{...read,client:'wrong@example.test',secret:clientSecret})).status,422);
async function begin(fields,deny=false,from){
    const {url}=await body(await api('google/start',fields,from));
    const u=new URL(url);
    assert.equal(u.origin,'https://accounts.google.com');
    assert.equal(u.searchParams.get('access_type'),fields.edit?'online':'offline');
    scope=u.searchParams.get('scope');
    const cb=new URL(u.searchParams.get('redirect_uri'));
    cb.searchParams.set('state',u.searchParams.get('state'));
    if(deny)cb.searchParams.set('error','access_denied');
    else cb.searchParams.set('code',secret());
    if(cb.origin===relayOrigin){
        const r=await relay.fetch(new Request(cb));
        assert.equal(r.status,303);
        assert.equal((await relay.fetch(new Request(cb))).status,403);
        const receiver=new URL(r.headers.get('location'));
        assert.equal(receiver.origin,origin);
        return 'google/callback'+receiver.search;
    }
    assert.equal(cb.origin,origin);
    return 'google/callback'+cb.search;
}
async function consent(fields,deny=false){
    const callback=await begin(fields,deny);
    assert.equal((await api(callback,undefined,{headers:{actor:'two'}})).headers.get('location')?.endsWith('expired'),true);
    assert.equal((await api(callback,undefined,{headers:{tenant:'second'}})).status,403);
    const r=await api(callback);
    assert.equal(r.status,302);
    assert.ok(r.headers.get('location').endsWith(deny?'denied':'ready'));
    assert.equal((await api(callback)).status,403);
}
await consent({...read,client,secret:clientSecret});
assert.equal((await inventory()).managed,false);
await body(await api('google/cancel',{}));
app=await server({origin,client,secret:clientSecret});
const expired=await begin(read);
const clock=Date.now;
try{
    Date.now=()=>clock()+610_000;
    assert.ok((await api(expired)).headers.get('location')?.endsWith('expired'));
}finally{Date.now=clock}
assert.equal((await api(expired)).status,403);
await consent(read);
assert.equal((await inventory()).managed,true);
await body(await api('google/cancel',{}));
await consent(read,true);
assert.equal((await inventory()).ready,false);
app=await server({origin,relayOrigin,receiverSecret});
const primaryStatus=await body(await api('status'));
assert.ok(primaryStatus.googleManaged);
assert.equal(primaryStatus.googleSignInOrigin,undefined);
const alias={dashboard:'https://custom.example.test',headers:{origin:'https://custom.example.test'}};
const alternateStatus=await body(await api('status',undefined,alias));
assert.equal(alternateStatus.googleManaged,undefined);
assert.equal(alternateStatus.googleSignInOrigin,origin);
assert.equal((await api('google/start',read,alias)).status,409);
assert.equal((await api('google/start',read,{headers:{role:'viewer'}})).status,403);
assert.equal((await api('google/start',read,{headers:{origin:'https://foreign.test'}})).status,403);
assert.equal((await api('google/start',{...read,edit:'analytics'})).status,422);
await consent(read);
const info=await inventory();
assert.equal(info.properties[0].id,'20');
assert.equal(info.sites.length,2);
assert.equal((await body(await api('google/inventory',undefined,{headers:{actor:'two'}}))).ready,false);
const property={kind:'property',name:'New project',account:'10',timeZone:'Europe/London',currency:'GBP'};
const stream={kind:'stream',property:'20',name:'Web',url:'https://example.test'};
const site={kind:'site',url:'sc-domain:new.test'};
const create=(revision,resource,confirm=true)=>api('google/create',{revision,resource,confirm});
assert.equal((await create(info.revision,property)).status,403);
assert.equal((await api('google/select',{revision:info.revision,site:'sc-domain:unverified.test'})).status,409);
assert.equal((await api('google/select',{revision:info.revision,property:'999'})).status,403);
const link={revision:info.revision,property:'20',site:'sc-domain:example.test'};
await body(await api('google/select',link));
assert.equal((await api('google/select',link)).status,409);
rotation=true;failReport=true;
assert.equal((await api('read/analytics')).status,503);
rotation=false;failReport=false;
await body(await api('read/search'));
assert.equal(latestRefresh,'replacement-handle');
revoked=true;
assert.equal((await api('read/analytics')).status,503);
revoked=false;
await consent({analytics:true,search:false,edit:'analytics'});
let edit=await inventory();
assert.equal((await create(edit.revision,site)).status,403);
assert.equal((await create(edit.revision,property,false)).status,422);
assert.equal((await api('google/select',{revision:edit.revision,property:'20'})).status,403);
assert.equal(writes,0);
const duplicate=await Promise.all([create(edit.revision,property),create(edit.revision,property)]);
assert.deepEqual(duplicate.map(r=>r.status).sort(),[200,409]);
assert.equal(writes,1);
assert.equal((await create(edit.revision,property)).status,409);
assert.equal((await body(await create((await inventory()).revision,stream))).measurementId,'G-ABC123');
await consent({analytics:false,search:true,edit:'search'});
assert.ok((await body(await create((await inventory()).revision,site))).verificationRequired);
assert.equal(writes,3);
assert.equal((await body(await api('status'))).property,'20');
invalidScope=true;
assert.ok((await api(await begin(read))).headers.get('location').endsWith('failed'));
invalidScope=false;
assert.equal((await body(await api('status'))).property,'20');
const secrets=JSON.stringify(await db.query("SELECT value FROM settings WHERE key LIKE 'vu:report:%'"));
for(const value of [clientSecret,receiverSecret,'test-access-token','test-refresh-token','replacement-handle'])assert.ok(!secrets.includes(value));
await body(await api('google',undefined,{method:'DELETE'}));
assert.equal((await api('read/analytics')).status,409);
// The registered callback need not have a login cookie on the canonical domain.
for(const h of [{origin,relayOrigin,receiverSecret},{origin,client,secret:clientSecret}]){
    app=await server(h,[alias.dashboard]);
    assert.equal((await body(await api('status',undefined,alias))).googleManaged,true);
    const path=await begin(read,false,alias);
    const route=await app.fetch(new Request(origin+root+path+'&next=https://untrusted.example'));
    assert.equal(route.status,303);
    assert.equal(route.headers.get('location'),alias.dashboard+root+path);
    assert.equal(route.headers.get('referrer-policy'),'no-referrer');
    assert.notEqual((await app.fetch(new Request(origin+root+path))).status,303);
    const wrong=await api(path,undefined,{...alias,headers:{...alias.headers,actor:'other'}});
    assert.ok(wrong.headers.get('location').endsWith('expired'));
    const r=await api(path,undefined,alias);
    assert.ok(r.headers.get('location').endsWith('ready'));
    assert.equal((await body(await api('google/inventory',undefined,alias))).managed,true);
    assert.equal((await inventory()).ready,false);
    await body(await api('google/cancel',{},alias));
    const stale=await begin(read,false,alias);
    app=await server(h);
    assert.notEqual((await app.fetch(new Request(origin+root+stale))).status,303);
    assert.ok((await api(stale,undefined,alias)).headers.get('location').endsWith('expired'));
}
console.log('PASS direct and relayed Google dashboard aliases');
console.log('PASS local and managed consent, relay exchange, discovery, scoped creation, concurrency, ownership, rotation, revocation, redaction');
