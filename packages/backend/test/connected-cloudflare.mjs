import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {randomUUID} from 'node:crypto';

const db=sqliteRunner(':memory:');await migrateUp(db);
const origin='https://school.test',account='a'.repeat(32),zone='b'.repeat(32),other='c'.repeat(32);
const first=randomUUID(),second=randomUUID();
let mode='',calls=0,auth='',revoke=false;
const mock=async(url,init)=>{
    const u=new URL(url);
    calls++;
    assert.equal(u.origin,'https://api.cloudflare.com');
    auth=new Headers(init.headers).get('authorization');
    const ok=result=>Response.json({success:true,result,secret:first});
    if(u.pathname.endsWith('/graphql')){
        const {query}=JSON.parse(init.body);
        if(mode==='deny'&&query.includes('zones('))return Response.json({errors:[{message:first}]});
        if(revoke)await db.exec("UPDATE edge_resources SET status='inactive' WHERE id=?",[connection]);
        return Response.json({data:{viewer:{accounts:[{probe:[],runs:[]}],zones:[{all:[{count:7,dimensions:{edgeResponseStatus:200}}]}]}}});
    }
    if(mode==='restricted')return new Response(first,{status:403});
    if(u.pathname.endsWith('/accounts'))return ok([{id:account,name:'Main'},{id:other,name:'Secondary'}]);
    if(u.pathname.endsWith('/zones')){
        assert.equal(u.searchParams.get('account.id'),account);
        return ok([{id:zone,name:'school.test',account:{id:account}},{id:other,name:'hidden.test',account:{id:other}}]);
    }
    if(u.pathname.endsWith('/workers/scripts'))return ok([{id:'project',secret:first},{id:'backup'}]);
    if(u.pathname.endsWith('/workers/routes'))return ok([{pattern:'school.test/*',script:'project'}]);
    throw Error('unexpected request');
};
const app=await createApiApp({makeRunner:async()=>db,sessionSecret:randomUUID(),externalFetch:mock,
    resolvePrincipal:async req=>({tenant:req.headers.get('tenant'),user:{role:req.headers.get('role'),id:'qa'}})});
async function call(path,data,tenant='_root',role='owner',method=data?'POST':'GET'){
    const r=await app.fetch(new Request(origin+'/api/'+path,{method,headers:{origin,tenant,role,'content-type':'application/json'},body:data?JSON.stringify(data):undefined}));
    const raw=await r.text();
    assert(!raw.includes(first)&&!raw.includes(second),'secret in response');
    return {status:r.status,data:raw?JSON.parse(raw):null};
}
const api=(path,...a)=>call('visitors/providers/'+path,...a);
const create=async(config,provider='cloudflare')=>{
    const r=await call('edge-providers/',{name:'Example',provider,config});
    assert.equal(r.status,201);
    return r.data.id;
};
const connection=await create({api_token:first});
const expired=await create({access_token:first,oauth:{expires_at:1}});
const wrong=await create({api_token:first},'other');
const cfg={connection,account,zone,host:'school.test',worker:'project'};
const scan=(input,...args)=>api('cloudflare/discover',input,...args);
const before=calls;
for(const id of [wrong,expired,'no-such-provider'])assert.equal((await scan({connection:id})).status,422);
assert.equal((await scan({connection},'another')).status,422);
assert.equal((await scan({connection},'_root','team_analyst')).status,403);
assert.equal((await scan({connection,account:'../../admin'})).status,422);
assert.equal((await api('cloudflare',{...cfg,token:first})).status,422);
assert.equal(calls,before);
const list=await scan({connection});
assert.equal(list.data.accounts.length,2);assert.equal(list.data.account,undefined);
const selected=await scan({connection,account});
assert.deepEqual(selected.data.zones,[{name:'school.test',id:zone}]);
assert.deepEqual(selected.data.workers,['backup','project']);
assert.equal(selected.data.suggested,'project');
assert.equal((await api('cloudflare',{...cfg,host:'other.test'})).status,422);
assert.equal((await api('cloudflare',{...cfg,worker:'missing'})).status,422);
mode='restricted';
assert((await scan({connection})).data.warnings.length>0);
assert.equal((await api('cloudflare',cfg)).status,200);
assert.equal((await api('cloudflare',undefined,'_root','owner','DELETE')).status,200);
mode='deny';
const denied=await api('cloudflare',cfg);
assert.equal(denied.status,422);assert.match(denied.data.detail,/Zone Analytics Read/);assert(!denied.data.detail.includes('Account Analytics Read'));
mode='';
assert.equal((await api('cloudflare',cfg)).status,200);
assert.equal((await api('status')).data.connection,connection);
const read=()=>api('read/cloudflare?days=1');
assert.equal((await read()).status,200);assert.equal(auth,'Bearer '+first);
const original=(await db.query('SELECT config FROM edge_resources WHERE id=?',[connection]))[0].config;
const updated=await create({api_token:second});
await db.exec('UPDATE edge_resources SET config=(SELECT config FROM edge_resources WHERE id=?) WHERE id=?',[updated,connection]);
assert.equal((await read()).status,200);assert.equal(auth,'Bearer '+second);
revoke=true;assert.equal((await read()).status,503);revoke=false;
assert.equal((await read()).status,409);
assert.equal((await api('status')).data.reconnect,true);
await db.exec("UPDATE edge_resources SET status='active',config=? WHERE id=?",[original,connection]);
assert.equal((await api('cloudflare',undefined,'_root','owner','DELETE')).status,200);
assert.equal((await read()).status,409);
assert.equal((await scan({connection})).status,200);
assert.equal((await api('cloudflare',cfg)).status,200);
await db.exec('DELETE FROM edge_resources WHERE id=?',[connection]);
assert.equal((await read()).status,409);
console.log('PASS two accounts, zone filtering, exact route, denied scopes, fallback, tenant isolation, rotation, revocation, unlink and deletion');
