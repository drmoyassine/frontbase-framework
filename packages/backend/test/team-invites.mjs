import assert from 'node:assert/strict';
import { sqliteRunner, issueSession, createResolvePrincipal } from '@frontbase/edge-infra';
import { createApiApp, migrateUp } from '../dist/index.js';
import { UserStore } from '../dist/db/users.js';
import { TenantStore } from '../dist/db/tenants.js';
import { observedFetch } from './full-calls.mjs';

const db = sqliteRunner(':memory:');
await migrateUp(db);
let instant = '2026-01-01T00:00:00.000Z';
const now = () => instant;
const secret = 'local-test-team-invitation-session-secret';
const accounts = tenant => new UserStore(db,tenant);
const options = {
    makeRunner: async () => db, now, sessionSecret:secret, userStoreFor:accounts,
    resolvePrincipal:createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'}),
    externalFetch:async () => { throw Error('Unexpected external request'); },
};
const cloud = await createApiApp({...options,cloudMode:true});
const self = await createApiApp({...options,cloudMode:false});
const path = '/api/tenants/me/invites';
const principal = async (tenant,role) => {
    const email = role+'@'+tenant+'.example';
    const {id} = await accounts(tenant).createUser({email,role,now:now(),passwordHash:'fixture'});
    return 'frontbase_session='+await issueSession({sub:id,email,role,tenant_slug:tenant,session_version:0},
        secret,Math.floor(Date.now()/1000)+3600);
};
const request = (cookie,method,url=path,body,app=cloud) => observedFetch(app,new Request('https://example.test'+url,{
    method, headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body),
}));
const limit = async seats => db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) '+
    'ON CONFLICT (tenant_slug,key) DO UPDATE SET value=excluded.value',
    ['alpha','_limits',JSON.stringify({team_members:seats}),now()]);
const tenants = new TenantStore(db);
for (const tenant of ['alpha','beta']) await tenants.createTenant(tenant,tenant,now());
const owner = await principal('alpha','owner');
const member = await principal('alpha','editor');
const other = await principal('beta','admin');
const payload = {email:'fresh@example.test',role:'viewer'};
const list = async cookie => {
    const res = await request(cookie,'GET');
    assert.equal(res.status,200);
    return (await res.json()).invites;
};
const issue = async (data=payload) => {
    const res = await request(owner,'POST',path,data);
    assert.equal(res.status,201);
    assert.equal(res.headers.get('cache-control'),'no-store');
    const {invite,link} = await res.json();
    const url = new URL(link,'https://example.test');
    assert.equal(url.pathname,'/admin/accept-invite');
    const token = url.searchParams.get('token');
    assert.ok(token && invite.id && token!==invite.id);
    return {invite,token};
};
const accept = token => request('','POST','/api/auth/accept-invite',{token,password:'Test-example-passphrase-123!'});
const revoke = (cookie,id) => request(cookie,'DELETE',path+'/'+id);
const lookup = token => request('','GET','/api/auth/invite/'+token);

try {
    for (const [method,url] of [['GET',path],['POST',path],['DELETE',path+'/missing']]) {
        const body = method==='POST' ? payload : undefined;
        assert.equal((await request('',method,url,body)).status,401);
        assert.equal((await request(member,method,url,body)).status,403);
        assert.equal((await request(owner,method,url,body,self)).status,404);
    }
    for (const invalid of [{role:'owner'},{project_ids:['other']},{project_ids:[]},{tenant_slug:'beta'},{email:'invalid'}]) {
        assert.equal((await request(owner,'POST',path,{...payload,...invalid})).status,422);
    }
    await limit(3);
    const {invite,token} = await issue();
    assert.deepEqual(await list(owner),[invite]);
    assert.deepEqual(await list(other),[]);
    assert.equal(JSON.stringify(invite).includes(token),false);
    assert.equal((await lookup(invite.id)).status,404);
    assert.equal((await lookup(token)).status,200);
    assert.equal((await revoke(other,invite.id)).status,404);
    assert.equal((await request(owner,'POST',path,{...payload,email:'FRESH@example.test'})).status,409);
    assert.equal((await request(owner,'POST',path,{email:'blocked@example.test'})).status,402);
    assert.equal((await revoke(owner,invite.id)).status,200);
    assert.equal((await revoke(owner,invite.id)).status,404);
    assert.equal((await accept(token)).status,404);
    assert.deepEqual(await list(owner),[]);

    const expired = await issue();
    instant='2026-01-08T00:00:00.000Z';
    assert.deepEqual(await list(owner),[]);
    assert.equal((await accept(expired.token)).status,404);

    const competing = await Promise.all(['first','second'].map(name=>request(owner,'POST',path,{email:name+'@example.test'})));
    assert.deepEqual(competing.map(r=>r.status).sort(),[201,402]);
    assert.equal((await list(owner)).length,1);
    assert.equal((await revoke(owner,(await list(owner))[0].id)).status,200);
    const valid = await issue();
    await limit(2);
    assert.equal((await accept(valid.token)).status,402);
    assert.equal(await accounts('alpha').countUsers(),2);
    await limit(3);
    const joined = await accept(valid.token);
    assert.equal(joined.status,200);
    assert.match(joined.headers.get('set-cookie'),/frontbase_session=/);
    assert.equal((await accounts('alpha').findByEmailForVerify(payload.email)).role,'viewer');
    assert.equal(await accounts('beta').findByEmailForVerify(payload.email),null);
    assert.equal((await accept(valid.token)).status,404);
    assert.equal((await revoke(owner,valid.invite.id)).status,404);
    assert.deepEqual(await list(owner),[]);
    assert.equal(await accounts('alpha').countUsers(),3);
    console.log('Cloud team invitation lifecycle: PASS');
} finally { db.close(); }
