import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp, createSecretCipher, hideFrontbaseBranding } from '../dist/index.js';
import { migrateUp } from '../dist/db/migrations.js';
import { renderBadge } from '../../edge-core/dist/ssr/badge.js';

const path = '/api/frontbase-id';
const sessionSecret = 'local-only-fixture-secret-45213424';
const origin = 'https://workspace.example';
const local = { id:'operator', role:'master_admin', tenant:'_root' };
const owner = { id:'alice', role:'owner', tenant:'a' };
const call = async (app, user, payload, source=origin) => {
    const headers = { origin:source, 'X-Frontbase-ID':'1', 'Content-Type':'application/json', ...user };
    const res = await app.request(origin+path, {headers, ...(payload ? {method:'POST',body:JSON.stringify(payload)} : {})});
    return { status:res.status, data:await res.json() };
};
async function setup(){
    const make = async () => { const db=sqliteRunner(':memory:'); await migrateUp(db); return db; };
    const db = await make(), central = await make();
    let clock = Date.now(), offline=false;
    const base = {
        sessionSecret, now:()=>new Date(clock).toISOString(),
        resolvePrincipal: async ({headers:h})=>({ tenant:h.get('tenant'), user:h.has('id') ? {id:h.get('id'),role:h.get('role')} : null }),
    };
    const cloud = await createApiApp({...base,makeRunner:()=>central,cloudMode:true,cloudAuth:{}});
    const transport = async(url, init) => {
        assert.equal(String(url),'https://app.frontbase.dev'+path+'/exchange');
        assert.equal(new Headers(init.headers).has('cookie'),false);
        assert.equal(new Headers(init.headers).has('authorization'),false);
        if (offline) throw Error('offline');
        return cloud.fetch(new Request(url, init));
    };
    const host = (runner=db)=>createApiApp({...base, makeRunner:()=>runner, externalFetch:transport});
    return { db,central,cloud,host,make,advance:()=>clock+=600001, offline:value=>offline=value,
        issue:async()=>{ const result=await call(cloud,owner,{action:'issue'});assert.equal(result.status,200,JSON.stringify(result));return result.data.code; } };
}

test('owner-only, same-origin, single use and expiring codes across independent installations',async()=>{
    const f = await setup(), app = await f.host();
    assert.equal((await call(app,{})).status,401);
    for (const user of [{...owner,tenant:'other'}, {...local,role:'member'}, {...local,tenant:'a'}])
        assert.equal((await call(app,user)).status,403);
    assert.equal((await call(f.cloud,owner,{action:'issue'},'https://other.example')).status,403);
    assert.equal((await call(app,local,{action:'branding',hidden:true})).status,400);
    const activate = (app,code)=>call(app,local,{action:'activate',code});
    const old = await f.issue(), expired = await f.issue();
    assert.equal((await activate(app,old)).status,400);
    f.advance();
    assert.equal((await activate(app,expired)).status,400);
    const code=await f.issue(), second=await f.host(await f.make());
    const results=await Promise.all([activate(app,code),activate(second,code)]);
    assert.equal(results.filter(r=>r.status===200).length,1,JSON.stringify(results));
    assert.equal((await call(f.cloud,owner)).data.links.length,1);
    assert.equal((await call(f.cloud,{...owner,id:'bob'})).data.links.length,0);
    assert.ok(!JSON.stringify(await f.central.query("SELECT value FROM settings WHERE tenant_slug = ':frontbase-id:v1'",[])).includes(code.split('.')[1]));
});

