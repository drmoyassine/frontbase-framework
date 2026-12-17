import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { Hono } from 'hono';
import { migrateUp } from '../dist/db/migrations.js';
import { createSecretCipher } from '../dist/db/secret-cipher.js';
import { Phase2Store } from '../dist/db/phase2-store.js';
import { allowFormRequest, createAttachmentScanner, verifyFormTurnstile } from '../dist/api/form-protection.js';
import { inquiryTickets } from '../dist/api/inquiries.js';
import { deliverInquiry, registerInquiryRoute } from '../dist/api/routes/inquiries.js';
import { authoringGraph, formSubmittedTrigger, runAuthoringWorkflow, snapshotWorkflow } from '../dist/api/workflow-authoring.js';

const db = sqliteRunner(':memory:');
const now = () => '2026-12-02T00:00:00.000Z';
const clock = Date.parse(now());
const secret = 'isolated-form-defense-fixture';
await migrateUp(db);
const acquire = (address, at = clock, owner = 'limit-fixture') => allowFormRequest(db, owner, 'submit', at, address, secret);
assert.equal((await Promise.all(Array.from({length:25}, () => acquire('192.0.2.1')))).filter(Boolean).length,12);
assert.equal(await acquire('192.0.2.2'),true);
assert.equal(await acquire('192.0.2.1',clock,'other-fixture'),true);
assert.equal(await acquire('192.0.2.1',clock+60_000),true);
assert.equal((await Promise.all(Array.from({length:70}, () => acquire(undefined,clock,'shared-fixture')))).filter(Boolean).length,60);
assert.ok((await db.query('SELECT bucket_key FROM rate_limit_counters')).every(row=>!row.bucket_key.includes('192.0.2.')));

