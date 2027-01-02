import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {edgeReport} from '../dist/api/traffic-reports.js';
import {migrateUp} from '../dist/db/migrations.js';

const db=sqliteRunner(':memory:');
await migrateUp(db);
let calls=0,down=false,oversize=0;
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
    if(u.hostname==='api.cloudflare.com'){
        const query=JSON.parse(init.body).query;
        if(oversize&&(oversize===2||query.includes('limit:2500,')))return Response.json({untrusted:'private'.repeat(72000)});
        if(oversize)assert.match(query,/agents:httpRequestsAdaptiveGroups\(limit:500,/);
        const agents=oversize?[{count:4,dimensions:{userAgent:'bingbot/1.0 private'}}]:undefined;
        return Response.json({data:{viewer:{accounts:[{runs:[]}],zones:[{agents,all:[{count:11,dimensions:{edgeResponseStatus:200}}]}]}}});
    }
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
assert.match(edge.note,/Agent groups unavailable/);
assert(!edge.rows.some(([key])=>key.includes('claimed requests')));

// Exercise provider grouping independently of the encrypted grant fixture.
// Counts are already sampled estimates. Never scale them by sampleInterval.
const group=(userAgent,count)=>({dimensions:{userAgent},count,avg:{sampleInterval:4}});
const readEdge=(agents,all=[{count:19,dimensions:{edgeResponseStatus:200}},{count:2,dimensions:{edgeResponseStatus:503}}])=>
    edgeReport(async(url,init)=>{
        assert.equal(url,'https://api.cloudflare.com/client/v4/graphql');
        const {query}=JSON.parse(init.body);
        assert.match(query,/agents:httpRequestsAdaptiveGroups\(limit:2500,orderBy:\[count_DESC\]/);
        assert.match(query,/dimensions\{userAgent\}count/);
        assert.equal(query.match(/clientRequestHTTPHost:"example.test",requestSource:"eyeball"/g)?.length,4);
        assert.match(query,/api:httpRequestsAdaptiveGroups[^}]*clientRequestPath_like:"\/api\/%"/);
        assert.match(query,/web:httpRequestsAdaptiveGroups[^}]*clientRequestPath_notlike:"\/api\/%"/);
        assert.doesNotMatch(query.replace(/clientRequestPath_(?:not)?like:"\/api\/%"/g,''),/userAgent_like|clientIP|clientRequestPath|clientRequestQuery/);
        const hit=(edgeResponseContentTypeName,edgeResponseStatus,count)=>({dimensions:{edgeResponseContentTypeName,edgeResponseStatus},count});
        const api=[hit('js',200,5)],web=[hit('html',200,10),hit('html',503,2),hit('css',200,3),hit(null,499,1)];
        return {data:{viewer:{accounts:[{runs:[]}],zones:[{all,agents,api,web}]}}};
    },cf,7,Date.UTC(2026,11,31));
const declared=await readEdge([
    group('bingbot/1.0',3),group('Mozilla/5.0 (compatible; bInGbOt/2.0; +https://private.example)',4),
    group('GPTBot/1.0 OAI-SearchBot/1.0',2),group('ChatGPT-User/1.0',3),group('CLAUDEBOT/1.0',2),
    group('ShapBot/1.0',1),group('PrivateClient/1.0',6)
]);
const metrics=Object.fromEntries(declared.rows);
assert.equal(metrics['API paths · requests'],5);
assert.equal(metrics['HTML · requests'],12);
assert.equal(metrics['HTML · 5xx'],2);
assert.equal(metrics['Static types · requests'],3);
assert.equal(metrics['Other or unknown · disconnects (499)'],1);
assert.equal(metrics['Edge requests · all statuses'],21);
assert.equal(metrics['Edge responses · 5xx'],2);
assert.equal(metrics['Requests in returned agent groups'],21);
assert.equal(metrics['Bingbot · claimed requests'],7);
assert.equal(metrics['Multiple claims · claimed requests'],2);
assert.equal(metrics['Search · declared bot requests'],7);
assert.equal(metrics['Training · declared bot requests'],2);
assert.equal(metrics['User-initiated retrieval · declared bot requests'],3);
assert.equal(metrics['Unknown or mixed · declared bot requests'],3);
assert.match(declared.note,/Sampled edge estimates/);
assert.doesNotMatch(declared.note,/Incomplete/);
assert.doesNotMatch(JSON.stringify(declared),/private|Mozilla|GPTBot|OAI-SearchBot|userAgent/i);
const incomplete=await readEdge([group('bingbot/2',4),group(null,1),group('Googlebot/2',null)]);
assert.equal(Object.fromEntries(incomplete.rows)['Requests in returned agent groups'],4);
assert.match(incomplete.note,/Incomplete agent coverage/);
assert.equal(Object.fromEntries(incomplete.rows)['Edge requests · all statuses'],21);
const tail=await readEdge([...Array.from({length:1718},(_,i)=>group('Client/'+i,2)),group('OAI-SearchBot/1',1)],
    [{count:3437,dimensions:{edgeResponseStatus:200}}]);
assert.equal(Object.fromEntries(tail.rows)['Search · declared bot requests'],1);
assert.doesNotMatch(tail.note,/Incomplete|limit reached/);
const limited=await readEdge(Array.from({length:2500},(_,i)=>group('GPTBot/'+i,1)),
    Array.from({length:50},(_,i)=>({count:50,dimensions:{edgeResponseStatus:200+i}})));
assert.equal(Object.fromEntries(limited.rows)['Training · declared bot requests'],2500);
assert.match(limited.note,/Agent group limit reached/);
assert.match(limited.note,/Group limit reached/);
assert.match(limited.note,/Incomplete agent coverage/);
oversize=1;
const beforeLimit=calls;
const reduced=await (await api('read/cloudflare?days=7')).json();
assert.equal(calls,beforeLimit+2);
assert.match(reduced.note,/Sampled edge estimates/);
assert.match(reduced.note,/Response size limit reached.*partial/);
assert.equal(Object.fromEntries(reduced.rows)['Bingbot · claimed requests'],4);
assert.equal(Object.fromEntries(reduced.rows)['Edge requests · all statuses'],11);
assert.doesNotMatch(JSON.stringify(reduced),/private|untrusted/);
oversize=2;
const rejected=await api('read/cloudflare?days=30');
assert.equal(rejected.status,503);
assert.doesNotMatch(await rejected.text(),/private|untrusted/);
assert.equal(calls,beforeLimit+4);
oversize=0;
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
