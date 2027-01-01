// Run after building the backend and full Worker. Uses a disposable local D1.
import {createRequire} from 'node:module';
import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=createRequire(realpathSync(join(root,'node_modules/wrangler/package.json')))('miniflare');
const email='operator@example.test',password=randomUUID()+'Aa1!',origin='https://fixture.example';
const opts=convertV4MiniflareOptions({name:'vu-fixture',modulesRoot:join(root,'examples/cf-full/dist'),modules:['worker.mjs','pg-worker.mjs'].map(name=>({type:'ESModule',path:join(root,'examples/cf-full/dist',name)})),
 compatibilityDate:'2026-09-14',compatibilityFlags:['nodejs_compat'],host:'127.0.0.1',port:0,
 d1Databases:{DB:'vu-disposable'},bindings:{ADMIN_EMAIL:email,ADMIN_PASSWORD:password,ADMIN_ROLE:'owner',SESSION_SECRET:randomUUID()},
 outboundService:()=>new Response('Offline',{status:403})});
const mf=new Miniflare({...opts,telemetry:{enabled:false}});
try{
 let cookie='';
 const call=(path,method='GET',body)=>mf.dispatchFetch(origin+'/api/'+path,{method,headers:{cookie,origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
 const report=async()=>{const r=await call('visitors/report');assert.equal(r.status,200);return r.json()};
 assert.equal((await call('visitors/report')).status,401);
 const auth=await call('auth/login','POST',{email,password});assert.equal(auth.status,200);
 cookie=auth.headers.get('set-cookie').split(';')[0];
 const {state}=await report();
 assert.equal(state.policy.rules[0].percent,0);
 const {trackLayout,attributeReceipt}=await import('../../../packages/backend/dist/api/visitor-traffic.js');
 const {d1RunnerFromBinding}=await import('../../../packages/edge-infra/dist/index.js');
 const db=d1RunnerFromBinding(await mf.getD1Database('DB'));
 const owner=(await db.query('SELECT tenant_slug FROM users WHERE email=?',[email]))[0].tenant_slug;
 const secret=randomUUID();
 const hit=async()=>trackLayout(db,owner,new Request(origin+'/',{headers:{'User-Agent':'ShapBot/1.0'}}),{secret},async meta=>{
     meta.page='/';
     return new Response('<body>OK</body>',{headers:{'content-type':'text/html','content-language':'en'}});
 });
 const probes=await Promise.all(Array.from({length:16},hit));
 assert(probes.every(r=>r.status===200));
 const counts=await report();
 assert.equal(counts.segments.bots.requests,16);
 assert.equal(counts.segments.remaining.requests,0);
 assert.equal(counts.crawlers,16);assert.equal(counts.limited,0);assert.equal(counts.visits.length,0);
 console.log('PASS D1 concurrency, 16/16 ShapBot recorded, 0 throttled, 0 visit IDs');
 const save=(days)=>call('visitors/policy','PUT',{revision:state.revision,policy:{...state.policy,days}});
 assert.deepEqual((await Promise.all([save(6),save(8)])).map(r=>r.status).sort(),[200,409]);
 assert.equal((await report()).state.revision,1);
 console.log('PASS isolated Worker + D1 admin, report, simultaneous revision collision, monitor only');
 const prefs=await report();
 await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO UPDATE SET value=excluded.value',[owner,'privacy',JSON.stringify({enableVisitorTracking:true}),new Date().toISOString()]);
 assert.equal((await call('visitors/policy','PUT',{revision:1,policy:{...prefs.state.policy,visits:true,attribution:true}})).status,200);
 const id=randomUUID(),token=randomUUID();
 const headers={cookie:'__Host-fb-visits='+id+'; __Host-fb-credit='+id,referer:'https://search.google.com/'};
 const res=await trackLayout(db,owner,new Request(origin+'/',{headers}),{secret},async m=>{m.page='/';return new Response('<body>OK</body>',{headers:{'content-type':'text/html'}})});
 assert.match(await res.text(),/fb-credit/);
 const at=new Date().toISOString();
 await db.exec('INSERT INTO public_inquiries (tenant_slug,id,form_id,payload_hash,encrypted_payload,workflow_status,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)',[owner,token,'form','hash','test','completed',at,new Date(Date.now()+86400000).toISOString()]);
 await attributeReceipt(db,owner,new Request(origin+'/',{headers}),secret,token,'application',at);
 const body={submissionId:token,outcome:{stage:'won',currency:'EUR',amountMinor:9900}};
 assert.equal((await call('visitors/outcomes','POST',body)).status,200);
 assert.equal((await call('visitors/outcomes','POST',body)).status,200);
 const outcome=(await report()).outcomes;
 assert.equal(Object.fromEntries(outcome.rows)['Search · EUR minor units'],9900);
 const retained=(await report()).visits;
 assert.equal(retained.length,1);
 assert.equal((await call('visitors/visits/'+retained[0].id,'DELETE')).status,200);
 assert.deepEqual((await report()).outcomes.rows,[]);
 console.log('PASS D1 linked submission, outcome replay and erasure');
} finally{await mf.dispose()}