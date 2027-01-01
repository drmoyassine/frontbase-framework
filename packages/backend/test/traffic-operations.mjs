import {Hono} from 'hono';
import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {migrateUp} from '../dist/db/migrations.js';
import {registerDiscovery} from '../dist/api/traffic-operations.js';
import {registerTraffic,trackLayout} from '../dist/api/visitor-traffic.js';
import {analyze} from '../dist/api/traffic-analysis.js';
const db=sqliteRunner(':memory:');await migrateUp(db);
const app=new Hono();
let changed=false,foreign=false,active=true,reads=0,allowed=true;
const view=()=>allowed?Response.json({records:[{id:'verify1',values:{title:'Visible',hidden:'Never'}}],locale:'en',grant:{path:'/catalog/',component:'cards',coverage:'viewed'}},{headers:{'X-Frontbase-Offline':'records-v1'}}):null;
registerDiscovery(app,db,async req=>new URL(req.url).hostname==='books.test'?'books':'bakery',async (t,r)=>{
  reads++;assert(!r.headers.has('cookie')&&!r.headers.has('authorization'));
  if(r.headers.has('X-Frontbase-List'))return view();
  return active?Response.json({canonical:foreign?r.url.replace('books','foreign'):r.url,locale:r.url.includes('/ar/')?'ar':'en',title:changed?'Updated':t,description:'Published text',private:'forbidden'}):null;
});
app.use('*',async(c,next)=>{c.set('tenant','books');c.set('principal',{user:{role:c.req.header('actor'),id:'one'}});return next()});
let current=true;
const verifyTarget=async(t,r,audit)=>audit&&new URL(r.url).pathname==='/ar/'?
  Response.json({canonical:r.url,locale:'ar',title:'صفحة',description:'صفحة',image:true,structured:true,multilingual:true,alternates:[],private:'forbidden'}):r.headers.has("X-Frontbase-List")?view():current&&new URL(r.url).pathname==='/catalog/'?Response.json({canonical:r.url}):new Response(null,{status:404});
registerTraffic(app,db,()=>new Date().toISOString(),verifyTarget);
const origin='https://books.test',url=origin+'/api/visitors/operations',root=origin+'/api/frontagent/discovery/';
const go=(action,input,actor='owner')=>app.request(url,{method:'POST',headers:{actor,origin,'content-type':'application/json'},body:JSON.stringify({action,input})});
const get=async()=> (await app.request(url,{headers:{actor:'owner'}})).json();
const publish={revision:0,paths:['/','/ar/','/sample/','/other/'],enabled:true,tasks:true};
assert.equal((await app.request(root+'card')).status,404);
assert.equal((await go('publish',publish,'viewer')).status,403);
assert.equal((await go('publish',{...publish,paths:['/api/']})).status,422);
const audit=path=>go('audit-page',{revision:0,path});
for(const path of ['//other/','/api/admin/','/a/?q=x','/%2e%2e/'])assert.equal((await audit(path)).status,422);
assert.equal((await audit('/missing/')).status,404);
assert.equal((await go('audit-page',{revision:0,path:'/ar/'},'viewer')).status,403);
const review=await (await audit('/ar/')).json();
assert.equal(review.locale,'ar');assert.equal(review.issues.length,2);assert(!JSON.stringify(review).includes('forbidden'));
assert.equal((await get()).revision,0);
const p=await go('publish',publish);assert.equal(p.status,200);
const {token}=await p.json();assert(token);
assert.equal((await app.request(root+'card')).status,200);
assert.equal((await app.request(root.replace('books','bakery')+'card')).status,404);
const data=await (await app.request(root+'sources')).json();
assert.ok(Date.parse(data.items[1].readAt));
changed=true;
assert.equal((await (await app.request(root+'sources')).json()).items[1].title,'Updated');
changed=false;foreign=true;
assert.equal((await (await app.request(root+'sources')).json()).items.length,0);
foreign=false;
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

