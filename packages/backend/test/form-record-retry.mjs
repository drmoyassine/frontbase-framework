import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {commitFormRecord} from '../dist/compat/form-record-write.js';
import {prepareAttachments,storeAttachments,downloadAttachment} from '../dist/compat/inquiry-attachments.js';
import {createSecretCipher} from '../dist/db/secret-cipher.js';
import {d1RunnerFromRest} from '../../edge-infra/dist/providers/runners.js';

const batch=[{sql:'SELECT ?',params:[1]},{sql:'SELECT ?',params:[2]}];
for(const result of [[],[{success:true}],[{success:true},{success:false}],[{success:true},{success:true}]]){
    const runner=d1RunnerFromRest({accountId:'fixture',databaseId:'fixture',apiToken:'fixture',fetchImpl:async(_url,init)=>{
        assert.deepEqual(JSON.parse(init.body),{batch});
        return Response.json({success:true,result});
    }});
    if(result.length===2 && result.every(row=>row.success))await runner.atomicWrite(batch);
    else await assert.rejects(runner.atomicWrite(batch),/unconfirmed/);
}

// Count trigger invocations as well as rows: a repeated UPDATE to the same value is still a write.
const db=sqliteRunner(':memory:');
await db.exec('CREATE TABLE programs (id INTEGER PRIMARY KEY, department TEXT, title TEXT, UNIQUE(department,title))');
await db.exec('CREATE TABLE changes_seen (kind TEXT)');
for(const op of ['INSERT','UPDATE'])await db.exec('CREATE TRIGGER saw_'+op+' AFTER '+op+' ON programs BEGIN INSERT INTO changes_seen VALUES (\''+op+'\'); END');
const target={datasourceId:'fixture',table:'programs',mode:'create',uniqueColumns:['department','title']};
const fields={department:'Science',title:'Testing'};
const write=(key,hash,data=fields,overrides={},runner=db,id=null)=>commitFormRecord(runner,'sqlite',{...target,...overrides},data,'id',id,key,hash);
await Promise.all(Array.from({length:4},()=>write('one','digest')));
await assert.rejects(write('one','different'));
await assert.rejects(write('two','second'));
assert.deepEqual(await db.query('SELECT kind FROM changes_seen'),[{kind:'INSERT'}]);
const edit={mode:'edit',uniqueColumns:undefined};
let lost=true;
const dropped={...db,async atomicWrite(statements){await db.atomicWrite(statements);if(lost){lost=false;throw Error('response lost');}}};
await write('edit','edited',{title:'Revised'},edit,dropped,'1');
await write('edit','edited',{title:'Revised'},edit,db,'1');
await assert.rejects(write('missing','miss',{title:'Missing'},edit,db,'999'));
assert.deepEqual(await db.query('SELECT id,title FROM programs'),[{id:1,title:'Revised'}]);
assert.deepEqual(await db.query('SELECT kind FROM changes_seen'),[{kind:'INSERT'},{kind:'UPDATE'}]);
assert.deepEqual(await db.query('SELECT count(*) AS n FROM frontbase_form_write_receipts'),[{n:2}]);
assert.deepEqual(await db.query('SELECT affected FROM frontbase_form_write_outcomes'),[{affected:1},{affected:1}]);
await db.exec("INSERT INTO programs VALUES (2,'Science','Neighbor')");
const filtered={...target,mode:'edit',collection:'programs',uniqueColumns:undefined,
    matchFilters:[{field:'department',operator:'eq',value:'Science'}]};
const schema=[{name:'department',type:'text'}];
const filteredWrite=(runner,id,key,conditions=filtered.matchFilters)=>commitFormRecord(runner,'sqlite',
    {...filtered,matchFilters:conditions},{title:'Matched'},'id',id,key,'same-digest',schema);
await filteredWrite(dropped,'1','filtered');
await filteredWrite(db,'1','filtered');
await assert.rejects(filteredWrite(db,'2','refused',[{field:'department',operator:'eq',value:'Arts'}]));
assert.deepEqual(await db.query('SELECT id,title FROM programs ORDER BY id'),[{id:1,title:'Matched'},{id:2,title:'Neighbor'}]);
assert.deepEqual(await db.query("SELECT COUNT(*) AS n FROM changes_seen WHERE kind='UPDATE'"),[{n:2}]);
assert.deepEqual(await db.query("SELECT id FROM frontbase_form_write_receipts WHERE id='refused'"),[]);
await db.close?.();

const field={name:'photo',type:'image',upload:{providerId:'s',bucket:'private',maxKiB:1}};
const form={fields:[field]}, body=new URLSearchParams(), file=new File([new Uint8Array([137,80,78,71,13,10,26,10,42])],'a.png',{type:'image/png'});
const attachments=await prepareAttachments(form,body,new Map([['photo',file]]),'tenant','test');
await assert.rejects(prepareAttachments(form,body,new Map(),'tenant','test'));
await assert.rejects(prepareAttachments(form,new URLSearchParams(),new Map([['photo',new File(['%PDF-'], 'a.png',{type:'image/png'})]]),'tenant','test'));
const objects=new Map(),request=new Request('https://test.invalid');
const storage={async listBuckets(){return [{id:'private',public:false}]},async getBucket(){return {public:false}},
    async put({key,bytes}){objects.set(key,bytes)},async get(bucket,key){return {bytes:objects.get(key)}},
    async delete(_bucket,key){objects.delete(key)}};
const cipher=await createSecretCipher('a-test-secret-for-isolated-form-attachments');
const resolve=async()=>storage;
const scanner=async()=>async()=> 'clean',authorizeRelease=async()=>true;
await storeAttachments(attachments,'tenant','test',request,resolve,cipher,scanner,authorizeRelease);
await storeAttachments(attachments,'tenant','test',request,resolve,cipher,scanner,authorizeRelease);
assert.equal(objects.size,1);
const response=await downloadAttachment(field,body.get('photo'),'tenant','test',request,resolve,cipher);
assert.equal(response.headers.get('x-content-type-options'),'nosniff');
assert.deepEqual(new Uint8Array(await response.arrayBuffer()),new Uint8Array(await file.arrayBuffer()));
await assert.rejects(downloadAttachment(field,body.get('photo'),'another','test',request,resolve,cipher));
await assert.rejects(storeAttachments(attachments,'tenant','test',request,async()=>({...storage,listBuckets:async()=>[]}),cipher,scanner,authorizeRelease));
console.log('Record retries, conflict rollback, encrypted private attachment and tenant checks passed.');
