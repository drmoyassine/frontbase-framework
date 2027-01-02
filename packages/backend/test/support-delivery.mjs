import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {migrateUp} from '../dist/db/migrations.js';
import {createApiApp} from '../dist/api/app.js';

import {createHmac} from 'node:crypto';
import {deliver} from '../../../scripts/support-receipt.mjs';
const receiptSecret=crypto.randomUUID();
const db=sqliteRunner(':memory:');
await migrateUp(db);
let clock=Date.now(), fail=false;
const mail=[];
const now=()=>new Date(clock).toISOString();
const app=await createApiApp({supportReceiptKey:receiptSecret,makeRunner:async()=>db,sessionSecret:'synthetic-support-isolated',now,cloudMode:true,
    resolvePrincipal:async req=>{
        const [tenant,id,role]=req.headers.get('actor')?.split('/')??[];
        return {tenant,user:id?{id,role,email:id+'@example.org',impersonated:id==='proxy'}:null};
    },inquiryMail:async msg=>{mail.push(msg);if(fail)throw Error('simulated timeout');}});
const ada='one/ada/owner',other='one/peer/admin',bob='two/ada/owner',root='_root/admin/master_admin';
const call=async(actor,op,input,code=200,extra={},kit)=>{
    const guest=actor?.startsWith('guest');
    const res=await app.request('https://unit.test/api/'+(guest?'public/support/access':'support'),
        {method:'POST',headers:{origin:'https://unit.test','content-type':'application/json',
        ...(guest?{'x-support-session':actor.slice(5)}:actor?{actor}:{}),...extra},body:JSON.stringify({op,input,kit})});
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
await call('guest','code','locked@example.org');
const nextCode=mail.at(-1).text.match(/[a-f0-9-]{36}/)[0];
const renewed=await call('guest','verify',nextCode);
assert.equal((await call('guest'+renewed.session,'read',g.id)).id,g.id);
assert.equal((await db.query("SELECT COUNT(*) AS n FROM support_records WHERE kind='session'"))[0].n,1);
await call('guest','code','another@example.org');
const otherCode=mail.at(-1).text.match(/[a-f0-9-]{36}/)[0];
const outsider=await call('guest','verify',otherCode);
await call('guest'+outsider.session,'read',g.id,404);
console.log('Support isolation, portal, thread, revocation, replay and simulated delivery checks passed');
const post=(title,issue=22,article=false)=>call(root,'staff.post',{title,body:'Approved public content',category:'Automations',approved:true,issue,article});
const {id}=await post('Workflow diagnostics');
row=await staff(row,'route',{card:id,issue:22});
assert.deepEqual((await call(ada,'read',t.id)).update,{title:'Workflow diagnostics',stage:'Ideas'});
const duplicate=await post('Step failures');
const article=await post('Reading execution logs',23,true);
await call(other,'staff.post',{title:'bad'},403);
const board=async()=>app.request('https://unit.test/api/public/support/board').then(r=>r.json());
const find=async()=> (await board()).find(x=>x.id===id);
const vote=(card,follow=true)=>call(ada,'react',{card,follow,vote:follow});
await vote(id);await vote(duplicate.id);
await call(root,'staff.curate',{id:duplicate.id,version:1,merge:id,approved:true});
assert.equal((await find()).votes,1);
await vote(id,false);assert.equal((await find()).votes,0);await vote(id);
await call(ada,'comment',{card:id,body:'Review me'});
assert.equal((await find()).comments.length,0);
const [c]=await call(root,'staff.pending');
await call(root,'staff.moderate',{id:c.id,version:c.version,approve:true});
assert.equal((await find()).comments.length,1);
assert.ok(!JSON.stringify(await board()).includes('INTERNAL'));
assert.equal((await find()).issue,undefined);
// Real signing timestamps must match the receiver after the simulated guest expiry.
clock=Date.now();
const event={card:id,issue:22,pr:101,sha:'a'.repeat(40),environment:'production',passed:true,at:now()};
async function receipt(input,expected=200,secret=receiptSecret){
    const stamp=String(clock),raw=JSON.stringify({...event,...input});
    const h=createHmac('sha256',secret).update(stamp+'.'+raw).digest('hex');
    const result=await app.request('https://unit.test/api/public/support/receipt',{method:'POST',body:raw,headers:{'X-Support-Time':stamp,'X-Support-Signature':h}});
    assert.equal(result.status,expected);if(expected===200)return result.json();
}
await receipt({sequence:1,action:'opened'},404,'bad');
await deliver({...event,sequence:1,action:'opened'},{SUPPORT_RECEIPT_KEY:receiptSecret,SUPPORT_ORIGIN:'https://unit.test'},
    (url,init)=>app.request(String(url),init));
await receipt({sequence:3,action:'merged'},409);
await receipt({sequence:2,action:'failed',passed:undefined});
await receipt({sequence:3,action:'merged',passed:undefined},409);
await receipt({sequence:3,action:'merged'});
assert.equal((await find()).stage,'Ready for release');
assert.equal((await call(ada,'read',t.id)).update.stage,'Ready for release');
const cloud={sequence:4,action:'verified',distribution:'Cloud',version:'v98'};
await receipt({...cloud,sha:'b'.repeat(40)},409);
await receipt({...cloud,environment:'preview'},409);
await receipt(cloud);
assert.equal((await receipt(cloud)).duplicate,true);
assert.equal((await find()).stage,'Released');
assert.ok((await call(ada,'board')).find(x=>x.id===id).unread);
await receipt({...cloud,sequence:5,distribution:'npm',version:'0.9.0'});
await receipt({...cloud,sequence:6,action:'withdrawn'});
assert.equal((await find()).stage,'Released');
assert.equal((await find()).releases[0].action,'withdrawn');
const revision=(await find()).version;
for(const replay of [cloud,{...cloud,sequence:5,distribution:'npm',version:'0.9.0'},{...cloud,sequence:6,action:'withdrawn'}]){
    await deliver({...event,...replay},{SUPPORT_RECEIPT_KEY:receiptSecret,SUPPORT_ORIGIN:'https://unit.test'},
        (url,init)=>app.request(String(url),init));
}
assert.equal((await find()).version,revision);
assert.equal((await find()).releases[0].action,'withdrawn');
await receipt({...cloud,sequence:6,action:'withdrawn',version:'v99'},409);
await receipt({sequence:7,action:'testing',passed:undefined});
await receipt({sequence:8,action:'merged'});
await receipt({...cloud,sequence:9,distribution:'Docker',version:'0.9.0'});
assert.equal((await find()).releases.find(r=>r.distribution==='Docker').action,'verified');
await vote(id,false);
assert.equal((await call(ada,'board')).find(x=>x.id===id).following,false);
await call(root,'staff.curate',{id:article.id,version:1,hide:true,approved:true});
assert.ok(!(await board()).some(x=>x.id===article.id));
console.log('Board, approval, merged votes, signed events, channel verification and rollback passed');
const local=(actor,kit,op,input,code=200)=>call(actor,op,input,code,{},kit);
await call('one/guest/editor','install','helpdesk',404);
await call(ada,'install','helpdesk',404,{'X-Project-Id':crypto.randomUUID()});
for(const kit of ['helpdesk','feedback','knowledge']){
    await call(ada,'install',kit);await call(ada,'install',kit,409);
    await call(bob,'install',kit);
    if(kit==='helpdesk'){
        const own=await local(ada,kit,'new',draft);
        await local(bob,kit,'staff.read',own.id,404);
        assert.equal((await local(ada,kit,'staff.list')).tickets.length,1);
        assert.equal((await local(bob,kit,'staff.list')).tickets.length,0);
        assert.equal((await local(ada,kit,'staff.metrics')).total,1);
        clock+=25*3600000;
        assert.equal((await local(ada,kit,'staff.metrics')).overdue.length,1);
        assert.equal((await local(ada,kit,'read',own.id)).diagnostics,undefined);
        assert.ok(!JSON.stringify(await local(ada,kit,'staff.export')).includes('Private reproduction'));
    }else{
        const card={title:'Local only',category:'App',approved:true,body:'No tenant leak',article:kit==='knowledge'};
        await local(ada,kit,'staff.post',card);
        assert.equal((await local(ada,kit,'board')).length,1);
        assert.equal((await local(bob,kit,'board')).length,0);
        assert.ok(!(await board()).some(x=>x.title==='Local only'));
    }
}
// An existing sibling project gets its own store even for the same owner.
const sibling=crypto.randomUUID(),selection={'X-Project-Id':sibling};
await db.exec('INSERT INTO cloud_projects(tenant_slug,id,name,created_at) VALUES(?,?,?,?)',['one',sibling,'Sibling',now()]);
assert.deepEqual((await call(ada,'modules',undefined,200,selection)).installed,[]);
await call(ada,'read',t.id,404,selection);
await call(ada,'install','helpdesk',200,selection);
assert.equal((await call(ada,'staff.list',undefined,200,selection,'helpdesk')).tickets.length,0);
await db.exec('INSERT INTO cloud_project_members(tenant_slug,project_id,user_id,role) VALUES(?,?,?,?)',['one',sibling,'member','editor']);
const member='one/member/editor';
await call(member,'staff.list',undefined,403,selection,'helpdesk');
const owned=await call(member,'new',draft,200,selection,'helpdesk');
await call(ada,'staff.read',owned.id,200,selection,'helpdesk');
await call(ada,'staff.read',owned.id,404,{},'helpdesk');
await db.exec('DELETE FROM cloud_project_members WHERE tenant_slug=? AND project_id=? AND user_id=?',['one',sibling,'member']);
await call(member,'read',owned.id,404,selection,'helpdesk');
await call('_root/admin/editor','staff.read',t.id,403);
const hidden=await call(root,'staff.read',t.id);
await staff(hidden,'route',{card:article.id});
assert.equal((await call(ada,'read',t.id)).update,undefined);
// Saturate the card partition. Existing content remains available for moderation.
const {Records}=await import('../dist/api/support/records.js');
const {createSecretCipher}=await import('../dist/db/secret-cipher.js');
const scoped=new Records(db,await createSecretCipher('demo-secret'),now,undefined,'capacity');
for(let i=0;i<250;i++)await scoped.put('card',{id:String(i),owner:'a',version:0,data:{title:'Test'}});
await assert.rejects(scoped.put('card',{id:'extra',owner:'a',version:0,data:{}}),e=>e.status===409);
const original=await scoped.find('card','0');
await scoped.put('card',original);
assert.equal((await scoped.list('card',undefined,251)).length,250);
console.log('Three isolated kit installs across two workspaces, metrics and expiry passed');
