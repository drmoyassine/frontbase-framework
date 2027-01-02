import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {migrateUp} from '../dist/db/migrations.js';
import {createApiApp} from '../dist/api/app.js';

const db=sqliteRunner(':memory:');
await migrateUp(db);
let clock=Date.now(), fail=false;
const mail=[];
const now=()=>new Date(clock).toISOString();
const app=await createApiApp({makeRunner:async()=>db,sessionSecret:'synthetic-support-isolated',now,cloudMode:true,
    resolvePrincipal:async req=>{
        const [tenant,id,role]=req.headers.get('actor')?.split('/')??[];
        return {tenant,user:id?{id,role,email:id+'@example.org',impersonated:id==='proxy'}:null};
    },inquiryMail:async msg=>{mail.push(msg);if(fail)throw Error('simulated timeout');}});
const ada='one/ada/owner',other='one/peer/admin',bob='two/ada/owner',root='_root/admin/master_admin';
const call=async(actor,op,input,code=200,extra={})=>{
    const guest=actor?.startsWith('guest');
    const res=await app.request('https://unit.test/api/'+(guest?'public/support/access':'support'),
        {method:'POST',headers:{origin:'https://unit.test','content-type':'application/json',
        ...(guest?{'x-support-session':actor.slice(5)}:actor?{actor}:{}),...extra},body:JSON.stringify({op,input})});
    const data=await res.json();
    assert.equal(res.status,code,op+' '+res.status+' '+(data.detail??''));return data;
};
const draft={request:crypto.randomUUID(),title:'Missing card',body:'Private reproduction',category:'Bug',source:'Workspace Agent',consent:true,diagnostics:'Approved text only'};
await call(null,'mine',undefined,401);
await call(ada,'new',draft,403,{origin:'https://another.test'});
await call(ada,'new',{...draft,consent:false},400);
const t=await call(ada,'new',draft);
await call(ada,'new',draft,409);
for(const user of [other,bob,'one/bad/master_admin','_root/proxy/master_admin']){
    await call(user,'read',t.id,404);
    await call(user,'staff.list',undefined,user.includes('proxy')?404:403);
}
await call(ada,'read',t.id,404,{'X-Project-Id':crypto.randomUUID()});
assert.equal((await call(ada,'mine')).tickets.length,1);
assert.equal((await call(root,'staff.list')).tickets.length,1);
const staff=(row,action,props={},code)=>call(root,'staff.change',{id:row.id,version:row.version,action,...props},code);
let row=await staff(t,'note',{body:'INTERNAL ONLY'});
assert.ok(!JSON.stringify(await call(ada,'read',t.id)).includes('INTERNAL ONLY'));
await call(ada,'change',{id:t.id,version:row.version,action:'note',body:'spoof'},404);
row=await staff(row,'route',{assignee:'Ops',priority:'Urgent',state:'Waiting for customer',tags:'bug'});
const before=row;
row=await staff(row,'reply',{body:'Can you reproduce?'});
await staff(before,'reply',{body:'Duplicate'},409);
assert.equal(mail.length,1);
assert.equal(mail[0].to,'ada@example.org');
assert.ok(!JSON.stringify(mail).includes('INTERNAL'));
row=await call(ada,'change',{id:t.id,version:row.version,action:'reply',body:'Yes'});
assert.equal(row.state,'Open');
row=await call(ada,'change',{id:t.id,version:row.version,action:'revoke'});
assert.equal((await call(root,'staff.read',t.id)).diagnostics,undefined);
fail=true;
row=await staff(row,'reply',{body:'Portal still works'});
assert.equal(row.history.at(-1).delivery,'unknown');
await staff(row,'notify',{},409);
assert.equal(mail.length,2);
fail=false;
row=await staff(row,'route',{state:'Resolved'});
row=await call(ada,'change',{id:t.id,version:row.version,action:'reopen'});
assert.equal(row.state,'Reopened');
assert.ok(!JSON.stringify(await db.query('SELECT * FROM support_records')).includes('Private reproduction'));
await call('guest','code','locked@example.org');
const code=mail.at(-1).text.match(/[a-f0-9-]{36}/)[0];
const {session}=await call('guest','verify',code);
await call('guest','verify',code,403);
const guest='guest'+session;
await call(guest,'read',t.id,404);
await call(guest,'staff.list',undefined,404);
const g=await call(guest,'new',draft);
assert.notEqual(g.id,t.id);
clock+=31*60000;
await call(guest,'read',g.id,403);
console.log('Support isolation, portal, thread, revocation, replay and simulated delivery checks passed');
