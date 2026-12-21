// Run after pnpm -r build. Compare the pinned writer and this checkout on
// independent in-memory databases within one Node process. No network or project.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { NATIVE_R2_PROVIDER_ID, sqliteRunner } from '../../packages/edge-infra/dist/index.js';
import { createEducationLanding, emptyDirectoryConfiguration } from '../../packages/edge-core/dist/directory/configuration.js';
import { createBookingDetail } from '../../packages/edge-core/dist/directory/booking-detail.js';
import { migrateUp } from '../../packages/backend/dist/db/migrations.js';
import { createApiApp } from '../../packages/backend/dist/api/app.js';
import { PagesStore } from '../../packages/backend/dist/api/pages-store.js';
import { SiteConfigurationStore } from '../../packages/backend/dist/api/site-configuration-store.js';

const pin = '125d7c11';
const source = new Map();
for (const name of ['app','routes/live-layout-publication','live-layout-publication','live-translation-identities']) {
  const path = 'packages/backend/src/api/'+name+'.ts';
  const text = execFileSync('git',['show',pin+':'+path],{cwd:fileURLToPath(new URL('../../',import.meta.url)),encoding:'utf8'});
  const {outputText} = ts.transpileModule(text,{compilerOptions:{
    module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:true,
  }});
  source.set(new URL('../../packages/backend/dist/api/'+name+'.js?baseline',import.meta.url).href,
    outputText.replace('./live-translation-identities.js','./live-translation-identities.js?baseline')
      .replace('../live-layout-publication.js','../live-layout-publication.js?baseline')
      .replace('./routes/live-layout-publication.js','./routes/live-layout-publication.js?baseline'));
}
const hook = registerHooks({load(url,ctx,next){
  if (source.has(url)) {
    const text=source.get(url);
    source.delete(url);
    return {source:text,format:'module',shortCircuit:true};
  }
  return next(url,ctx);
}});
const {createApiApp:baseApp} = await import('../../packages/backend/dist/api/app.js?baseline');
assert.equal(source.size,0,'all pinned modules loaded');
hook.deregister();

const now = '2026-12-19T00:00:00Z';
const roles = ['home','directory','institution','program','article-index','article'];
const pageIds = roles.map((_,i) => '00000000-0000-4000-8000-00000000000'+i);
const owner='alpha';
function fixture(kind, role) {
  const root = role==='home'?{}:{siteConfiguration:{version:1,role}};
  const headings=Array.from({length:12},(_,i)=>({id:role+'-'+i,type:'Heading',props:{text:role+' heading '+i,level:'h2'}}));
  if (kind==='simple') return {root, content:headings};
  if (role==='home') {
    const landing=createEducationLanding();
    landing.content.unshift(headings[0]);
    return landing;
  }
  if (role==='institution'||role==='program') return {root,content:JSON.parse(JSON.stringify(createBookingDetail(role),(k,v)=>
    k==='upload' && v ? {...v,providerId:NATIVE_R2_PROVIDER_ID,bucket:'private'} : v))};
  const detail = role==='article';
  const queryId = role==='directory'?'directory.institution.list':detail?'directory.article.detail':'directory.article.list';
  return {root,content:[...headings,{id:'records',type:detail?'Container':'Repeater',
    props:{directoryQuery:{version:1,queryId,params:detail?{path:'/sample/'}:{}}},
    children:[{id:'record-title',type:'Heading',props:{recordBindings:{text:'title'}}}]},
    {id:'liquid',type:'Text',props:{text:'{% if page.title %}{{ page.title | upcase }}{% endif %}'}},
    {id:'form',type:'Form',props:{publicFormDraft:{version:1,title:'Inquiry',submitLabel:'Send',fields:[{name:'name',label:'Name',type:'text',required:true}]}}}]};
}