// Separate consent is required for comparison. Neither result is returned on a failed pair.
active=true;
const pair=async (auth,compareWith)=>app.request(root+'lookup',{method:'POST',headers:{authorization:'Bearer '+auth,'idempotency-key':crypto.randomUUID(),'content-type':'application/json'},body:JSON.stringify({path:'/',compareWith,fields:['title']})});
const update=async (action,data={})=>go(action,{...data,revision:(await get()).revision});
const one=await (await update('publish',publish)).json();
assert.equal((await pair(one.token,'/ar/')).status,403);
const two=await (await update('publish',{...publish,compare:true})).json();
assert.equal((await pair(two.token,'/not-granted/')).status,403);
assert.equal((await pair(one.token,'/ar/')).status,403);
const result=await (await pair(two.token,'/ar/')).json();
assert.deepEqual(result.sources.map(s=>s.locale),['en','ar']);
assert.deepEqual(result.sources.map(s=>Object.keys(s.fields)),[['title'],['title']]);
assert.deepEqual(result.different,[]);
active=false;
assert.equal((await pair(two.token,'/ar/')).status,404);

const spec={source:'/gone/',target:'/catalog/',hours:1,after:2,limit:1};
const request=(path='/gone/',headers={},status=404,owner='books')=>trackLayout(db,owner,new Request(origin+path,{headers}),
 {secret:'test',checkTarget:r=>verifyTarget(owner,r)},async()=>new Response('page',{status,headers:{'content-type':'text/html'}}));
assert.equal((await update('arm',{...spec,source:'/api/'})).status,422);
assert.equal((await update('arm',{...spec,target:'https://other.test/'})).status,422);
assert.equal((await update('arm',{...spec,source:'/catalog/'})).status,422);
assert.equal((await update('arm',{...spec,hours:170})).status,422);
assert.equal((await update('check-repair',spec)).status,200);
assert.equal((await request()).status,404);
assert.equal((await update('arm',spec)).status,200);
assert.equal((await update('arm',spec)).status,409);
assert.equal((await request('/gone/',{},404,'bakery')).status,404);
assert.equal((await request('/gone/',{},200)).status,200);
assert.equal((await request('/gone/?x=y')).status,404);
assert.equal((await request('/gone/',{cookie:'x=y'})).status,404);
assert.equal((await get()).repair.seen,0);
assert.equal((await request()).status,404);
current=false;
assert.equal((await request()).status,404);
current=true;
const attempts=await Promise.all([request(),request(),request()]);
assert.equal(attempts.filter(r=>r.status===302).length,1);
const moved=attempts.find(r=>r.status===302);
assert.equal(moved.headers.get('location'),'/catalog/');
assert.match(moved.headers.get('cache-control'),/no-store/);
assert.equal((await request()).status,404);
assert.equal((await update('stop-repair')).status,200);
assert.equal((await update('arm',{...spec,after:1})).status,200);
assert.equal((await update('rollback')).status,200);
assert.equal((await request()).status,404);
console.log('PASS comparison grants, competing paths, simulation, cookies, restored pages, revocation, concurrent cap and rollback');

active=true;
const v={...publish,paths:['/catalog/'],record:{path:'/catalog/',component:'cards',fields:['title']}};
assert.equal((await update('publish',v)).status,422);
const verified=await update('publish',{...v,recordCheck:'verify1'});
assert.equal(verified.status,200);
const key=(await verified.json()).token;
assert(!JSON.stringify(await get()).includes('verify1'));
const lookup=(recordId='verify1')=>app.request(root+'lookup',{method:'POST',headers:{authorization:'Bearer '+key,'idempotency-key':crypto.randomUUID(),'content-type':'application/json'},body:JSON.stringify({path:'/catalog/',recordId})});
assert.deepEqual((await (await lookup()).json()).fields,{title:'Visible'});
assert.equal((await lookup('another')).status,404);
allowed=false;
assert.equal((await lookup()).status,404);
console.log('PASS public record sample, field projection, mismatched ID and revoked view');
