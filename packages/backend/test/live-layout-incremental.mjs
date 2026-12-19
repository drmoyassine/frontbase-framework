// Disposable database. Count persistence attempts, never elapsed time, in this gate.
import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {emptyDirectoryConfiguration} from '@frontbase/edge-core/directory/configuration';
import {LiveLayoutPublicationStore, LIVE_LAYOUT_ACTIVE} from '../dist/api/live-layout-publication.js';

const db=sqliteRunner(':memory:');
const now='2026-12-19T00:00:00Z';
const config=emptyDirectoryConfiguration();
config.site={name:'Test',origin:'https://example.com',locale:'en'};
config.datasourceId='source';
const base={
  schemaVersion:3,runtimeVersion:'live-layout-v1',configuration:config,locales:['en','ar'],
  institutionBindingColumns:['campus_motto'],templates:[{
    pageId:'00000000-0000-4000-8000-000000000001',role:'institution',title:'Institution',description:'',
    layout:{root:{siteConfiguration:{version:1,role:'institution'}},content:[
      {id:'heading',type:'Heading',props:{text:'Our institution'}},
      {id:'detail',type:'Container',props:{directoryQuery:{version:1,queryId:'directory.institution.detail',params:{path:'/sample/'}}},
        children:[{id:'motto',type:'Text',props:{text:'Motto {{ record.columns.campus_motto }}'}}]},
    ]},
  }],staticPages:[{
    pageId:'00000000-0000-4000-8000-000000000002',originalPath:'/',title:'Home',description:'',
    layout:{root:{},content:[
      {id:'welcome',type:'Text',props:{text:'Welcome'},styles:{padding:'12px'}},
      {id:'liquid',type:'Text',props:{text:'{% if page.title %}{{ page.title | upcase }}{% endif %}'}},
      {id:'form',type:'Form',props:{publicFormDraft:{version:1,title:'Inquiry',submitLabel:'Send',
        fields:[{name:'name',label:'Name',type:'text',required:true}]}}},
    ]},
  }],
};
const owner='one';
const project=(id,tenant=owner)=>write(tenant,'translation_storage:v1',JSON.stringify({revision:1,projectId:id,configuration:null}));
const write=(tenant,key,value)=>db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?) ON CONFLICT(tenant_slug,key) DO UPDATE SET value=excluded.value',[tenant,key,value,now]);
const read=async key=>(await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[owner,key]))[0]?.value;
let attempts=0,denyReceipt=false,denyReceiptRead=false;
const runner=()=>({...db,
  query:(sql,params)=>{
    if(denyReceiptRead && params?.some(x=>String(x).startsWith('live_layout:inputs:'))) throw Error('test_hint_read');
    return db.query(sql,params);
  },
  exec:(sql,params)=>{
    if(String(params?.[1]).startsWith('live_layout:artifact:')) attempts++;
    if(denyReceipt && String(params?.[1]).startsWith('live_layout:inputs:')) throw Error('test_hint_write');
    return db.exec(sql,params);
  },
});
const fresh=(tenant=owner)=>new LiveLayoutPublicationStore(runner(),tenant);
const prepare=async(input,count,tenant=owner)=>{
  attempts=0;
  const id=await fresh(tenant).prepare(input,now);
  assert.equal(attempts,count,'expected artifact writes '+count);
  return id;
};
const change=fn=>{const copy=structuredClone(base);fn(copy);return copy};
try {
  await db.exec('CREATE TABLE settings(tenant_slug TEXT,key TEXT,value TEXT,updated_at TEXT,PRIMARY KEY(tenant_slug,key))');
  await project('test-project');
  const store=fresh();
  const id=await prepare(base,2);
  const first=await store.publish(id,null,now);
  assert.ok(first);
  const index=JSON.parse(await read('live_layout:index:v1:'+id));
  const receipt='live_layout:inputs:v1:'+id;
  const hints=await read(receipt);
  assert.ok(JSON.parse(hints).proofs.every(value=>/^[a-f0-9]{64}$/.test(value)));
  assert.equal(await prepare(base,0),id,'reuse across runners');
  const {institutionBindingColumns,...selection}=base;
  const columns={institution:institutionBindingColumns};
  attempts=0;
  assert.equal(await fresh().prepareSelection(selection,columns,now),id);
  assert.equal(attempts,0);
  await assert.rejects(fresh().prepareSelection(base,columns,now),/unexpected_binding_columns/);
  await assert.rejects(fresh().prepareSelection(selection,{institution:[]},now),/detail_binding_column_refused/);
  await assert.rejects(fresh().prepareSelection(selection,undefined,now),/detail_binding_column_refused/);
  await assert.rejects(fresh().prepareSelection({...selection,staticPages:[...selection.staticPages,...selection.staticPages]},columns,now),/route_collision/);
  assert.notEqual(await prepare(change(v=>v.staticPages[0].layout.content[0].styles.padding='18px'),1),id);
  const edited=change(v=>v.staticPages[0].layout.content[0].props.text='Edited');
  const next=await prepare(edited,1);
  assert.notEqual(next,id);
  const changed=JSON.parse(await read('live_layout:index:v1:'+next));
  assert.deepEqual(index.templates,changed.templates);
  assert.notEqual(index.staticPages[0].artifact,changed.staticPages[0].artifact);
  const loaded=await fresh().open(next);
  const artifact=await loaded.loadLayout(loaded.layout.templates[0]);
  assert.equal(artifact.translationIds.scope.projectId,'test-project');
  assert.equal(artifact.directoryPlan.queries.length,1);
  assert.equal((await loaded.loadLayout(loaded.layout.staticPages[0])).renderPlan.forms.length,1);
  await prepare(change(v=>v.configuration.site.name='Renamed'),2);
  await prepare(change(v=>v.locales.push('fr')),2);
  await prepare(change(v=>v.institutionBindingColumns.push('another')),2);
  await prepare(change(v=>v.configuration.datasourceId='other-source'),2);
  await assert.rejects(fresh().prepare(change(v=>v.institutionBindingColumns=[]),now),/detail_binding_column_refused/);
  await assert.rejects(fresh().prepare(change(v=>v.staticPages[0].layout.content[0].props.initialRows=[{}]),now));
  await assert.rejects(fresh().prepare(change(v=>v.staticPages.push(v.staticPages[0])),now),/route_collision/);
  await assert.rejects(fresh().prepare({...base,displayPlans:{}},now),/invalid_display_plan/);
  await project('another-project');
  const switched=await prepare(base,2);
  assert.notEqual(switched,id);
  await project('test-project');
  await project('test-project','two');
  assert.equal(await fresh('two').open(id),null);
  const otherId=await prepare(base,2,'two');
  assert.notEqual(otherId,id);
  const other=await fresh('two').open(otherId);
  assert.equal((await other.loadLayout(other.layout.templates[0])).translationIds.scope.tenantId,'two');
  // Damaged or older hints can only force the full writer. They cannot redirect references.
  for (const bad of ['{','[]',JSON.stringify({...JSON.parse(hints),proofs:JSON.parse(hints).proofs.reverse()})]) {
    await write(owner,receipt,bad);
    assert.equal(await prepare(base,2),id);
  }
  await write(owner,receipt,JSON.stringify({...JSON.parse(hints),checksum:'0'.repeat(64)}));
  assert.equal(await prepare(base,2),id);
  await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=?',[owner,receipt]);
  denyReceipt=true;
  assert.equal(await prepare(base,2),id);
  assert.equal(await read(receipt),undefined);
  denyReceipt=false;
  assert.equal(await prepare(base,2),id);
  denyReceiptRead=true;
  assert.equal(await prepare(base,2),id);
  denyReceiptRead=false;
  assert.equal(await prepare(base,0),id);
  const key='live_layout:artifact:v1:'+index.templates[0].artifact;
  const bytes=await read(key);
  await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=?',[owner,key]);
  assert.equal(await prepare(base,1),id);
  assert.equal(await read(key),bytes);
  await write(owner,key,bytes+' ');
  await assert.rejects(store.prepare(base,now),/layout_integrity_failed/);
  assert.deepEqual(JSON.parse(await read(LIVE_LAYOUT_ACTIVE)),first);
  await write(owner,key,bytes);
  const second=await fresh().publish(next,first,now);
  assert.equal(second.generation,first.generation+1);
  assert.equal(await fresh().publish(id,first,now),null);
  assert.deepEqual(JSON.parse(await read(LIVE_LAYOUT_ACTIVE)),second);
  const rollback=await fresh().publish(id,second,now);
  assert.equal(rollback.hash,id);
  assert.equal(rollback.generation,second.generation+1);
  assert.equal(await prepare(base,0),id);
  console.log('PASS incremental publication, scoped inputs, immutable bytes, missing hints, stale writers and guarded rollback');
} finally { await db.close?.(); }
