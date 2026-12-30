import {Hono} from 'hono';
import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {migrateUp} from '../dist/db/migrations.js';
import {registerDiscovery} from '../dist/api/traffic-operations.js';
import {registerTraffic,trackLayout} from '../dist/api/visitor-traffic.js';
import {analyze} from '../dist/api/traffic-analysis.js';
const db=sqliteRunner(':memory:');await migrateUp(db);
const app=new Hono();
let active=true,reads=0;
registerDiscovery(app,db,async req=>new URL(req.url).hostname==='books.test'?'books':'bakery',async (t,r)=>{
  reads++;assert(!r.headers.has('cookie')&&!r.headers.has('authorization'));
  return active?Response.json({canonical:r.url,locale:r.url.includes('/ar/')?'ar':'en',title:t,description:'Published text',private:'forbidden'}):null;
});
app.use('*',async(c,next)=>{c.set('tenant','books');c.set('principal',{user:{role:c.req.header('actor'),id:'one'}});return next()});
registerTraffic(app,db,()=>new Date().toISOString());
const origin='https://books.test',url=origin+'/api/visitors/operations',root=origin+'/api/frontagent/discovery/';
const go=(action,input,actor='owner')=>app.request(url,{method:'POST',headers:{actor,origin,'content-type':'application/json'},body:JSON.stringify({action,input})});
const get=async()=> (await app.request(url,{headers:{actor:'owner'}})).json();
const publish={revision:0,paths:['/','/ar/','/sample/','/other/'],enabled:true,tasks:true};
assert.equal((await app.request(root+'card')).status,404);
assert.equal((await go('publish',publish,'viewer')).status,403);
assert.equal((await go('publish',{...publish,paths:['/api/']})).status,422);
const p=await go('publish',publish);assert.equal(p.status,200);
const {token}=await p.json();assert(token);
assert.equal((await app.request(root+'card')).status,200);
assert.equal((await app.request(root.replace('books','bakery')+'card')).status,404);
const data=await (await app.request(root+'sources')).json();
assert.equal(data.next,3);assert.equal(data.items[1].locale,'ar');assert.doesNotMatch(JSON.stringify(data),/forbidden/);
assert.match(await (await app.request(root+'sources?offset=3&format=markdown')).text(),/## books/);
const task=(bearer,id,fields=['title'],signal)=>app.request(root+'lookup',{method:'POST',headers:{authorization:'Bearer '+bearer,'idempotency-key':id,'content-type':'application/json'},body:JSON.stringify({path:'/',fields}),signal});
const id=crypto.randomUUID();
assert.equal((await task('bad',id)).status,403);
assert.equal((await task(token,id,['private'])).status,400);
assert.deepEqual((await (await task(token,id)).json()).fields,{title:'books'});
assert.equal((await task(token,id)).status,409);
assert.equal((await task(token,crypto.randomUUID(),['title'],AbortSignal.abort())).status,503);
active=false;
assert.equal((await (await app.request(root+'sources')).json()).items.length,0);
assert.equal((await go('publish',{...publish,revision:1,enabled:false})).status,200);
assert.equal((await task(token,crypto.randomUUID())).status,404);
assert.equal((await app.request(root+'card')).status,404);
assert(!JSON.stringify(await get()).includes(token));
await trackLayout(db,'books',new Request(origin+'/missing/'),{secret:'test'},async()=>new Response('missing',{status:404}));
const grant={revision:2,codes:['missing'],budget:1,until:new Date(Date.now()+86400000).toISOString()};
assert.equal((await go('policy',{...grant,until:new Date(0).toISOString()})).status,422);
assert.equal((await go('policy',grant)).status,200);
assert.equal((await (await go('simulate',{revision:3})).json()).items.length,1);
assert.equal((await get()).queue.length,0);
assert.equal((await go('run',{revision:3})).status,200);
assert.equal((await go('run',{revision:3})).status,409);
assert.equal((await get()).queue.length,1);
assert.equal((await go('rollback',{revision:4})).status,200);
assert.equal((await get()).queue.length,0);
assert.equal((await (await go('run',{revision:5})).json()).items.length,0);
for(const [counts,n,errors,expected] of [[{},0,0,[]],[{status:[['404',20]]},70,2,['availability','missing']],
 [{slow:[['Missing',3],['/reviews/',8]],channel:[['Internal',13]]},40,0,['latency','referrer']],
 [{crawlerPages:[['GPTBot · /library/',32]]},32,0,['discovery']],[{channel:[['Internal',2]]},20,0,[]]])
 assert.deepEqual(analyze(counts,n,errors).map(i=>i.code),expected);
console.log('PASS scope, public fields, denial, pagination, stale grants, cancellation, replay, diagnostics, simulation, budget, stop and rollback');

// Additional review cases, labeled after freezing the analyzer. The threshold
// describes referrals, never a claim that the caller is a human or employee.
const validation=[
 [{channel:[['Internal',249]]},1000,0,[]],
 [{channel:[['Internal',250]]},1000,0,['referrer']],
 [{status:[['401',70],['429',12]],slow:[['Other',15]]},82,0,[]],
 [{status:[['404',1]],slow:[['/guide/',10]]},100,0,['missing','latency']],
 [{channel:[['Off',9]],crawlerPages:[['Other crawler · /items/',3]]},9,1,['availability','discovery']],
 [{slow:[['Missing',10]],status:[['404',10]],channel:[['Internal',8]]},10,0,['missing','referrer']],
 [{channel:[['Direct / unknown',12]],status:[['503',12]]},12,12,['availability']],
 [{channel:[['Internal',7592]],crawlerPages:[['ShapBot · /program/',6000]],slow:[['/program/',5999]]},18826,0,['latency','discovery','referrer']],
];
for(const [counts,n,errors,labels] of validation)assert.deepEqual(analyze(counts,n,errors).map(x=>x.code),labels);
console.log('PASS eight additional aggregate review cases');