const verify = (overrides={}) => verifyFormTurnstile('fixture-site-secret','fixture-token','forms.example',
    async(input,init)=>{
        assert.equal(input,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
        assert.equal(init.redirect,'manual');
        return Response.json({success:true,hostname:'forms.example',action:'frontbase_form',...overrides});
    });
assert.equal(await verify(),'valid');
assert.equal(await verify({hostname:'another.example'}),'invalid');
assert.equal(await verify({action:'another_form'}),'invalid');
assert.equal(await verify({'error-codes':['internal-error']}),'unavailable');
assert.equal(await verify({'error-codes':['timeout-or-duplicate'],success:false}),'invalid');
assert.equal(await verifyFormTurnstile('key','x'.repeat(2049),'forms.example',async()=>{throw Error('unexpected');}),'invalid');
const redirect=async(_input,init)=>{
    assert.equal(init.redirect,'manual');
    return new Response(null,{status:302,headers:{Location:'https://redirect.example'}});
};
assert.equal(await verifyFormTurnstile('key','fixture-token','forms.example',redirect),'unavailable');
await assert.rejects(createAttachmentScanner('https://scanner.example/scan','fixture-token',redirect)(new ArrayBuffer(12)),/scanner_unavailable/);

const owner='typed-fixture', origin='https://forms.example';
const cipher=await createSecretCipher(secret);
const phase=new Phase2Store(db,owner,cipher);
const workflowId=crypto.randomUUID();
const nodes=[
    {id:'submitted',type:formSubmittedTrigger,position:{x:0,y:0}},
    {id:'sink',type:'http_request',position:{x:1,y:0},inputs:[
        {name:'method',value:'POST',type:'string'},
        {name:'url',value:'https://workflow.example.test/collect',type:'string'},
    ]},
];
const edges=[{source:'submitted',target:'sink',sourceOutput:'output',targetInput:'input'}];
await phase.upsertWorkflow({id:workflowId,name:'Typed form fixture',nodes:JSON.stringify(nodes),edges:JSON.stringify(edges),isActive:true},now());
const workflow=await phase.getWorkflow(workflowId);
const version=await snapshotWorkflow(phase,workflow,now(),'Isolated',owner);
assert.equal(version.triggerType,'form_submitted');
assert.throws(()=>authoringGraph({...workflow,nodes:JSON.stringify([...nodes,{id:'bad-root',type:'trigger',position:{x:0,y:1}}])}));
await phase.publishWorkflowIfVersion(workflowId,Number(workflow.version),now());
const received=[];
const transport=async(input,init)=>{
    assert.equal(String(input),'https://workflow.example.test/collect');
    received.push(JSON.parse(init.body));
    return new Response('ok');
};
await assert.rejects(runAuthoringWorkflow(phase,owner,workflow,{fields:{name:'forged'}},now,undefined,transport),/form_trigger_requires_submission/);
const form={
    version:1,title:'Fixture',submitLabel:'Send',
    fields:[{name:'name',label:'Name',type:'text',required:true},{name:'consent',label:'Consent',type:'consent'},
        {name:'topics',label:'Programs',type:'text',choices:['A','B'],multiple:true}],
    submission:{kind:'inquiry',workflow:{id:workflowId,versionId:version.id}},
};
const source={owner,path:'/inquiry/',search:'',pageId:'fixture-page',revision:'v1',locale:'en',formId:'typed-form',collection:null,recordId:null,parentId:null};
const app=new Hono();
registerInquiryRoute(app,db,cipher,now,async()=>owner,()=>phase,transport,async(_owner,_request,inspect)=>{
    await inspect(source,form);return new Response('fixture');
},{secret,bot:async()=>false});
const ticket=await inquiryTickets(cipher,()=>clock)(source,form);
const submit=()=>app.request(origin+'/api/public/inquiries',{
    method:'POST',headers:{Origin:origin},body:new URLSearchParams([['_ticket',ticket],['name','Fixture'],
        ['consent','on'],['topics','A'],['topics','B']]),
});
assert.deepEqual((await Promise.all([submit(),submit()])).map(result=>result.status),[200,200]);
assert.equal(received.length,1);
const [{submissionId,...data}]=received;
assert.match(submissionId,/^[\w-]{36}$/);
assert.deepEqual(data,{type:'inquiry.submitted',formId:'typed-form',path:'/inquiry/',locale:'en',recordId:null,
    fields:{name:'Fixture',consent:true,topics:['A','B']},appointment:null,documents:[]});
assert.equal(await deliverInquiry(phase,{...data,source,submissionId,type:'application.submitted',
    fieldDefinitions:[{name:'private_hash',upload:{}},{name:'name',type:'text'}],
    fields:{name:'Fixture',private_hash:'storage-hash'},documents:[{field:'private_hash',hash:'storage-hash',details:{type:'passport'}}],
    workflow:{id:workflowId,versionId:version.id}},transport),'completed');
assert.deepEqual(received[1].fields,{name:'Fixture'});
assert.deepEqual(received[1].documents,[{field:'private_hash',details:{type:'passport'}}]);

const crmId=crypto.randomUUID();
const crmNodes=[
    {id:'submitted',type:formSubmittedTrigger,position:{x:0,y:0}},
    {id:'crm',type:'inquiry_crm',position:{x:1,y:0},inputs:[{name:'dataSource',type:'string',value:'fixture-crm'}]},
    {id:'confirm',type:'inquiry_confirmation',position:{x:2,y:0}},
];
const crmEdges=[
    {source:'submitted',target:'crm',sourceOutput:'payload',targetInput:'inquiry'},
    {source:'crm',target:'confirm',sourceOutput:'receipt',targetInput:'receipt'},
];
await phase.upsertWorkflow({id:crmId,name:'CRM fixture',nodes:JSON.stringify(crmNodes),edges:JSON.stringify(crmEdges),isActive:true},now());
const crmWorkflow=await phase.getWorkflow(crmId);
const crmVersion=await snapshotWorkflow(phase,crmWorkflow,now(),'Isolated',owner);
await phase.publishWorkflowIfVersion(crmId,Number(crmWorkflow.version),now());
const writes=[],emails=[];
const actions={
    async record(tenant,datasource,event){
        assert.equal(tenant,owner);
        assert.equal(datasource,'fixture-crm');
        writes.push(event.submissionId);
        return writes.filter(id=>id===event.submissionId).length===1;
    },
    async confirm(email,id,locale,type){
        assert.ok(writes.includes(id));
        emails.push({email,id,locale,type});
    },
};
const base={source:{...source,locale:'ar'},fields:{email:'fixture@example.test'},fieldDefinitions:[],
    workflow:{id:crmId,versionId:crmVersion.id}};
for(const type of ['application.submitted','appointment.booked']){
    const event={...base,type,submissionId:crypto.randomUUID()};
    assert.equal(await deliverInquiry(phase,event,transport,actions),'completed');
    assert.deepEqual(emails.at(-1),{email:base.fields.email,id:event.submissionId,locale:'ar',type});
    assert.equal(await deliverInquiry(phase,event,transport,actions,true),'needs_review');
}
assert.equal(emails.length,2);
const priorWrites=writes.length;
assert.equal(await deliverInquiry(phase,{...base,type:'record.saved',submissionId:crypto.randomUUID()},transport,actions),'needs_review');
assert.equal(writes.length,priorWrites);
assert.equal(await deliverInquiry(phase,{...base,type:'inquiry.submitted',submissionId:crypto.randomUUID()},transport,actions),'needs_review');
assert.equal(emails.length,2);
const withoutSender={...base,type:'inquiry.submitted',fields:{...base.fields,consent:true},submissionId:crypto.randomUUID()};
const recordOnly={record:actions.record};
assert.equal(await deliverInquiry(phase,withoutSender,transport,recordOnly),'needs_review');
assert.equal(writes.filter(id=>id===withoutSender.submissionId).length,1,'CRM persists even when confirmation is unavailable');
assert.equal(emails.length,2);
await db.close();
console.log('PASS atomic visitor and site limits, strict Turnstile verdicts, and typed form workflow dispatch.');