test('offline persistence, badge, sign-out, owner-scoped revocation and disconnect',async()=>{
    const f=await setup(), app=await f.host();
    const cipher=await createSecretCipher(sessionSecret);
    const hidden=()=>hideFrontbaseBranding(f.db,cipher);
    const link=await call(app,local,{action:'activate',code:await f.issue()});
    assert.equal(link.data.plan,'free',JSON.stringify(link));
    assert.ok(!('token' in link.data));
    assert.equal(await hidden(),false);
    await call(app,local,{action:'branding',hidden:true});
    f.offline(true);
    const restarted=await f.host();
    assert.equal((await call(restarted,local,{action:'sync'})).status,503);
    assert.equal((await call(restarted,local)).data.hidden,true);
    assert.equal(await hidden(),true);
    assert.equal(await hideFrontbaseBranding(f.db,await createSecretCipher('another-installation')),false);
    const html=renderBadge('community',undefined,'production',{},undefined,await hidden());
    assert.doesNotMatch(html,/Powered by Frontbase/);
    assert.match(html,/Sign out/i);
    f.offline(false);
    const revoke={action:'revoke',installation:link.data.installation};
    await call(f.cloud,{...owner,id:'bob'},revoke);
    assert.equal((await call(app,local,{action:'sync'})).data.plan,'free');
    await call(f.cloud,owner,revoke);
    assert.equal((await call(app,local,{action:'sync'})).data.plan,undefined);
    assert.equal(await hidden(),false);
    assert.match(renderBadge('community',undefined,'production',null,undefined,await hidden()),/Powered by Frontbase/);
    const again=await call(app,local,{action:'activate',code:await f.issue()});
    assert.equal(again.data.installation,link.data.installation);
    assert.equal((await call(app,local,{action:'unlink'})).status,200);
    assert.equal((await call(f.cloud,owner)).data.links.length,0);
});

test('machine endpoint is Cloud only, throttled and isolated from other IPs',async()=>{
    const f=await setup(),host=await f.host();
    const exchange=(app,ip)=>app.request(origin+path+'/exchange',{method:'POST',headers:{'cf-connecting-ip':ip},body:'{}'});
    assert.equal((await exchange(host,'192.0.2.1')).status,401);
    for(let i=0;i<30;i++) assert.equal((await exchange(f.cloud,'192.0.2.1')).status,400);
    assert.equal((await exchange(f.cloud,'192.0.2.1')).status,429);
    assert.equal((await exchange(f.cloud,'192.0.2.2')).status,400);
    f.advance();
    assert.equal((await exchange(f.cloud,'192.0.2.1')).status,400);
});

test('proxy forwarding preserves browser origin checks and local removal works offline',async()=>{
    const f=await setup(), app=await f.host();
    const code=await f.issue();
    const activate=site=>app.request('http://workspace.example'+path,{
        method:'POST',headers:{...local,origin,'sec-fetch-site':site,'X-Frontbase-ID':'1','content-type':'application/json'},
        body:JSON.stringify({action:'activate',code}),
    });
    assert.equal((await activate('cross-site')).status,403);
    assert.equal((await activate('same-origin')).status,200);
    f.offline(true);
    assert.equal((await call(app,local,{action:'unlink'})).status,503);
    assert.equal((await call(app,local,{action:'forget'})).status,200);
    assert.equal((await call(app,local)).data.plan,undefined);
    assert.equal((await call(f.cloud,owner)).data.links.length,1);
});

test('Cloud master IDs can link two installations and cannot see customer or peer links', async () => {
    const f = await setup();
    const customer = { ...owner, id: local.id };
    const peer = { ...local, id: 'other-operator' };
    for (const invalid of [{ ...local, tenant: 'customer' }, { ...owner, tenant: '_root' }, { ...owner, tenant: '_default' }])
        assert.equal((await call(f.cloud, invalid, { action: 'issue' })).status, 403);
    const issued = await call(f.cloud, local, { action: 'issue' });
    assert.equal(issued.status, 200);
    assert.notEqual(issued.data.account, (await call(f.cloud, customer)).data.account);
    const first = await f.host();
    const second = await f.host(await f.make());
    const activate = (host, code) => call(host, local, { action: 'activate', code });
    const a = await activate(first, issued.data.code);
    assert.equal(a.data.plan, 'free');
    assert.equal((await activate(second, issued.data.code)).status, 400);
    const b = await activate(second, (await call(f.cloud, local, { action: 'issue' })).data.code);
    assert.equal(b.data.plan, 'free');
    assert.notEqual(a.data.installation, b.data.installation);
    const revoke = { action: 'revoke', installation: a.data.installation };
    for (const other of [customer, peer]) {
        assert.deepEqual((await call(f.cloud, other)).data.links, []);
        await call(f.cloud, other, revoke);
    }
    assert.equal((await call(f.cloud, local)).data.links.length, 2);
    await call(f.cloud, local, revoke);
    assert.equal((await call(first, local, { action: 'sync' })).data.plan, undefined);
    assert.equal((await call(second, local, { action: 'sync' })).data.plan, 'free');
});
