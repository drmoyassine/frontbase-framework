import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,randomBytes} from 'node:crypto';
const origin='https://relay.example';
function d1(){const db=new DatabaseSync(':memory:');const prepare=(sql,params=[])=>({bind:(...values)=>prepare(sql,values),all:async()=>({results:db.prepare(sql).all(...params)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...params).changes)}})});return {db,binding:{prepare}};}
async function fixture(env){const {binding,db}=d1();const module=await import('../dist/worker.mjs?fixture='+randomUUID());return {db,fetch:(path,init)=>module.default.fetch(new Request(origin+path,init),{DB:binding,FRONTBASE_RELAY_SECRET:'secret-fixture-'.repeat(4),FRONTBASE_PUBLIC_ORIGIN:origin,FRONTBASE_CLOUDFLARE_OAUTH_CLIENT_ID:'client-fixture',FRONTBASE_CLOUDFLARE_OAUTH_SCOPES:'account-settings.read',FRONTBASE_VERCEL_OAUTH_CLIENT_ID:'client-fixture',FRONTBASE_VERCEL_OAUTH_CLIENT_SECRET:'secret-fixture',FRONTBASE_VERCEL_OAUTH_INTEGRATION_SLUG:'fixture',...env})};}
let f=await fixture({FRONTBASE_RELAY_MODE:'public-native'});assert.equal((await f.fetch('/health')).status,503,'public mode refuses missing notices');f.db.close();
f=await fixture({FRONTBASE_RELAY_MODE:'public-native',FRONTBASE_RELAY_PRIVACY:'privacy fixture '.repeat(8),FRONTBASE_RELAY_TERMS:'terms fixture '.repeat(8)});
assert.equal((await f.fetch('/health')).status,200);
assert.equal(await (await f.fetch('/privacy')).text(),'privacy fixture '.repeat(8));
const target={origin:'https://unknown.example',host:'cloudflare',purpose:'connect'};
assert.equal((await f.fetch('/connect?provider=cloudflare&challenge='+'x'.repeat(43)+'&target='+encodeURIComponent(JSON.stringify(target)))).status,409,'unregistered recipient cannot start public OAuth');
f.db.close();
f=await fixture({FRONTBASE_RELAY_MODE:'public-native',FRONTBASE_RELAY_PRIVACY:'privacy fixture '.repeat(8),FRONTBASE_RELAY_TERMS:'terms fixture '.repeat(8),FRONTBASE_VERCEL_OAUTH_CLIENT_SECRET:''});assert.equal((await f.fetch('/health')).status,503,'public mode refuses incomplete provider configuration');assert.equal(await (await f.fetch('/privacy')).text(),'privacy fixture '.repeat(8),'approved notices remain available before OAuth activation');assert.equal(await (await f.fetch('/terms')).text(),'terms fixture '.repeat(8));f.db.close();
f=await fixture({FRONTBASE_RELAY_MODE:'invalid'});assert.equal((await f.fetch('/health')).status,503,'invalid policy mode refuses startup');f.db.close();
const receiver='https://app.example',secret=randomBytes(32).toString('base64url');
const ready={FRONTBASE_RELAY_MODE:'public-native',FRONTBASE_RELAY_PRIVACY:'privacy fixture '.repeat(8),FRONTBASE_RELAY_TERMS:'terms fixture '.repeat(8)};
const google={FRONTBASE_GOOGLE_REPORT_CLIENT_ID:'relay.apps.googleusercontent.com',
    FRONTBASE_GOOGLE_REPORT_CLIENT_SECRET:'fixture-secret',FRONTBASE_GOOGLE_REPORT_RECEIVERS:JSON.stringify([{origin:receiver,secret}])};
const state=randomUUID();
const prepare={method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+secret},
    body:JSON.stringify({origin:receiver,tenant:'one',state,challenge:randomBytes(32).toString('base64url'),
        scopes:['https://www.googleapis.com/auth/analytics.readonly']})};
for(const invalid of [{},{...google,FRONTBASE_GOOGLE_REPORT_RECEIVERS:'malformed'}]){
    f=await fixture({...ready,...invalid});
    assert.equal((await f.fetch('/google-report/prepare',prepare)).status,503);
    assert.equal((await f.fetch('/health')).status,200,'Google cannot disable other providers');
    f.db.close();
}
f=await fixture({...ready,...google});
const response=await f.fetch('/google-report/prepare',prepare);
assert.equal(response.status,200);
const pending=await response.json();
const callback=await f.fetch('/google-report/callback?error=access_denied&state='+pending.state);
assert.equal(callback.status,303);
assert.equal(callback.headers.get('location'),receiver+'/api/visitors/providers/google/callback?state='+state+'&error=access_denied');
assert.equal((await f.fetch('/health')).status,200);
f.db.close();
console.log('PASS Google relay requires an explicit receiver and isolates incomplete configuration');
console.log('PASS public Worker requires notices, refuses unregistered receivers and fails closed for invalid mode');