async function setup(kind,writer) {
  const sql=sqliteRunner(':memory:');
  await migrateUp(sql);
  let metrics;
  const db={...sql,
    async query(...args) {
      const rows=await sql.query(...args);
      if (metrics) {
        metrics.reads++;
        for(const row of rows) if(typeof row.value==='string') metrics.readBytes+=Buffer.byteLength(row.value);
      }
      return rows;
    },
    async exec(...args) {
      if(metrics && args[1]?.[1]?.startsWith?.('live_layout:')) {
        metrics.attempts++;
        metrics.sentBytes+=Buffer.byteLength(args[1][2]);
        if(args[1][1].startsWith('live_layout:artifact:')) metrics.artifacts++;
      }
      return sql.exec(...args);
    },
  };
  const app=await (writer==='baseline'?baseApp:createApiApp)({makeRunner:async()=>db,
    resolvePrincipal:async()=>({user:{id:'admin',role:'owner'},tenant:owner}),sessionSecret:'offline-probe',now:()=>now,
    formSecurity:{scannerUrl:'https://scanner.example.test/scan',scannerToken:'synthetic-scanner-access-token-only'},
    storageProviderFor:()=>({async listBuckets(){return [{id:'private',public:false}]},async getBucket(){return {public:false}}})});
  const store=new PagesStore(db,owner);
  const config=emptyDirectoryConfiguration();
  config.site={name:'Probe',origin:'https://example.com',locale:'en'};
  config.datasourceId='source';
  await new SiteConfigurationStore(db,owner).save(config,0,now);
  await sql.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?)',
    [owner,'translation_storage:v1',JSON.stringify({revision:1,projectId:'test-project',configuration:null}),now]);
  for(const [i,role] of roles.entries()) {
    await store.create({name:role,slug:role,layout_data:fixture(kind,role)},pageIds[i],now);
    if(!i) await store.update(pageIds[i],{isHomepage:true},now);
    await store.publish(pageIds[i],'local',now);
  }
  const post=async(action,body)=>{
    const res=await app.request('/api/project/live-layout/'+action+'/',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost'},body:JSON.stringify(body)});
    const value=await res.json();
    assert.equal(res.status,200,JSON.stringify(value));
    return value;
  };
  const request={pageIds,locales:['en','ar'],expectedConfigurationRevision:1};
  const seed=await post('prepare',request);
  let pointer=(await post('publish',{hash:seed.hash,expected:null})).pointer;
  return {close:()=>sql.close?.(),async run(mode,i){
    if (mode!=='unchanged') {
      const layout=fixture(kind,'home');
      layout.content[0].props.text=mode+' '+i;
      await store.update(pageIds[0],{layoutData:layout},now);
    }
    if (mode==='allChanged') {
      for(const [j,role] of roles.entries()) if(j) {
        const layout=fixture(kind,role);
        layout.content.push({type:'Heading',id:'changed',props:{text:'Round '+i}});
        await store.update(pageIds[j],{layoutData:layout},now);
      }
    }
    const body=mode==='partial'?{...request,pageIds:[pageIds[0]],baseHash:pointer.hash}:request;
    metrics={kind,writer,mode,i,reads:0,readBytes:0,attempts:0,sentBytes:0,artifacts:0};
    const cpu=process.cpuUsage(), t=performance.now();
    const {hash}=await post('prepare',body);
    const ms=performance.now()-t;
    const usage=process.cpuUsage(cpu);
    const result={...metrics,ms:+ms.toFixed(5),cpuUs:usage.user+usage.system};
    metrics=null;
    assert.equal(result.artifacts,writer==='baseline'||mode==='allChanged'?6:mode==='unchanged'?0:1);
    if(mode==='unchanged') assert.equal(hash,pointer.hash);
    else {
      assert.notEqual(hash,pointer.hash);
      pointer=(await post('publish',{hash,expected:pointer})).pointer;
    }
    return {hash,result};
  }};
}
for (const kind of ['starter','simple']) {
  const pair=[await setup(kind,'baseline'),await setup(kind,'incremental')];
  try {
    for(let i=-5;i<40;i++) {
      for (const mode of ['full','unchanged','partial','allChanged']) {
        const first=await pair[0].run(mode,i),second=await pair[1].run(mode,i);
        assert.equal(first.hash,second.hash,kind+' '+mode+' '+i);
        if(i>=0) for(const run of [first,second]) console.log(JSON.stringify(run.result));
      }
      pair.reverse();
    }
  } finally { for(const test of pair) await test.close(); }
}
