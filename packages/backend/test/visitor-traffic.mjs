import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {trackLayout,decision} from '../dist/api/visitor-traffic.js';

const db=sqliteRunner(':memory:');
await migrateUp(db);
let time=Date.now();
const secret='visitors-qa-tenant-fixture-123456789';
const app=await createApiApp({makeRunner:async()=>db,sessionSecret:secret,now:()=>new Date(time).toISOString(),
    resolvePrincipal:async req=>({tenant:req.headers.get('tenant')??'_root',user:req.headers.get('actor')?{id:'fixture',role:req.headers.get('actor')}:null})});
const host='https://project.example';
const call=(path,method='GET',body,actor='owner',tenant='_root')=>app.fetch(new Request(host+'/api/'+path,{method,
    headers:{actor,tenant,origin:host,'content-type':'application/json'},body:body?JSON.stringify(body):undefined}));
const get=async(tenant)=>{const res=await call('visitors/report','GET',undefined,'owner',tenant);assert.equal(res.status,200);return res.json()};
const visit=(headers={},page='/',info={},tenant='_root',method='GET')=>trackLayout(db,tenant,new Request(host+page,{headers,method}),{secret},async data=>{
    Object.assign(data,{page,...info});
    return new Response('<body>OK</body>',{headers:{'content-type':'text/html','content-language':'en'}});
});
for(const actor of ['', 'viewer']){
    for(const [path,method] of [['report','GET'],['summary','GET'],['visits/id','DELETE'],['policy','PUT']]){
        assert.equal((await call('visitors/'+path,method,undefined,actor)).status,actor?403:401);
    }
}
let state=(await get()).state;
const save=(policy,revision=state.revision)=>call('visitors/policy','PUT',{policy,revision});
const bot={'user-agent':'ShapBot/1.0'};
for(let i=0;i<3;i++)assert.equal((await visit(bot)).status,200);
await visit({'x-frontbase-offline':'snapshot-v1'});
await visit({},'/api/me');
await visit({},'/',{},'_root','POST');
const baseline=await get();
assert.equal(baseline.requests,3);
assert.equal(baseline.crawlers,3);
assert.equal((await get('other')).requests,0);
// A synthetic tenant has two distinct same-site sources. All values
// are request counts, never an assertion of human identity.
const same={referer:host+'/previous/?q=private'};
await visit({...same,...bot},'/bot-page/',{},'mixed');
await visit(same,'/reader-page/',{},'mixed');
await visit({},'/reader-page/',{},'mixed');
const mixed=await get('mixed');
assert.equal(mixed.requests,3);
assert.equal(mixed.segments.remaining.requests,2);
assert.equal(mixed.segments.bots.requests,1);
assert.deepEqual(mixed.segments.remaining.counts.page,[['/reader-page/',2]]);
assert.deepEqual(mixed.segments.bots.counts.page,[['/bot-page/',1]]);
assert.deepEqual(mixed.segments.bots.counts.internal,[['ShapBot',1]]);
assert.deepEqual(mixed.segments.remaining.counts.internal,[['Unclassified',1]]);
assert(!JSON.stringify(mixed).includes('previous'));
for(const segment of Object.values(mixed.segments)){
    for(const key of ['date','status','channel','country','bot','page','device','locale','latency'])
        assert.equal(segment.counts[key].reduce((n,row)=>n+row[1],0),segment.requests,key);
    assert(!('receipts' in segment.counts));
}
for(let i=0;i<51;i++)await visit(bot,'/crawl-'+i+'/',{},'ranking');
await visit({},'/quiet/',{},'ranking');
assert.deepEqual((await get('ranking')).segments.remaining.counts.page,[['/quiet/',1]]);
const policy=state.policy;
assert.equal((await save({...policy,visits:true})).status,422);
const active={...policy.rules[0],action:'throttle',percent:25};
for(const n of [0,0.24,0.25,0.99])assert.equal(decision([active],'ShapBot','/',time,n),n<0.25?429:0);
assert.equal(decision([{...active,expires:new Date(time).toISOString()}],'ShapBot','/',time,0),0);
assert.equal(decision([{...active,action:'allow'},active],'ShapBot','/',time,0),0);
assert.equal((await save({...policy,rules:[{...active,percent:100}]})).status,422);
assert.equal((await save({...policy,rules:[{...active,action:'block'}]})).status,200);
assert.equal((await save(policy)).status,409);
assert.equal((await visit(bot)).status,403);
assert.equal((await visit(bot,'/',{},'other')).status,200);
for(const h of [{cookie:'a=b'},{authorization:'Bearer fixture'},{'user-agent':'NotShapBot'}])assert.equal((await visit({...bot,...h})).status,200);
assert.equal((await visit(bot,'/',{form:true})).status,200);
await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',['_root','privacy',JSON.stringify({enableVisitorTracking:true}),new Date().toISOString()]);
state=(await get()).state;
assert.deepEqual(state.history[0].policy,policy);
assert.equal((await save({...policy,visits:true,link:true,goals:[{name:'Start',path:'/'},{name:'Done',path:'/done/'}]})).status,200);
assert.match(await (await visit()).text(),/Allow visit/);
const cookies={cookie:'__Host-fb-visits='+crypto.randomUUID(),referer:'https://google.com/?q=private'};
await visit({...cookies,'sec-gpc':'1'});
await visit({...cookies,dnt:'1'});
assert.equal((await get()).visits.length,0);
await visit(cookies,'/',{userId:'private'});
await visit(cookies,'/done/',{authenticated:true,userId:'private'});
const data=await get();
assert.equal(data.visits.length,2);
assert.deepEqual(data.counts.receipts,[]);
assert.equal(data.counts.country[0][0],'Unknown');
assert.equal(data.funnel[1].completed,1);
assert.equal(data.visits[1].account,'');
assert.equal(data.visits[0].account.length,24);
assert(!JSON.stringify(data).includes('private'));
assert(!JSON.stringify(data).includes(cookies.cookie.slice(-36)));
const model='edge-workspace-models/profile';
const invoke=()=>call(model+'/tool','POST',{name:'traffic_summary',args:{}});
assert.equal((await invoke()).status,403);
assert.equal((await call(model,'PUT',{name:'Analyst',systemPrompt:'Answer briefly',tools:['traffic_summary'],skills:[]})).status,204);
const answer=await invoke();
assert.equal(answer.status,200);
const summary=JSON.parse((await answer.json()).result);
assert.equal(summary.requests,data.requests);
assert(!('state' in summary||'visits' in summary));
const erase=tenant=>call('visitors/visits/'+data.visits[0].id,'DELETE',undefined,'owner',tenant);
assert.equal((await (await erase('other')).json()).count,0);
assert.equal((await (await erase('_root')).json()).count,2);
assert.equal((await get()).visits.length,0);
time+=86400000*10;
assert.equal((await get()).requests,0);
console.log('Traffic, isolation, policy, consent, funnel, erasure and Workspace Agent checks passed');
