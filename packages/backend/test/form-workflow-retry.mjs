import assert from 'node:assert/strict';
import {Hono} from 'hono';
import {sqliteRunner} from '@frontbase/edge-infra';
import {migrateUp} from '../dist/db/migrations.js';
import {createSecretCipher} from '../dist/db/secret-cipher.js';
import {Phase2Store} from '../dist/db/phase2-store.js';
import {snapshotWorkflow} from '../dist/compat/workflow-authoring.js';
import {registerInquiryRoute,registerInquiryInbox,deliverInquiry} from '../dist/compat/routes/inquiries.js';
import {commitFormRecord} from '../dist/compat/form-record-write.js';
import {inquiryTickets} from '../dist/compat/inquiries.js';

const db=sqliteRunner(':memory:'), remote=sqliteRunner(':memory:'), now=()=>new Date().toISOString();
await migrateUp(db);
await remote.exec('CREATE TABLE contacts(id INTEGER PRIMARY KEY, name TEXT UNIQUE)');
const tenant='test',origin='https://form.example',cipher=await createSecretCipher('isolated-record-form'),app=new Hono();
const phase=new Phase2Store(db,tenant,cipher), id=crypto.randomUUID();
const nodes=[{id:'trigger',type:'trigger',position:{x:0,y:0}},{id:'notify',type:'http_request',position:{x:1,y:0},inputs:[
    {name:'method',value:'POST',type:'string'},{name:'url',value:'https://workflow.example/fixture',type:'string'}]}];
const edges=[{id:'t',source:'trigger',target:'notify',sourceOutput:'payload',targetInput:'body'}];
await phase.upsertWorkflow({id,name:'Record saved',nodes:JSON.stringify(nodes),edges:JSON.stringify(edges),isActive:true},now());
const workflow=await phase.getWorkflow(id), version=await snapshotWorkflow(phase,workflow,now(),'Published','fixture');
await phase.publishWorkflowIfVersion(id,Number(workflow.version),now());
const target={datasourceId:'fixture',table:'contacts',mode:'create',uniqueColumns:['name']};
const form={version:1,title:'Contact',submitLabel:'Save',recordTarget:target,fields:[{name:'name',label:'Name',type:'text',required:true}],
    submission:{kind:'inquiry',workflow:{id,versionId:version.id,idempotentHttp:true}}};
const context={owner:tenant,path:'/contact/',search:'',pageId:'test-page',revision:'v1',locale:'en',formId:'record-form',collection:null,recordId:null,parentId:null};
let authorized=false,attempts=0, dropRecordAck=false;
const effects=new Set();
const transport=async (input,init)=>{
    assert.equal(String(input),'https://workflow.example/fixture');
    const event=JSON.parse(init.body).record;
    assert.equal((await remote.query('SELECT count(*) AS n FROM contacts WHERE name=?',[event.fields.name]))[0].n,1);
    const header=new Headers(init.headers).get('Idempotency-Key');
    assert.ok(header);
    effects.add(header);attempts++;
    return new Response('test',{status:attempts===1?503:200});
};
const actions={canWriteRecord:async()=>authorized,writeRecord:async(target,fields,ctx,key,hash)=>{
    await commitFormRecord(remote,'sqlite',target,fields,'id',ctx.recordId,key,hash);
    if(dropRecordAck){dropRecordAck=false;throw Error('lost remote acknowledgement');}
}};
registerInquiryRoute(app,db,cipher,now,async()=>tenant,()=>phase,transport,async(owner,req,inspect)=>{
    await inspect(context,form);return new Response('fixture');
},{secret:'isolated-record-form',bot:async()=>false},actions);
app.use('/api/inquiries/*',async(c,next)=>{c.set('tenant',tenant);c.set('principal',{tenant,user:{id:'fixture',role:'owner'}});return next();});
registerInquiryInbox(app,db,cipher,now,(owner,event,replay)=>deliverInquiry(phase,event,transport,actions,replay),undefined,actions.writeRecord);
const ticket=()=>inquiryTickets(cipher)(context,form);
const submit=(token,name)=>app.request(origin+'/api/public/inquiries',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({_ticket:token,name})});
const first=await ticket();
assert.equal((await submit(first,'Alice')).status,403);
authorized=true;
const spam=await app.request(origin+'/api/public/inquiries',{method:'POST',headers:{Origin:origin},
    body:new URLSearchParams({_ticket:first,name:'Alice',_fb_optional:'filled'})});
assert.equal(spam.status,422);
assert.deepEqual(await remote.query('SELECT id FROM contacts'),[]);
assert.deepEqual((await Promise.all([submit(first,'Alice'),submit(first,'Alice')])).map(r=>r.status),[200,200]);
assert.equal(attempts,1);
assert.equal((await submit(first,'Changed')).status,409);
assert.equal((await submit(await ticket(),'Alice')).status,409);
assert.equal(attempts,1);
const [receipt]=await db.query("SELECT id FROM public_inquiries WHERE workflow_status='needs_review'");
const recovery=await app.request(origin+'/api/inquiries/'+receipt.id+'/reconcile',{method:'POST',headers:{origin}});
assert.deepEqual(await recovery.json(),{status:'completed'});
assert.equal(attempts,2);assert.equal(effects.size,1);
assert.equal((await remote.query('SELECT count(*) AS n FROM frontbase_form_write_receipts'))[0].n,1);
dropRecordAck=true;
assert.equal((await submit(await ticket(),'Bob')).status,409);
assert.equal(attempts,2);
const [bob]=await db.query("SELECT id FROM public_inquiries WHERE workflow_status='awaiting_record' ORDER BY rowid DESC LIMIT 1");
const afterAck=await app.request(origin+'/api/inquiries/'+bob.id+'/reconcile',{method:'POST',headers:{origin}});
assert.deepEqual(await afterAck.json(),{status:'completed'});
assert.equal(attempts,3);assert.equal(effects.size,2);
assert.equal((await remote.query('SELECT count(*) AS n FROM frontbase_form_write_receipts'))[0].n,2);
await remote.exec("ALTER TABLE contacts ADD COLUMN note TEXT NOT NULL DEFAULT 'keep'");
context.recordId='1';context.collection='contacts';
form.recordTarget={datasourceId:'fixture',table:'contacts',mode:'edit',collection:'contacts'};
form.fields.push({name:'note',label:'Note',type:'text',required:false});
delete form.submission.workflow;
const editTicket=await ticket();
const editRequest=(delta)=>app.request(origin+'/api/public/inquiries',{method:'POST',headers:{origin},
    body:new URLSearchParams({_ticket:editTicket,name:'Alice2',note:'untouched rendered value',...delta})});
assert.equal((await editRequest({})).status,422);
assert.equal((await editRequest({_changed:'unknown'})).status,422);
assert.equal((await editRequest({_changed:'name'})).status,200);
assert.equal((await editRequest({_changed:'name'})).status,200);
assert.deepEqual(await remote.query('SELECT name,note FROM contacts WHERE id=1'),[{name:'Alice2',note:'keep'}]);
assert.equal(attempts,3);
await remote.close?.();await db.close?.();
console.log('Authenticated save, post-commit workflow, duplicate rejection and follow-up-only recovery passed.');
