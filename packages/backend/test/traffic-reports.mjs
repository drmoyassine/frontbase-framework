import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';

const db=sqliteRunner(':memory:');
await migrateUp(db);
let calls=0,down=false;
const mock=async(url,init)=>{
    calls++;
    const u=new URL(url);
    if(down)return Response.json({error:'sensitive'}, {status:429});
    if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'access-fixture',refresh_token:'private-refresh'});
    if(u.hostname==='www.googleapis.com')return Response.json({rows:[]});
    if(u.hostname==='searchconsole.googleapis.com')return Response.json({inspectionResult:{indexStatusResult:{verdict:'PASS',coverageState:'Indexed',indexingState:'Allowed'}}});
    if(u.hostname==='analyticsdata.googleapis.com'){
        const payload=JSON.parse(init.body);
        if(payload.dimensions[0].name==='sessionGoogleAdsCampaignName')return Response.json({metadata:{currencyCode:'CAD'},rows:[{dimensionValues:[{value:'Spring'}],metricValues:[{value:'10.99'},{value:'2'}]}]});
        if(payload.dimensions.length===2)return Response.json({rows:[{dimensionValues:[{value:'Direct'},{value:'desktop'}],metricValues:payload.metrics.map(()=>({value:'1'}))}]});
    }
    if(u.hostname==='analyticsdata.googleapis.com')return Response.json({rows:[{dimensionValues:[{value:'Organic'}],metricValues:Array(5).fill({value:'3'})}]});
    if(u.hostname==='api.cloudflare.com')return Response.json({data:{viewer:{accounts:[{runs:[]}],zones:[{all:[{count:11,dimensions:{edgeResponseStatus:200}}]}]}}});
    throw Error('unexpected transport');
};
const app=await createApiApp({makeRunner:async()=>db,sessionSecret:'traffic-intelligence-test-secret-123456789',externalFetch:mock,
    resolvePrincipal:async req=>({tenant:req.headers.get('tenant')??'_root',user:req.headers.get('actor')?{id:'fixture',role:req.headers.get('actor')}:null})});
const origin='https://example.test';
const api=(path,method='GET',data,tenant='_root',actor='owner')=>app.fetch(new Request(origin+'/api/visitors/providers/'+path,{method,
 headers:{tenant,actor,origin,'content-type':'application/json'},body:data&&JSON.stringify(data)}));
const cf={token:'private-token',account:'a'.repeat(32),zone:'b'.repeat(32),host:'example.test',worker:'sample'};
assert.equal((await api('cloudflare','POST',cf,'_root','viewer')).status,403);
assert.equal((await api('cloudflare','POST',{...cf,host:'bad"host'})).status,422);
assert.equal(calls,0);
assert.equal((await api('cloudflare','POST',cf)).status,200);
assert.equal((await api('read/cloudflare?days=1','GET',undefined,'other')).status,409);
assert.equal((await (await api('read/cloudflare?days=1')).json()).rows[0][1],11);
const edge=await (await api('read/cloudflare?days=1')).json();
assert.equal(edge.rows.find(([key])=>key.startsWith('Edge requests'))[1],11);
assert.match(edge.note,/No matching Worker/);
assert.deepEqual(await (await api('status')).json(),{host:cf.host,worker:cf.worker});
assert.equal((await api('cloudflare','DELETE')).status,200);
assert.equal((await api('read/cloudflare?days=1')).status,409);
const grant=await api('google','POST',{client:'sample.apps.googleusercontent.com',secret:'private-test',property:'123',site:'sc-domain:example.test'});
assert.equal(grant.status,200);
const oauth=new URL((await grant.json()).url);
assert.equal(oauth.searchParams.get('code_challenge_method'),'S256');
const cb='google/callback?code=test&state='+oauth.searchParams.get('state');
assert.equal((await api(cb+'x')).status,403);
assert.equal((await api(cb)).status,302);
assert.equal((await api(cb)).status,403);
const result=await api('read/analytics');
assert.equal(result.status,200);
assert.match(await result.text(),/Organic/);
const n=calls;
await api('read/analytics');assert.equal(n,calls);
const report=async k=>(await api('read/'+k)).json();
assert.match((await report('journey')).rows[0][0],/Direct · desktop/);
assert.equal((await report('returning')).rows[0][1],3);
assert.match((await report('inspection?path=/')).scope,/Indexed/);
const ad=await report('ads');
assert.match(ad.note,/CAD/);assert.equal(ad.rows[0][1],10.99);
down=true;
assert.equal((await api('read/realtime')).status,503);
assert.doesNotMatch(await (await api('status')).text(),/secret|private|token/i);
assert.doesNotMatch(JSON.stringify(await db.query("SELECT value FROM settings WHERE key LIKE 'vu:report:%'")),/private-test|private-refresh/);
assert.equal((await api('google','DELETE')).status,200);
assert.equal((await api('read/analytics')).status,409);
console.log('PASS encrypted grants, provider separation, cache, denial, single-use OAuth, outage, disconnect');
