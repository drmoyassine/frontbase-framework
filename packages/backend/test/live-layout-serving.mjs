import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createVersionedExploreDraft,emptyDirectoryConfiguration} from '@frontbase/edge-core/directory/configuration';
import {homepageDisplayFields,messageSourceFingerprint,translationUnitId} from '@frontbase/edge-core/localization';
import {createLiveDirectoryQueries,createDirectoryQueries} from '@frontbase/compiler/queries/directory';
import {createEngine,directProvider,applyLayoutDraftOperation,layoutDraftTiles,validateDetailBindings,renderResolvedPageDocument,publishedListBinding} from '@frontbase/edge-core';
import {LiveLayoutPublicationStore,liveLayoutPublicationSchema} from '../dist/api/live-layout-publication.js';
import {resolveLiveLayoutPage} from '../dist/api/live-layout-runtime.js';
import {renderLiveLayoutPublication,resolveLiveLayoutSurface} from '../dist/api/live-layout-serving.js';
import {Hono} from 'hono';
import {registerFrontendEditRoutes} from '../dist/api/routes/frontend-edit.js';
import {FrontendCopyStore} from '../dist/api/frontend-copy.js';
import {publicationHash} from '../dist/api/publication-hash.js';
import {requestLiveLayoutHost} from '../dist/api/live-layout-reader.js';
import {displayTranslationUnit} from '../dist/api/live-translation-identities.js';

let credentialVersion=1,connectionReads=0;
const credentialHost={syncFor:owner=>({getDatasource:async id=>{
 connectionReads++;return {id,kind:'supabase',config:{owner,credentialVersion}};
}}),accountConfigFor:async()=>null,externalFetch:fetch};
const pageHost=requestLiveLayoutHost(credentialHost);
const [firstConnection,secondConnection]=await Promise.all([pageHost.syncFor('one').getDatasource('same'),pageHost.syncFor('one').getDatasource('same')]);
assert.equal(connectionReads,1,'content and translations share one current datasource read');
firstConnection.config.credentialVersion=99;
assert.equal(secondConnection.config.credentialVersion,1,'consumers cannot mutate each other');
assert.equal((await pageHost.syncFor('two').getDatasource('same')).config.owner,'two','memo is owner scoped');
credentialVersion=2;
assert.equal((await requestLiveLayoutHost(credentialHost).syncFor('one').getDatasource('same')).config.credentialVersion,2,'next page sees credential rotation');
assert.equal(await requestLiveLayoutHost({...credentialHost,syncFor:()=>({getDatasource:async()=>null})}).syncFor('one').getDatasource('same'),null,'next page sees removed datasource');
const adapterHost=Object.create(credentialHost);
adapterHost.accountConfigFor=async()=>null;
adapterHost.accountConfigFor.persistRefresh=async()=>({refreshed:true});
adapterHost.externalFetch=async function(){assert.equal(this,undefined,'native fetch must remain a detached function');return new Response('ok');};
const wrappedHost=requestLiveLayoutHost(adapterHost);
assert.strictEqual(wrappedHost.accountConfigFor,adapterHost.accountConfigFor);
assert.strictEqual(wrappedHost.externalFetch,adapterHost.externalFetch,'do not wrap native fetch with a changed receiver');
assert.deepEqual(await wrappedHost.accountConfigFor.persistRefresh('one','account',{},{}),{refreshed:true},'credential-refresh persistence is retained');
const fetchAdapter=wrappedHost.externalFetch;
assert.equal(await (await fetchAdapter('https://example.com')).text(),'ok');

const directory=await mkdtemp(join(tmpdir(),'frontbase-live-')),databaseUrl=pathToFileURL(join(directory,'state.db')).href;
const db=sqliteRunner(databaseUrl);
await db.exec('CREATE TABLE settings(tenant_slug TEXT,key TEXT,value TEXT,updated_at TEXT,PRIMARY KEY(tenant_slug,key))');
await db.exec('CREATE TABLE cities(id INTEGER PRIMARY KEY,title TEXT,country INTEGER)');
await db.exec('CREATE TABLE institutions(id INTEGER PRIMARY KEY,title TEXT,path TEXT,city_id INTEGER,country INTEGER)');
await db.exec('CREATE TABLE programs(id INTEGER PRIMARY KEY,title TEXT,path TEXT,institution_id INTEGER,country INTEGER)');
await db.exec('INSERT INTO cities VALUES(1,?,22)',['City']);
await db.exec('INSERT INTO institutions(id,title,path,city_id,country) VALUES(1,?,?,1,22)',['First title','/first/']);
await db.exec('INSERT INTO programs VALUES(1,?,?,1,22)',['Program one','/program/']);
const configuration=emptyDirectoryConfiguration();
configuration.site={name:'Live site',origin:'https://live.example',locale:'en'};
configuration.datasourceId='source';
for(const [role,table] of [['city','cities'],['institution','institutions'],['program','programs']]){
 const mapping=configuration.collections[role];mapping.table=table;mapping.scope={field:'country',value:22};
 Object.assign(mapping.fields,{id:'id',title:'title',...(role==='city'?{}:{originalPath:'path'})});
}
configuration.collections.institution.fields.cityId='city_id';
Object.assign(configuration.collections.program.fields,{institutionId:'institution_id',tuition:'tuition_amount',updatedAt:'last_changed',intakes:'intakes'});
await db.exec('ALTER TABLE programs ADD COLUMN tuition_amount INTEGER');
await db.exec('ALTER TABLE programs ADD COLUMN last_changed TEXT');
await db.exec('ALTER TABLE programs ADD COLUMN intakes TEXT');
await db.exec('UPDATE programs SET tuition_amount=?, last_changed=? WHERE id=1',[25702,'2026-11-20T09:00:00Z']);
await db.exec('UPDATE programs SET intakes=? WHERE id=1',['Jan,Mar,Sep']);
const block=(id,queryId)=>({id,type:queryId.endsWith('.list')?'Repeater':'Container',props:{directoryQuery:{version:1,queryId,params:queryId.endsWith('.detail')?{path:'/sample/'}:{}}},children:[{id:id+'title',type:'Heading',props:{recordBindings:{text:'title'}}}]});
const templates=['directory','institution','program'].map((role,i)=>({pageId:'00000000-0000-4000-8000-00000000000'+i,role,title:role,description:'',layout:{root:{siteConfiguration:{version:1,role}},content:[block(role,role==='directory'?'directory.institution.list':'directory.'+role+'.detail')]}}));
templates[2].layout.content[0].children.push(
 {id:'program-price',type:'Text',props:{recordBindings:{text:'tuition',format:'number'}}},
 {id:'program-date',type:'Text',props:{recordBindings:{text:'updatedAt',format:'date'}}},
 {id:'program-raw-price',type:'Text',props:{recordBindings:{text:'tuition'}}},
);
const binding={componentId:'live-list',dataSourceId:'frontbase:publication',tableName:'institutions',source:{kind:'publication',hash:'a'.repeat(64)},pagination:{enabled:true,pageSize:1,page:0},sorting:{enabled:true,column:'title',direction:'asc'},filtering:{searchEnabled:true,filters:{}},columnOverrides:{}};
const listPage={pageId:'00000000-0000-4000-8000-000000000009',originalPath:'/browse/',title:'Browse',description:'',layout:{root:{},content:[{id:'live-list',type:'Repeater',props:{binding},children:[{id:'live-title',type:'Heading',props:{text:'{{ record.title }}'}}]},{id:'browse-heading',type:'Heading',props:{text:'Browse institutions'}}]}};
listPage.layout.content[1].styles={viewportOverrides:{mobile:{padding:'8px',margin:'4px'}}};
const fullLiquidText='{%- if page.title -%}{{ page.title | upcase }}{%- endif -%}';
listPage.layout.content.push({id:'compiled-liquid',type:'Text',props:{text:fullLiquidText}});
listPage.layout.content.push({id:'publication-form',type:'Form',props:{publicFormDraft:{
 version:1,title:'Fixture inquiry',submitLabel:'Send',fields:[{name:'name',label:'Name',type:'text',required:true}]
}}});
const offlineArticle={...listPage,pageId:'00000000-0000-4000-8000-000000000010',originalPath:'/guide/',layout:{root:{},content:[{id:'offline-heading',type:'Heading',props:{text:'Offline guide'}}]}};
const draftProfile = '30cb2982-2c3f-4b5c-9bbd-45859e066df1';
const inquiryPage = {...listPage,pageId:'00000000-0000-4000-8000-000000000011',originalPath:'/inquiry/',layout:{root:{},content:[
    {id:'contact',type:'Form',props:{publicFormDraft:{
        version:1,title:'Write to us',submitLabel:'Send',submission:{kind:'inquiry'},
        offlineDraft:{profileId:draftProfile,fields:['message']},
        fields:[{name:'message',label:'Your request',type:'textarea',required:true},
            {name:'first_name',label:'Unselected',type:'text',required:false,defaultValue:'private-default'},
            {name:'consent',label:'Consent',type:'consent',required:true}]
    }}}
]}};
const personal=structuredClone(inquiryPage);
personal.pageId='00000000-0000-4000-8000-000000000012';
personal.originalPath='/personal/';
personal.layout.content[0].props.publicFormDraft.offlineDraft.inboxOnly=true;
const plan=liveLayoutPublicationSchema.parse({schemaVersion:3,runtimeVersion:'live-layout-v1',configuration,templates,staticPages:[listPage,offlineArticle,inquiryPage,personal],locales:['en','ar']});
const store=new LiveLayoutPublicationStore(db,'one');
const withoutIds=await store.prepare(plan,'2026-11-15T00:00:00Z');
await db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?)',['one','translation_storage:v1','malformed','2026-11-15T00:00:00Z']);
assert.equal(await store.prepare(plan,'2026-11-15T00:00:00Z'),withoutIds,'malformed translation settings do not block source publication');
const prior=await store.open(withoutIds);
assert.equal((await prior.loadLayout(prior.layout.staticPages[0])).translationIds,undefined,'older split artifacts are readable');
await db.exec('UPDATE settings SET value = ? WHERE tenant_slug = ? AND key = ?',[JSON.stringify({revision:1,projectId:'proof-project',configuration:null}),'one','translation_storage:v1']);
const id=await store.prepare(plan,'2026-11-15T00:00:00Z');
const pointer=await store.publish(id,null,'2026-11-15T00:00:00Z');assert.ok(pointer);
for(const malformed of [null,[],{},[id,1],{hash:id},{hash:id,generation:'1'},{hash:id,generation:0},
 {hash:id,generation:-1},{hash:id,generation:1.5},{hash:id,generation:Number.MAX_SAFE_INTEGER+1},
 {hash:id.toUpperCase(),generation:1},{hash:id.slice(1),generation:1},{hash:id,generation:1,extra:true}]){
 const badPointer={...db,query:async(sql,params)=>params?.[1]==='live_layout:active:v1'?[{value:JSON.stringify(malformed)}]:db.query(sql,params)};
 await assert.rejects(()=>new LiveLayoutPublicationStore(badPointer,'one').activeForServing(),/layout_pointer_invalid/,'strict persisted-pointer bounds');
}
const maxPointer={...db,query:async(sql,params)=>params?.[1]==='live_layout:active:v1'?[{value:JSON.stringify({hash:id,generation:Number.MAX_SAFE_INTEGER})}]:db.query(sql,params)};
assert.equal((await new LiveLayoutPublicationStore(maxPointer,'one').activeForServing()).pointer.generation,Number.MAX_SAFE_INTEGER);
await assert.rejects(()=>new LiveLayoutPublicationStore(maxPointer,'one').publish(id,{hash:id,generation:Number.MAX_SAFE_INTEGER},'now'),/layout_pointer_invalid/,'generation cannot overflow');
const open=await store.open(id),artifact=await open.loadLayout(open.layout.staticPages[0]);
// Compiled inputs live in the verified envelope, never in Builder's editable page.
{
 const {preparedCounts,preparedPolicy,compileRequestPlan}=await import('../dist/api/published-request-plan.js');
 const {resolveTemplatePolicy}=await import('@frontbase/edge-core/template-policy');
 const {staticIndexability}=await import('../dist/api/live-document-seo.js');
 const draft=structuredClone(plan);
 const program=draft.templates.find(p=>p.role==='program');
 const policy=program.layout.root.templatePolicy={schemaVersion:1,defaults:{values:{title:'{{ record.title }}'}},
   rules:[{id:'test',name:'Conditional',when:{left:{kind:'variable',path:'record.title'},operator:'eq',right:{kind:'literal',value:'A'}},
     settings:{values:{title:"First {{ record.title || 'missing' }}"},locales:{ar:{indexing:'noindex'}}}}],
   overrides:{'programs:2':{values:{indexing:'index',ctaHref:'{{ record.url }}'},locales:{ar:{title:'دراسة {{ record.title }}'}}}}};
 const hash=await store.prepare(draft,'2026-11-15T00:00:00Z');
 const release=await store.open(hash);
 const published=await release.loadLayout(release.layout.templates.find(p=>p.role==='program'));
 assert.ok(Object.isFrozen(published.requestPlan.instructions.conditions));
 assert.deepEqual(published.requestPlan.data,{reads:[{id:'program',collection:'program',mode:'detail'}],hasLists:false,parent:-1});
 const prepared=preparedPolicy(published.layout);
 assert.equal(prepared.policy,published.layout.root.templatePolicy);
 assert.equal(prepared.instructions,published.requestPlan.instructions);
 assert.equal(prepared.indexing.conditional,true);
 assert.deepEqual(prepared.indexing.defaults,{en:true,ar:null});
 assert.equal(Object.keys(prepared.instructions.bindings).length,4);
 for(const lang of ['en','ar'])for(const identity of ['programs:1','programs:2'])for(const title of ['A','B','اختبار']){
    const record={title,url:'javascript:bad'};
    const live=resolveTemplatePolicy(policy,identity,lang,record);
    assert.deepEqual(resolveTemplatePolicy(prepared.policy,identity,lang,record,{},prepared.instructions),live);
    assert.equal(staticIndexability(prepared.policy,identity,lang,prepared.indexing),staticIndexability(policy,identity,lang));
 }
 assert.equal(staticIndexability(policy,'programs:1','ar',prepared.indexing),undefined);
 assert.equal(staticIndexability(policy,'programs:2','ar',prepared.indexing),true);
 const clone=structuredClone(published.layout);
 clone.root.templatePolicy.defaults.values.title='Different';
 assert.equal(preparedPolicy(clone).instructions,undefined);
 assert.equal(preparedPolicy(clone).policy.defaults.values.title,'Different');
 clone.root.templatePolicy.rules[0].when='not valid';
 assert.throws(()=>preparedPolicy(clone));
 assert.throws(()=>compileRequestPlan(clone,['en']));
 const withCounts={root:{},content:[
    {id:'program-list',type:'Repeater',props:{binding,listAlias:'programs'}},
    {id:'courses',type:'Repeater',props:{binding,listAlias:'courses'}},
    {id:'label',type:'Text',props:{text:'Browse {{ lists.programs.count }}',inlineTemplate:[{variable:'query.courses.total'}]}}]};
 const compiled=compileRequestPlan(withCounts,['en','ar']);
 assert.deepEqual(compiled.counts.required.sort(),['courses','program-list']);
 assert.deepEqual(preparedCounts(withCounts,true).aliases,new Map([['courses','courses'],['programs','program-list']]));
 assert.equal(preparedCounts(published.layout,false).counts.length,0);
 assert.equal((await store.get(hash)).templates.find(p=>p.role==='program').layout.requestPlan,undefined);
}
assert.equal(artifact.directoryPlan.version,1,'publication compiles directory and landing instructions');
assert.ok(Object.isFrozen(artifact.directoryPlan));
assert.equal(artifact.renderPlan.version,1);
assert.ok(Object.isFrozen(artifact.renderPlan));
assert.ok(artifact.renderPlan.nodes.some(([key,entry])=>key.includes('browse-heading')&&entry.responsiveCss.includes('max-width:640px')));
assert.ok(artifact.renderPlan.lists.some(([key])=>key.includes('live-list')));
assert.ok(open.layout.routeBindings.detailQueries.some(([role,query])=>role==='program'&&query==='directory.program.detail'));
assert.ok(open.layout.routeBindings.staticPaths.some(([path])=>path==='/browse/'));
assert.ok(artifact.renderPlan.liquid.some(([code])=>code===fullLiquidText));
const sampleForm=artifact.renderPlan.forms.find(([id])=>id.includes('publication-form'))?.[1];
assert.equal(sampleForm.form.fields[0].name,'name');
assert.equal(sampleForm.en.formTitle,'Fixture inquiry');

assert.doesNotMatch(JSON.stringify(artifact.renderPlan),/First title|Program one/,'render instructions contain no live row payload');
const persistedList=artifact.layout.content[0];
assert.equal(publishedListBinding(artifact.renderPlan,'default',artifact.layout,persistedList,persistedList.props.binding).compiled,true);
const changedBinding={...persistedList.props.binding,viewId:'different-view'};
assert.equal(publishedListBinding(artifact.renderPlan,'default',artifact.layout,persistedList,changedBinding).compiled,false,'changed effective bindings cannot claim published validation');
const renderPage={title:'Browse',slug:'browse',layout:artifact.layout};
const renderOptions={environment:'edge',manifest:{version:'fixture',pages:{},queries:{}},document:{faviconUrl:'/icon.png'}};
const testRequest=new Request('https://live.example/browse/');
const uncompiledDocument=await renderResolvedPageDocument(renderPage,testRequest,renderOptions);
const compiledDocument=await renderResolvedPageDocument(renderPage,testRequest,{...renderOptions,renderPlan:artifact.renderPlan});
assert.equal(compiledDocument,uncompiledDocument,'published skeleton preserves the rendered HTML');


assert.ok(Object.isFrozen(open.layout.configuration.collections.program.fields));
assert.deepEqual(artifact.translationIds.scope,{tenantId:'one',projectId:'proof-project'});
assert.equal(artifact.translationIds.pageId,listPage.pageId);
assert.ok(artifact.translationIds.entries.some(([key])=>key.includes('browse-heading')),'authoring compiles stable layout fields');
assert.doesNotMatch(JSON.stringify(artifact.translationIds),/Browse institutions|First title|Program one/,'no materialized text in published identity plan');
const host={syncFor:()=>({getDatasource:async()=>({id:'source',kind:'sqlite',config:{url:databaseUrl}})}),accountConfigFor:async()=>null,externalFetch:async()=>{throw Error('unexpected network');}};
const options={host,liveQuery:async()=>{throw Error('unexpected view');}};
await (await import('./published-inquiry.fixture.mjs')).verifyPublishedInquiry({db,plan,options});
await (await import('./native-forms.fixture.mjs')).verifyNativeForms({plan,options});
let response=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),options);
assert.equal(response.status,200);assert.equal(response.headers.get('X-Frontbase-Data'),'live');
{
 const project=async(url,headers={})=>renderLiveLayoutPublication(db,'one',new Request('https://live.example'+url,{headers}),{...options,discoveryOnly:true});
 const doc=await (await project('/first/')).json();
 assert.deepEqual(Object.keys(doc).sort(),['canonical','description','locale','title']);
 const audit=await (await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),{...options,discoveryOnly:true,auditMetadata:true})).json();
 assert.equal(audit.canonical,doc.canonical);assert.ok(Array.isArray(audit.alternates));assert.equal(typeof audit.structured,'boolean');
 assert.match(doc.title,/First title/);
 assert.equal((await project('/first/',{cookie:'private=1'})).status,404);
 assert.equal((await project('/no-such-article/')).status,404);
}
const preparedHtml=await response.text();assert.match(preparedHtml,/First title/);
{
 const measured=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/?private=avoid'),{...options,traffic:{secret:'test-only'}});
 assert.equal(measured.status,400,'unsupported query rejected');
 const clean=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),{...options,traffic:{secret:'test-only'}});
 assert.equal(clean.status,200);
 assert.doesNotMatch(await clean.text(),/fb-visit-choice/);
 assert.doesNotMatch(await measured.text(),/fb-visit-choice/);
 const counts=await db.query("SELECT key,value FROM settings WHERE tenant_slug=? AND key LIKE 'vu:h:%'",['one']);
 assert.equal(counts.length,2);
 assert.doesNotMatch(JSON.stringify(counts),/private|avoid/);
}
{
 const pointerKey='live_layout:active:v1';
 const publicRequest=()=>new Request('https://live.example/program/');
 const monitored={...options,traffic:{secret:'fixture'},hideBranding:async()=>false};
 let pointerReads=0, batches=0, settingsReads=0, rejectSettings=false;
 const counted={...db,query:async(sql,params=[])=>{
   if(params.includes('project')){settingsReads++;if(rejectSettings)throw Error('settings offline');}
   if(params.includes(pointerKey)){pointerReads++;if(params.includes('traffic:config'))batches++;}
   return db.query(sql,params);
 }};
 const program=await renderLiveLayoutPublication(counted,'one',publicRequest(),monitored);
 assert.equal(program.status,200);
 assert.match(await program.text(),/Program one/);
 assert.deepEqual([pointerReads,batches],[1,1]);
 assert.equal(settingsReads,1);
 const repeated=await renderLiveLayoutPublication(counted,'one',publicRequest(),monitored);
 assert.equal(repeated.status,200);
 assert.equal(settingsReads,2,'warm render reads current settings once');
 rejectSettings=true;
 assert.equal((await renderLiveLayoutPublication(counted,'one',publicRequest(),monitored)).status,503,'warm hints must not serve stale settings');
 rejectSettings=false;
 assert.equal((await renderLiveLayoutPublication(counted,'one',publicRequest(),monitored)).status,200,'a failed read does not poison a request');
 assert.equal(settingsReads,4);
 // Warm paths must still respect removal. A rejected speculative read
 // must neither replace the 404 nor escape as an unhandled rejection.
 await db.exec("UPDATE programs SET path='/moved/' WHERE id=1");
 try{
   rejectSettings=true;
   assert.equal((await renderLiveLayoutPublication(counted,'one',publicRequest(),monitored)).status,404);
   assert.equal(settingsReads,5,'warm public path starts settings before route resolution');
   for(const headers of [{Cookie:'test=1'},{Authorization:'test'},{'X-Preview-Token':'test'}]){
     const res=await renderLiveLayoutPublication(counted,'one',new Request(publicRequest(),{headers}),monitored);
     assert.equal(res.status,404);
   }
   assert.equal(settingsReads,5,'sensitive requests do not speculate');
 }finally{
   await db.exec("UPDATE programs SET path='/program/' WHERE id=1");
   rejectSettings=false;
 }
 const observed=await renderLiveLayoutPublication(counted,'one',publicRequest(),
    {...monitored,observeServing:sample=>{sample.elapsedMs.invalid=999;throw Error('diagnostic only');}});
 assert.equal(observed.status,200);
 assert.doesNotMatch(observed.headers.get('Server-Timing'),/invalid/);
 const phases=program.headers.get('Server-Timing').split(', ');
 assert.deepEqual(phases.map(p=>p.split(';')[0]),['publication','source','records','settings','locale','prepare','forms','render']);
 for(const phase of phases)assert.match(phase,/^[a-z]+;dur=(0|[1-9][0-9]*0)$/);
 for(const headers of [{Cookie:'test=1'},{Authorization:'test'},{'X-Preview-Token':'test'}]){
   const privateDoc=await renderLiveLayoutPublication(counted,'one',new Request(publicRequest(),{headers}),monitored);
   assert.equal(privateDoc.status,200);
   assert.equal(privateDoc.headers.has('Server-Timing'),false);
 }
 const badSettings={...db,query:async(sql,params=[])=>{
   if(params.includes('project'))throw Error('unavailable');
   return db.query(sql,params);
 }};
 const failed=await renderLiveLayoutPublication(badSettings,'one',publicRequest(),monitored);
 assert.equal(failed.status,503,'parallel settings failures still stop the response');
 assert.equal(failed.headers.has('Server-Timing'),false);
 assert.equal(await renderLiveLayoutPublication(counted,'missing',publicRequest(),monitored),null);
 const failedBatch={...db,query:async(sql,params=[])=>{
   if(params.includes('traffic:config'))throw Error('analytics unavailable');
   return db.query(sql,params);
 }};
 assert.equal((await renderLiveLayoutPublication(failedBatch,'one',publicRequest(),monitored)).status,200);
 const badBatch={...db,query:async(sql,params=[])=>params.includes(pointerKey)?[{key:pointerKey,value:'{}'}]:db.query(sql,params)};
 assert.equal((await renderLiveLayoutPublication(badBatch,'one',publicRequest(),monitored)).status,503);
}
{
    const read=(headers={},path='/guide/',extra={})=>renderLiveLayoutPublication(db,'one',
        new Request('https://live.example'+path,{headers}),{...options,frontendEditing:true,...extra});
    const marker={'X-Frontbase-Offline':'snapshot-v1'};
    let issued=0;
    const issue={inquiry:async()=>{issued++;return 'signed-secret';}};
    for (const mode of [{},marker]) {
        const inbox=await read(mode,'/personal/',issue);
        const html=await inbox.text();
        assert.match(html,/data-draft-action="inbox"/);
        assert.match(html,/data-draft-action="receipt"/);
        assert.doesNotMatch(html,/_ticket|private-default|name="consent"|type="submit"|\saction\s*=|\/api\/public\/inquiries/);
        assert.equal(issued,0);
    }
    const inquiry=await read(marker,'/inquiry/',issue);
    assert.equal(inquiry.headers.get('X-Frontbase-Offline'),'public-v1');
    assert.equal(inquiry.headers.get('X-Frontbase-Published-Page'),'public');
    assert.match(inquiry.headers.get('content-security-policy'),/form-action 'none'/);
    const editor=await inquiry.text();
    assert.match(editor,/method="dialog" data-offline-inquiry/);
    assert.match(editor,/name="message"/);
    assert.doesNotMatch(editor,/_ticket|signed-secret|private-default|first_name|consent|frontend-edit|type="submit"|\s(?:form)?action\s*=|\/api\/public\/inquiries/i);
    assert.equal(issued,0);
    const actual=await read({},'/inquiry/',issue);
    assert.equal(actual.headers.get('cache-control'),'no-store');
    assert.match(await actual.text(),/name="_ticket" value="signed-secret"/);
    assert.equal(issued,1);
    for (const unsafe of [
        read(marker,'/inquiry/'),read(marker,'/inquiry/?edit=1',issue),
        read({...marker,Cookie:'account=1'},'/inquiry/',issue),
        read({...marker,Authorization:'Bearer test'},'/inquiry/',issue),
        read(marker,'/inquiry/',{...issue,resolveAudience:async()=>({authenticated:true,userId:'visitor'})}),
        read(marker,'/inquiry/',{...issue,prepared:{pointer,layout:open.layout,loadLayout:open.loadLayout}}),
    ]) {
        const result=await unsafe;
        assert.equal(result.headers.get('X-Frontbase-Offline'),null);
        assert.equal(result.headers.get('Cache-Control'),'no-store');
        assert.doesNotMatch(await result.text(),/data-offline-inquiry/);
    }
    const guide=await resolveLiveLayoutSurface(db,'one',new Request('https://live.example/guide/'),options);
    assert.deepEqual(guide.layout.content,offlineArticle.layout.content);
    const visit=await read();
    assert.equal(visit.status,200);
    assert.equal(visit.headers.get('Cache-Control'),'no-store');
    assert.equal(visit.headers.get('X-Frontbase-Offline'),null);
    assert.match(await visit.text(),/<meta name="frontbase-offline" content="public-v1">/);
    const snapshot=await read(marker);
    assert.equal(snapshot.headers.get('X-Frontbase-Offline'),'public-v1');
    assert.equal(snapshot.headers.get('X-Frontbase-Published-Page'),'public');
    assert.equal(snapshot.headers.get('Cache-Control'),'no-cache, must-revalidate');
    const html=await snapshot.text();
    assert.match(html,/Offline guide/);
    assert.doesNotMatch(html,/frontbase-offline|frontend-edit\/script|<form\b/);
    for (const denied of [
        ...['Cookie','Authorization','Range','X-Project-Id','X-Preview-Token','X-Frontbase-List'].map(h=>read({...marker,[h]:'1'})),
        read(marker,'/browse/'),read(marker,'/schools/first/'),read(marker,'/guide/?source=visitor'),
        read(marker,'/guide/',{resolveAudience:async()=>({authenticated:true,userId:'visitor'})}),
        read(marker,'/guide/',{prepared:{pointer,layout:open.layout,loadLayout:open.loadLayout}}),
    ]) {
        const result=await denied;
        assert.equal(result.headers.get('X-Frontbase-Offline'),null);
        assert.equal(result.headers.get('Cache-Control'),'no-store');
        assert.doesNotMatch(await result.text(),/<meta name="frontbase-offline" content="public-v1">/);
    }
}
{
 const {resolveLiveDocumentSeo,liveAlternates}=await import('../dist/api/live-document-seo.js');
 const site='https://canonical.example';
 for(const [collection,type] of [['articles','Article'],['institutions','CollegeOrUniversity'],['programs','EducationalOccupationalProgram'],[undefined,'WebPage']]){
    const meta=resolveLiveDocumentSeo({}, {summary:' ',columns:{private:'hidden'},body:'do not leak'}, {title:'عنوان'},site+'/ar/','ar',undefined,collection,'الموقع');
    assert.equal(meta.description,'عنوان · الموقع');
    assert.equal(meta.structuredData['@graph'].at(-1)['@type'],type);
    assert.equal(meta.socialDescription,meta.description);
    assert.doesNotMatch(JSON.stringify(meta),/hidden|do not leak/);
 }
 const policy={defaults:{values:{}},rules:[],overrides:{}};
 const links=()=>liveAlternates(policy,'programs:1',['en','ar'],'en','/course/',site);
 assert.deepEqual(links(),[{language:'en',href:site+'/course/'},{language:'ar',href:site+'/ar/course/'}]);
 policy.rules.push({settings:{values:{indexing:'noindex'}}});
 assert.equal(links(),undefined,'dynamic exclusions must not leak across locales');
 policy.overrides['programs:1']={values:{indexing:'index'}};
 assert.equal(links().length,2);
 policy.overrides['programs:1'].locales={ar:{indexing:'noindex'}};
 assert.equal(links(),undefined);
}
const noGraph=structuredClone(templates[2].layout);
noGraph.root.templatePolicy={schemaVersion:1,defaults:{values:{entityType:'none'}},rules:[],overrides:{}};
const noGraphHtml=await (await renderLiveLayoutPublication(db,'one',new Request('https://live.example/program/'),{
 ...options,previewDraft:{pageId:templates[2].pageId,layout:noGraph}})).text();
assert.ok(noGraphHtml.includes('<title>'));
assert.doesNotMatch(noGraphHtml,/application\/ld\+json/);
// The private review renders the same public document, with only the supplied draft substituted.
const seoLayout=structuredClone(templates[2].layout);
seoLayout.root.templatePolicy={schemaVersion:1,defaults:{values:{
 title:'Study {{ record.title }}',description:'Study this program',
 socialTitle:'Share {{ record.title }}',socialDescription:'Social summary',
 entityType:'Article',entityName:'{{ record.title }}',authorName:'Jane </script> Example',publicationDate:'2024-02-29',modificationDate:'2024-02-31',
 image:'/media/program.jpg',
},locales:{ar:{title:'العنوان',description:'وصف البرنامج',socialTitle:'للمشاركة',indexing:'noindex'}}},rules:[],overrides:{}};
const seoDraft={pageId:templates[2].pageId,layout:seoLayout};
async function inspectSeo(prefix,extra={}) {
 return renderLiveLayoutPublication(db,'one',new Request('https://live.example'+prefix+'/program/'),{...options,previewDraft:seoDraft,...extra});
}
const {siteMedia,projectBrand}=await import('../dist/api/site-media.js');
globalThis.FRONTBASE_SITE_MEDIA={logoUrl:'https://assets.example/brand.png',faviconUrl:'https://assets.example/favicon.png',socialImage:'https://assets.example/share.jpg'};
assert.deepEqual(siteMedia('one'),{});
assert.equal(projectBrand('_root',{logoUrl:'/other.png'},'https://live.example/').logoUrl,'https://live.example/other.png');
assert.equal(projectBrand('_root',{},'https://live.example/').logoUrl,'https://assets.example/brand.png');
const seoHtml=await (await inspectSeo('')).text();
delete globalThis.FRONTBASE_SITE_MEDIA;
assert.doesNotMatch(seoHtml,/assets\.example\/(brand|favicon|share)/);
assert.ok(seoHtml.includes('name="twitter:image" content="'+configuration.site.origin+'/media/program.jpg"'));
assert.ok(seoHtml.includes('name="twitter:card" content="summary_large_image"'));
assert.doesNotMatch(seoHtml,/<link rel="alternate" hreflang="ar"/,'noindex locale is omitted');
assert.match(seoHtml,/<title>Study Program one<\/title>/);
assert.match(seoHtml,/property="og:title" content="Share Program one"/);
assert.match(seoHtml,/property="og:description" content="Social summary"/);
assert.ok(seoHtml.includes('property="og:image" content="'+configuration.site.origin+'/media/program.jpg"'));
assert.equal((await inspectSeo('',{previewSeoIdentity:'programs:2'})).status,404);
// Use the installer's Explore conversion with Builder-authored Saved View selections.
// Both versions share the real public renderer and read only their selected view.
const directoryPage=structuredClone(templates[0]);
directoryPage.layout.content.push(block('program-list','directory.program.list'));
directoryPage.layout=createVersionedExploreDraft(directoryPage.layout,configuration.browsing);
const repeater=directoryPage.layout.content.find(node=>node.type==='Repeater');
Object.assign(repeater.props.binding,{dataSourceId:'source',viewId:'usa-institutions',tableName:'institutions'});
Object.assign(repeater.versions[0].overrides.props.binding,{dataSourceId:'source',viewId:'usa-programs',tableName:'programs'});
const scopedConfiguration={...configuration,detailViews:{institution:'usa-institutions',program:'usa-programs'}};
await db.exec('INSERT INTO institutions(id,title,path,city_id,country) VALUES(9,?,?,1,22)',['Outside view','/excluded/']);
await db.exec('INSERT INTO programs(id,title,path,institution_id,country) VALUES(9,?,?,9,22)',['Outside parent view','/excluded-program/']);
const versionedHash=await store.prepare({...plan,configuration:scopedConfiguration,templates:[directoryPage,...templates.slice(1)]},'2026-11-15T00:00:00Z');
const versionedRelease=await store.open(versionedHash);
const viewReads=[];
const exploreQueries=[];
let bindingColumns=null;
let programBindingColumns=null;
await db.exec('UPDATE settings SET value = ? WHERE tenant_slug = ? AND key = ?',[
 JSON.stringify({revision:1,projectId:'proof-project',configuration:{version:1,datasourceId:'translations',endpoint:'postgrest',namespace:'translations'}}),
 'one','translation_storage:v1',
]);
const versionedHost={...host,syncFor:owner=>({
 getView:async id=>{
    assert.equal(owner,'one');
    const targets={'usa-institutions':'institutions','usa-programs':'programs'};
    return {datasource_id:'source',target_table:targets[id],binding_columns:id==='usa-institutions'?bindingColumns:programBindingColumns,
        filters:[{field:'id',operator:'neq',value:id==='usa-institutions'?9:-1}]};
 },
 getDatasource:async id=>id==='translations'
 ?{id,kind:'supabase',config:{url:'https://translations.example.test',serviceKey:'test-only'}}
 :host.syncFor(owner).getDatasource(id)}),externalFetch:async(input,init)=>{
 const request=new Request(input,init);
 const url=new URL(request.url);
 if(url.pathname.endsWith('/heads')){
    assert.equal(url.searchParams.get('tenant_id'),'eq.one');
    assert.equal(url.searchParams.get('project_id'),'eq.proof-project');
    assert.equal(url.searchParams.get('locale'),'eq.ar');
    assert.equal(request.headers.get('accept-profile'),'translations');
    const sourceRow=(id,title)=>({revisions:{revision:{text:'الإعلان',sourceVersion:1,sourceFingerprint:'source',contextFingerprint:'context'},
        units:{source:{fingerprint:'source',sourceVersion:1,contextFingerprint:'context',unit:{text:title,resource:{key:[{column:'id',value:id}],propertyPath:['title']}}}}}});
    const rows=url.searchParams.get('revisions.revision->>text')?.includes('الإعلان')?
        [sourceRow(1,'Program one'),sourceRow(9,'Program from another parent'),sourceRow(2,'Stale source title')]:[];
    return Response.json(rows,{headers:{'content-range':'*/'+rows.length}});
 }
 assert.match(request.url,/\/rpc\/translation_read_batch$/);
 assert.equal((await request.json()).p_operation,'read-current-many');
 return Response.json([]);
}};
{
 // Independent runner identity starts with cold artifacts and hints.
 const samples=[];
 const measuredDb={...db};
 const instrumented={...options,host:versionedHost,observeServing:sample=>samples.push(sample)};
 for(const lang of ['en','ar']){
    const path='https://live.example'+(lang==='ar'?'/ar':'')+'/program/';
    for(const warm of [false,true]){
        const doc=await renderLiveLayoutPublication(measuredDb,'one',new Request(path),instrumented);
        assert.equal(doc.status,200);
        assert.equal(doc.headers.get('Cache-Control'),'no-store');
        assert.equal(doc.headers.has('Server-Timing'),false,'observer does not enable public headers');
        assert.match(await doc.text(),/Program one/);
        const sample=samples.at(-1);
        assert.deepEqual([sample.template,sample.locale,sample.settingsHint],['program',lang,warm]);
        assert.deepEqual(Object.keys(sample.elapsedMs),['publication','source','records','settings','locale','prepare','forms','render']);
        assert.ok(Object.values(sample.elapsedMs).every(ms=>ms>=0));
        assert.equal(sample.work.directoryQueries,2);
        assert.equal(sample.work.directoryStatements,2);
        assert.ok(Object.values(sample.work.waits).every(ms=>Number.isFinite(ms)&&ms>=0));
        for(const key of ['identities','menu','policy','translations','storage'])assert.ok(key in sample.work.waits);
        assert.equal(sample.work.translationUnits>0,lang==='ar');
        assert.doesNotMatch(JSON.stringify(sample),/proof-project|https:|\/program\/|SELECT /i);
        assert.equal(sample.work.settingsBatches,1);
        assert.equal(sample.work.translationBatches,lang==='ar'?1:0);
        assert.equal(sample.fetchAttempts,lang==='ar'?1:0);
    }
    for(const headers of [{Cookie:'session=private'},{Authorization:'secret'},{'X-Preview-Token':'private'}]){
        const doc=await renderLiveLayoutPublication(measuredDb,'one',new Request(path,{headers}),instrumented);
        assert.equal(doc.status,200);
    }
    const signedIn={...instrumented,resolveAudience:async()=>({authenticated:true,userId:'private'})};
    assert.equal((await renderLiveLayoutPublication(measuredDb,'one',new Request(path),signedIn)).status,200);
 }
 assert.equal(samples.length,4);
 assert.doesNotMatch(JSON.stringify(samples),/Program one|live\.example|private|secret|\/program\/|cpu|subrequests/i);
 const throwing={...instrumented,observeServing:()=>{throw Error('observer unavailable');}};
 assert.equal((await renderLiveLayoutPublication(measuredDb,'one',new Request('https://live.example/program/'),throwing)).status,200);
 console.log('PASS cold and warm anonymous English and Arabic serving samples, private exclusions and observer isolation');
}
{
 // Require overlap without relying on elapsed time or a fast CI scheduler.
 let sourceRead=false,viewRead=false;
 const overlapping={...versionedHost,syncFor:owner=>{
    const original=versionedHost.syncFor(owner);
    return {
        getDatasource:async id=>{
            sourceRead=true;
            await Promise.resolve();
            assert.equal(viewRead,true,'start independent metadata reads together');
            return original.getDatasource(id);
        },
        getView:async id=>{
            viewRead=true;
            return original.getView(id);
        },
    };
 }};
 const rendered=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/program/'),
    {...options,host:overlapping,prepared:{pointer:{hash:versionedHash,generation:2},...versionedRelease}});
 assert.equal(sourceRead,true);
 assert.equal(rendered.status,200);
 assert.match(await rendered.text(),/Program one/);
}
const versionedOptions={...options,host:versionedHost,prepared:{pointer:{hash:versionedHash,generation:2},...versionedRelease},
 liveQuery:async(owner,binding,query)=>{
    exploreQueries.push(query);
    assert.equal(owner,'one');
    const sources={'usa-institutions':'institutions','usa-programs':'programs'};
    const table=sources[binding.viewId];
    assert.equal(binding.tableName,table);
    viewReads.push(binding.viewId);
    const rows=await db.query(table==='institutions'?'SELECT id,title FROM institutions WHERE country=22':'SELECT id,title FROM programs WHERE country=22');
    const wanted=rows.filter(row=>row.id!==9);
    return {rows:wanted,total:wanted.length};
 }};
// Inherited SEO uses the same live record, canonical origin and locale without a sibling read.
for(const prefix of ['', '/ar']){
 const response=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+prefix+'/program/'),{...options,host:versionedHost});
 assert.equal(response.status,200);
 const markup=await response.text();
 const graph=JSON.parse(markup.split('<script type="application/ld+json">')[1].split('</script>')[0])['@graph'];
 assert.equal(graph[0].inLanguage,prefix?'ar':'en');
 assert.equal(graph[1]['@type'],'EducationalOccupationalProgram');
 assert.ok(graph[1].description.trim());
 for(const [lang,base] of [['en',''],['ar','/ar']])
   assert.ok(markup.includes('<link rel="alternate" hreflang="'+lang+'" href="'+configuration.site.origin+base+'/program/">'));
}
const arPreview=await inspectSeo('/ar',{host:versionedHost,previewSeoIdentity:'programs:1'});
assert.equal(arPreview.status,200);
const seoPreview=await arPreview.json();
const arabicSeo=await inspectSeo('/ar',{host:versionedHost});
assert.equal(arabicSeo.headers.get('X-Robots-Tag'),'noindex, follow');
const arHtml=await arabicSeo.text();
assert.equal(seoPreview.title,'العنوان');assert.equal(seoPreview.description,'وصف البرنامج');
assert.equal(seoPreview.socialTitle,'للمشاركة');
const serialized = arHtml.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)?.[1];
assert.ok(serialized,'JSON-LD is server rendered and contains no unescaped markup');
const graph = JSON.parse(serialized);
assert.deepEqual(graph, seoPreview.structuredData);
const entity = graph['@graph'][1];
assert.equal(entity['@type'],'Article');
assert.equal(entity['@id'],seoPreview.canonical+'#entity');
assert.equal(graph['@graph'][0].mainEntity['@id'],entity['@id']);
assert.equal(entity.author.name,'Jane </script> Example');
assert.equal(entity.datePublished,'2024-02-29');
assert.equal(entity.dateModified,undefined);
assert.equal(entity.inLanguage,'ar');
for(const [property,value] of Object.entries({title:seoPreview.socialTitle,description:seoPreview.socialDescription,image:seoPreview.image,url:seoPreview.canonical}))
 assert.ok(arHtml.includes('property="og:'+property+'" content="'+value+'"'),property);
// Review a slug route without re-reading drafts or replacing a published URL.
await db.exec('ALTER TABLE institutions ADD COLUMN slug TEXT');
await db.exec('UPDATE institutions SET slug=? WHERE id=1',['different-slug']);
await db.exec('INSERT INTO institutions(id,title,path,city_id,country,slug) VALUES(2,?,NULL,1,22,?)',['New campus','new-campus']);
const slugConfiguration={...configuration,routes:{...configuration.routes,institutionSlug:{field:'slug',pattern:'/schools/{slug}/'}}};
const slugHash=await store.prepareRecordRoutes(id,slugConfiguration,'2026-11-15T00:00:00Z');
const slugRelease=await store.open(slugHash);
assert.deepEqual(slugRelease.layout.templates,open.layout.templates,'route review preserves all published template artifact hashes');
assert.deepEqual(slugRelease.layout.staticPages,open.layout.staticPages);
const reviewedOptions={...versionedOptions,prepared:{pointer:{hash:slugHash,generation:1},...slugRelease}};
for(const prefix of ['','/ar']){
 const old=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+prefix+'/first/'),reviewedOptions);
 assert.equal(old?.status,200);assert.match(await old.text(),/First title/);
 const added=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+prefix+'/schools/new-campus/'),reviewedOptions);
 assert.equal(added?.status,200);assert.match(await added.text(),/New campus/);
}
assert.equal((await renderLiveLayoutPublication(db,'one',new Request('https://live.example/schools/different-slug/'),reviewedOptions))?.status,404);
assert.equal((await renderLiveLayoutPublication(db,'one',new Request('https://live.example/schools/new-campus/'),options))?.status,404,'private route review leaves traffic untouched');
const slugQueries=createLiveDirectoryQueries(slugConfiguration,'one','sqlite',db.query.bind(db));
const paths=await slugQueries['directory.institution.routes'].execute({},{tenant:'one'});
assert.deepEqual(paths.filter(row=>row.id<9).map(({originalPath})=>originalPath),['/first/','/schools/new-campus/']);
await db.exec('ALTER TABLE programs ADD COLUMN slug TEXT');
await db.exec('UPDATE programs SET slug=? WHERE id=1',['unused-legacy-slug']);
await db.exec('INSERT INTO programs(id,title,path,institution_id,country,slug) VALUES(2,?,NULL,2,22,?),(3,?,NULL,1,22,?),(4,?,NULL,9,22,?)',
 ['New campus program','design','Existing campus program','design','Excluded campus program','design']);
const programConfiguration={...slugConfiguration,routes:{...slugConfiguration.routes,programSlug:{field:'slug',pattern:'{institutionPath}programs/{slug}/'}}};
const programQueries=createLiveDirectoryQueries(programConfiguration,'one','sqlite',db.query.bind(db),
 (role,alias)=>role==='institution'?{sql:`${alias}.id <> ?`,params:[9]}:undefined);
for(const [path,expected] of [['/program/',1],['/schools/new-campus/programs/design/',2],['/first/programs/design/',3]]){
 const result=await programQueries['directory.program.detail'].execute({path},{tenant:'one'});
 assert.equal(result[0]?.id,expected);
 assert.equal(result[0]?.originalPath,path);
}
assert.deepEqual(await programQueries['directory.program.detail'].execute({path:'/first/programs/unused-legacy-slug/'},{tenant:'one'}),[]);
const programPaths=await programQueries['directory.program.routes'].execute({},{tenant:'one'});
assert.deepEqual(programPaths.map(row=>row.originalPath).sort(),['/first/programs/design/','/program/','/schools/new-campus/programs/design/']);
const exceptionCandidates=await programQueries['directory.program.routes'].execute({includeRouteTitle:true,recordIds:['2','4'],limit:2},{tenant:'one'});
assert.deepEqual(exceptionCandidates,[{id:2,title:'New campus program',originalPath:'/schools/new-campus/programs/design/'}],'picker and save checks stay inside the public parent scope');
const scopedDiscovery={...versionedOptions,prepared:{pointer:{hash:versionedHash,generation:2},layout:{
 ...versionedRelease.layout,configuration:{...programConfiguration,detailViews:scopedConfiguration.detailViews},
},loadLayout:versionedRelease.loadLayout}};
const scopedShard=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/sitemap-v2-program-0.xml'),scopedDiscovery);
assert.equal(scopedShard.status,200);
const scopedXml=await scopedShard.text();
for(const path of ['/program/','/first/programs/design/','/schools/new-campus/programs/design/']){
 for(const prefix of ['','/ar']){
  const url=new URL(prefix+path,configuration.site.origin).href;
  assert.ok(scopedXml.includes('<loc>'+url+'</loc>'),url);
 }
}
assert.doesNotMatch(scopedXml,/excluded|unused-legacy-slug|different-slug/,'sitemap keeps parent Saved View scope and retained URL precedence');
const legacyScopedShard=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/sitemap-live-program-0.xml'),scopedDiscovery);
assert.equal(legacyScopedShard.status,200);
assert.doesNotMatch(await legacyScopedShard.text(),/excluded/,'legacy sitemap URLs use the same public record scope');
await db.exec('DELETE FROM programs WHERE id IN (2,3,4)');
await db.exec('DELETE FROM institutions WHERE id=2');
await db.exec('UPDATE institutions SET slug=NULL WHERE id=1');
for(const prefix of ['', '/ar']) for(const [type,view,text] of [
 ['', 'usa-institutions', 'First title'], ['?type=program', 'usa-programs', 'Program one'],
]){
 viewReads.length=0;
 const result=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+prefix+'/explore/'+type),versionedOptions);
 assert.equal(result.status,200);
 assert.equal(result.headers.get('Cache-Control'),'no-store');
 const html=await result.text();
 assert.match(html,new RegExp(text));
 assert.match(html,prefix?/lang="ar"/:/lang="en"/);
 assert.deepEqual(viewReads,[view],'only the selected version queries its Saved View');
}
for(const prefix of ['', '/ar']) for(const [path,title] of [['/first/','First title'],['/program/','Program one']]){
 viewReads.length=0;
 const detail=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+prefix+path),versionedOptions);
 assert.equal(detail.status,200);
 assert.match(await detail.text(),new RegExp(title));
 assert.deepEqual(viewReads,[]);
}
await db.exec('ALTER TABLE institutions ADD COLUMN campus_motto TEXT');
await db.exec('ALTER TABLE institutions ADD COLUMN private_contract TEXT');
await db.exec('UPDATE institutions SET campus_motto=?,private_contract=? WHERE id=1',['Knowledge & service','never-print-contract']);
bindingColumns=['campus_motto'];
await db.exec('ALTER TABLE programs ADD COLUMN campus_motto TEXT');
await db.exec('UPDATE programs SET campus_motto=? WHERE id=(SELECT MIN(id) FROM programs)',['Program-only sample']);
programBindingColumns=['campus_motto'];
const detailColumns={institution:bindingColumns,program:programBindingColumns};
const customInstitution=structuredClone(templates[1]);
const customProgram=structuredClone(templates[2]);
const seoColumnsOnly=structuredClone(customProgram.layout);
seoColumnsOnly.root.templatePolicy={schemaVersion:1,defaults:{values:{description:'{{ record.columns.campus_motto }}'}},rules:[],overrides:{}};
assert.deepEqual([...validateDetailBindings(seoColumnsOnly,detailColumns).program],['campus_motto']);
assert.throws(()=>validateDetailBindings(seoColumnsOnly,{program:[]}),/detail_binding_column_refused/);
customProgram.layout.content[0].children.push({id:'custom-program-text',type:'Text',props:{text:'Program {{ record.columns.campus_motto }}'}});
customInstitution.layout.content[0].children.push({id:'custom-text',type:'Text',props:{text:'Campus motto'}});
assert.deepEqual(layoutDraftTiles(customInstitution.layout,detailColumns).find(tile=>tile.id==='custom-text').recordFields,['columns.campus_motto']);
assert.deepEqual(layoutDraftTiles(customProgram.layout,detailColumns).find(tile=>tile.id==='custom-program-text').recordFields,['columns.campus_motto']);
const bindingOperation=variable=>({kind:'compose',id:'custom-text',parts:[{text:'Motto: '},{variable}]});
assert.equal(applyLayoutDraftOperation(customInstitution.layout,bindingOperation('record.columns.private_contract'),detailColumns),null);
customInstitution.layout=applyLayoutDraftOperation(customInstitution.layout,bindingOperation('record.columns.campus_motto'),detailColumns);
assert.ok(customInstitution.layout);
assert.doesNotThrow(()=>validateDetailBindings(customInstitution.layout,detailColumns));
assert.throws(()=>validateDetailBindings(customInstitution.layout,{program:programBindingColumns}),/detail_binding_column_refused/);
assert.throws(()=>validateDetailBindings(customProgram.layout,{institution:bindingColumns}),/detail_binding_column_refused/);
customInstitution.layout.content[0].children.push({id:'raw-motto',type:'Link',props:{text:'Raw {{ record.columns.campus_motto }}',href:'#custom-text'}});
customInstitution.layout.content[0].children.push({id:'institution-tagline',type:'Text',props:{recordBindings:{text:'tagline'}}});
customInstitution.layout.root.templatePolicy={schemaVersion:1,defaults:{values:{
 socialTitle:'Study at {{ record.title }}',socialDescription:'{{ record.columns.campus_motto }}',image:'/media/institution.jpg',
},locales:{ar:{socialTitle:'ادرس في {{ record.title }}'}}},rules:[],overrides:{}};
// A stored historical draft becoming unavailable must render no value, even
// when its selected field reappears among other names in the actual table.
await assert.rejects(()=>store.prepare({...plan,institutionBindingColumns:bindingColumns,configuration:scopedConfiguration,templates:[templates[0],customInstitution,customProgram]},'2026-11-27T00:00:00Z'),/detail_binding_column_refused/);
const customConfiguration=structuredClone(scopedConfiguration);
Object.assign(customConfiguration.collections.institution.fields,{tagline:'title',summary:'title'});
const customHash=await store.prepare({...plan,institutionBindingColumns:bindingColumns,programBindingColumns,configuration:customConfiguration,templates:[templates[0],customInstitution,customProgram]},'2026-11-27T00:00:00Z');
const customRelease=await store.open(customHash);
const scope={tenantId:'one',projectId:'proof-project'};
const unit=displayTranslationUnit({fieldKey:'tagline',text:'First title',record:{connectionId:'frontbase:publication',collection:'institutions',key:[{column:'id',value:1}]}},scope,templates[1].pageId,'en');
const unitId=await translationUnitId(scope,unit.resource),fingerprint=await messageSourceFingerprint(unit),contextFingerprint='a'.repeat(64);
const customOptions={...versionedOptions,prepared:{pointer:{hash:customHash,generation:2},...customRelease},host:{...versionedHost,externalFetch:async(input,init)=>{
 const request=new Request(input,init);
 if(!new URL(request.url).pathname.endsWith('/translation_read_batch'))return versionedHost.externalFetch(input,init);
 const {p_input}=await request.json();
 return Response.json(p_input.unitIds.includes(unitId)?[{unitId,snapshot:{version:2,
  source:{unit:{scope},sourceVersion:1,fingerprint,contextFingerprint},
  head:{scope,unitId,locale:'ar',sourceVersion:1,sourceFingerprint:fingerprint,contextFingerprint,text:'شعار الجامعة'},
 }}]:[]);
}}};
for(const locale of ['', '/ar']){
 const rendered=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+locale+'/first/'),customOptions);
 assert.equal(rendered.status,200);
 const markup=await rendered.text();
 const text=markup.replace(/<[^>]+>/g,'');
 assert.ok(text.includes('Motto: Knowledge &amp; service'),'structured Liquid label resolves');
 assert.ok(text.includes('Raw Knowledge &amp; service'),'plain Liquid label resolves');
 assert.ok(!/never-print-contract|private_contract/.test(markup),'unselected column is absent from the response');
 assert.ok(!text.includes('record.columns'),'Liquid references do not appear as visible text');
 assert.ok(!markup.includes('Program-only sample'),'institution page never projects the program value');
 assert.match(markup,/<title>First title<\/title>/,'social settings preserve the search title');
 assert.ok(markup.includes(`<meta name="description" content="${locale?'شعار الجامعة':'First title'}">`),'the shared summary follows the localized tagline');
 assert.ok(markup.includes(`<meta property="og:title" content="${locale?'ادرس في':'Study at'} First title">`));
 assert.match(markup,/<meta property="og:description" content="Knowledge &amp; service">/);
 assert.match(markup,/<meta property="og:image" content="https:\/\/live\.example\/media\/institution\.jpg">/);
 const program=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+locale+'/program/'),customOptions);
 assert.equal(program.status,200);
 assert.match((await program.text()).replace(/<[^>]+>/g,''),/Program Program-only sample/);
}
await db.exec('UPDATE institutions SET campus_motto=? WHERE id=1',['Updated study motto']);
assert.match(await (await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),customOptions)).text(),/Updated study motto/);
bindingColumns=[];
const revoked=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),customOptions);
assert.equal(revoked.status,200);
assert.doesNotMatch(await revoked.text(),/Updated study motto|never-print-contract/);
bindingColumns=null;
programBindingColumns=null;
// Older layouts admitted a raw scalar as locale-specific component copy. Recreate
// that saved entry without touching the source, then test an actual source edit.
const scalarCopyId=await publicationHash(['component',templates[2].pageId,'program-raw-price','default',['props','text']]);
await new FrontendCopyStore(db,'one').save(null,[{
 id:scalarCopyId,source:await publicationHash('25702'),locale:'en',text:'STALE_FEE_OVERRIDE',
}],crypto.randomUUID(),'test','2026-11-20T09:00:00Z');
const editor=new Hono();
let editorRole='owner';
editor.use('*',async(c,next)=>{c.set('tenant','one');c.set('principal',{user:{id:'fixture-owner',role:editorRole}});await next();});
registerFrontendEditRoutes(editor,db,()=>new Date().toISOString(),versionedHost);
const previewDraft=structuredClone(templates[2].layout);
previewDraft.content[0].children.push({id:'draft-copy',type:'Text',props:{text:'Draft label',inlineAfter:'{{ record.title }}'}});
const preview=(path,pageId=templates[2].pageId,origin='http://localhost')=>editor.request('/api/frontend-edit/canvas-preview/',{
 method:'POST',headers:{origin,'X-Frontbase-Editor':'1','content-type':'application/json'},body:JSON.stringify({path,pageId,layout:previewDraft}),
});
for(const [path,locale] of [['/program/','en'],['/ar/program/','ar']]){
 const response=await preview(path);
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(response.headers.get('Cache-Control'),'no-store');
    const rendered=await response.json();
 assert.equal(rendered.locale,locale);
 assert.equal(rendered.layout.content[0].children.find(node=>node.id==='draft-copy').props.inlineAfter,'Program one');
    assert.equal(homepageDisplayFields(rendered.layout).some(field=>field.path.includes('inlineAfter')),false,'inline title remains display-only');
 assert.doesNotMatch(await (await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+path),versionedOptions)).text(),/Draft label/);
}
assert.equal((await preview('/first/')).status,422,'a record from the wrong template cannot be used');
await db.exec('INSERT INTO programs(id,title,path,institution_id,country) VALUES(10,?,?,1,99)',['Outside scope','/outside-scope/']);
assert.equal((await preview('/outside-scope/')).status,422,'a record outside the live scope cannot be used');
assert.equal((await preview('/program/',undefined,'https://untrusted.example')).status,403);
editorRole='member';
assert.equal((await preview('/program/')).status,403);
editorRole='owner';
for(const [amount,date] of [[25702,'2026-11-20'],[26000,'2026-11-21']]){
 if(amount===26000){
    const inventory=async path=>{
      const response=await editor.request('/api/frontend-edit/inventory/?path='+encodeURIComponent(path));
      assert.equal(response.status,200);return response.json();
    };
    const english=await inventory('/program/'),arabic=await inventory('/ar/program/');
    const fee=english.fields.find(field=>field.blockId==='program-price');
    assert.equal(fee?.destination,'record','formatted tuition has a keyed source destination');
    assert.equal(fee.text,'25,702');
    assert.equal(fee.sourceValue,'25702');
    assert.ok(!arabic.fields.some(field=>field.fieldKey==='tuition'),'fee is absent from the Arabic translation editor');
    const save=(input='26,000')=>editor.request('/api/frontend-edit/save/',{method:'POST',headers:{origin:'http://localhost','X-Frontbase-Editor':'1','content-type':'application/json'},
      body:JSON.stringify({path:'/program/',token:english.token,operationId:crypto.randomUUID(),entries:[{id:fee.id,text:input}]})});
    for(const malformed of ['2,60,00','26,,000','026,000','26,000 USD'])assert.equal((await save(malformed)).status,409,'refuses invalid fee '+malformed);
    const saved=await save();
    assert.equal(saved.status,200,await saved.clone().text());
    assert.equal((await db.query('SELECT tuition_amount FROM programs WHERE id=1'))[0].tuition_amount,26000);
    assert.equal((await save()).status,409,'the prior inventory cannot overwrite the new source');
    await db.exec('UPDATE programs SET last_changed=? WHERE id=1',[date+'T09:00:00Z']);
 }
 for(const locale of ['en','ar']){
    const request = new Request('https://live.example'+(locale==='en'?'':'/ar')+'/program/');
    const result = await renderLiveLayoutPublication(db,'one',request,versionedOptions);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('Cache-Control'),'no-store');
    assert.equal(result.headers.get('X-Site-Version'),versionedHash);
    const html=await result.text();
    assert.doesNotMatch(html,/STALE_FEE_OVERRIDE/,'legacy copy cannot override live tuition');
    assert.ok(html.includes(amount.toLocaleString('en-US')),'grouped tuition follows the source in '+locale);
    assert.ok(html.includes('>'+amount+'<'),'plain tuition follows the source in '+locale);
    const surface=await resolveLiveLayoutSurface(db,'one',request,versionedOptions);
    const fields=homepageDisplayFields(surface.layout);
    assert.ok(!fields.some(field=>field.text===String(amount)),'raw tuition cannot acquire locale-specific display copy');
    const expectedDate=new Intl.DateTimeFormat(locale,{calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(date+'T09:00:00Z'));
    assert.ok(html.includes(expectedDate),'date formatted from the current database row in '+locale);
 }
}
await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=?',['one','frontend_copy:active:v1']);
for(const prefix of ['', '/ar']){
 for(const path of ['/excluded/','/excluded-program/'])
    assert.equal((await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+prefix+path),versionedOptions)).status,404);
}
const wrongOwner={...versionedHost,syncFor:owner=>({...versionedHost.syncFor(owner),getView:async()=>({datasource_id:'unowned',target_table:'institutions'})})};
assert.equal((await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),{...versionedOptions,host:wrongOwner})).status,503);
const searchResponse=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/explore/?type=program&q=Pro&match=startsWith&sort=title-desc'),versionedOptions);
assert.equal(searchResponse.status,200);
assert.equal(exploreQueries.at(-1).direction,'desc');
assert.deepEqual(exploreQueries.at(-1).filters,[{column:'title',op:'starts_with',value:'Pro'}]);
const localizedExplore=await resolveLiveLayoutSurface(db,'one',new Request('https://live.example/ar/explore/?type=program'),versionedOptions);
assert.deepEqual(homepageDisplayFields(localizedExplore.layout).find(field=>field.text==='Program one').record,
 {connectionId:'frontbase:publication',collection:'programs',key:[{column:'id',value:1}]},
 'changing from a directory query to its Saved View preserves the record translation unit');
const mapped=structuredClone(scopedConfiguration);
mapped.directoryViewProjection={logoReplacements:[{from:'https://media.test/logo.svg',to:'https://media.test/logo.png'}]};
await db.exec('ALTER TABLE institutions ADD COLUMN raw_logo TEXT');
await db.exec('ALTER TABLE institutions ADD COLUMN private_notes TEXT');
await db.exec("UPDATE institutions SET raw_logo=' https://media.test/logo.svg ',private_notes='MUST_NOT_LEAK',path='https://live.example/first/' WHERE id=1");
mapped.collections.institution.fields.logo='raw_logo';
await db.exec('ALTER TABLE programs ADD COLUMN degree TEXT');
await db.exec("UPDATE programs SET degree='Other campus',intakes='Nov' WHERE id<>1");
await db.exec("UPDATE programs SET degree='Bachelor',intakes='Mar, Jun' WHERE id=1");
mapped.collections.program.fields.degree='degree';
mapped.collections.program.fields.intakes='intakes';
const projectedHash=await store.prepare({...plan,configuration:mapped,templates:[directoryPage,...templates.slice(1)]},'2026-11-15T00:00:00Z');
const projectedRelease=await store.open(projectedHash);
const projectedOptions={...versionedOptions,liveQuery:()=>{throw Error('unprojected read');},prepared:{pointer:{hash:projectedHash,generation:3},...projectedRelease}};
const requestList=new Request('https://live.example/ar/explore/',{headers:{'X-Frontbase-List':encodeURIComponent(JSON.stringify({
 componentId:repeater.id,versionId:'default',page:0,pageSize:12,sortColumn:'title',direction:'asc',filters:[],
}))}});
const projectedResponse=await renderLiveLayoutPublication(db,'one',requestList,projectedOptions);
assert.equal(projectedResponse.status,200);
const projectedRows=await projectedResponse.json();
const {upgradeBookingListControls}=await import('@frontbase/edge-core/directory/starter');
const institutionDraft=structuredClone(templates.find(page=>page.role==='institution'));
institutionDraft.layout.root.bookingForX={version:1,role:'institution'};
institutionDraft.layout.content.push({...block('related-programs','directory.program.list'),props:{
 listAlias:'programs',directoryQuery:{version:1,queryId:'directory.program.list',params:{limit:1}},
}});
institutionDraft.layout=upgradeBookingListControls(institutionDraft.layout,mapped);
assert.ok(institutionDraft.layout);
assert.equal(upgradeBookingListControls(institutionDraft.layout,mapped),undefined);
// Earlier upgrades identified the related list through its parent predicate, without an alias.
const priorControls=structuredClone(institutionDraft.layout);
const flattenRelated=nodes=>nodes.flatMap(node=>[node,...flattenRelated(node.children??[])]);
const related=flattenRelated(priorControls.content).find(node=>node.type==='Repeater'&&node.props?.binding?.hiddenFilters?.some(f=>f.column==='institutionId'));
delete related.props.listAlias;
related.props.controls={search:true,searchColumn:'title',filters:[]};
assert.ok(upgradeBookingListControls(priorControls,mapped));

const relatedHash=await store.prepare({...plan,configuration:mapped,templates:[directoryPage,institutionDraft,templates[2]]},'2026-11-15T00:00:00Z');
const relatedRelease=await store.open(relatedHash);
const relatedArtifact=await relatedRelease.loadLayout(relatedRelease.layout.templates.find(t=>t.role==='institution'));
assert.ok(relatedArtifact.requestPlan.counts.counts.some(({alias,id})=>alias==='programs'&&id==='related-programs'));
const relatedOptions={...projectedOptions,prepared:{pointer:{hash:relatedHash,generation:3},...relatedRelease}};
for(const prefix of ['','/ar']){
 const path='https://live.example'+prefix+'/first/';
 const surface=await resolveLiveLayoutSurface(db,'one',new Request(path),relatedOptions);
 const related=surface.layout.content.find(n=>n.id==='related-programs');
 const list=async input=>(await renderLiveLayoutPublication(db,'one',new Request(path,{headers:{'X-Frontbase-List':encodeURIComponent(JSON.stringify({componentId:'related-programs',page:0,pageSize:1,filters:[],...input}))}}),relatedOptions));
 const visibleIds=await list({sortColumn:'id',filters:[{column:'id',op:'in',value:['1','9']}]});
 assert.equal(visibleIds.status,200);
 assert.deepEqual((await visibleIds.json()).rows.map(row=>row.id),[1],'Editor inventory includes only records belonging to this parent');
 const options=await list({choices:['degree','intakes']});
 assert.equal(options.status,200);
 assert.deepEqual((await options.json()).rows,[{degree:'Bachelor',intakes:'Mar, Jun'}]);
 for(const [months,total] of [[['Jun','Nov'],1],[['Ju'],0],[['Nov'],0]]){
   const result=await list({filters:[{column:'intakes',op:'in',value:months}]});
   assert.equal((await result.json()).total,total);
 }
 assert.equal(related.props._pageScopedList,true);
 assert.equal(related.props.initialTotal,surface.lists.programs.count);
 const response=await renderLiveLayoutPublication(db,'one',new Request(path,{headers:{'X-Frontbase-List':encodeURIComponent(JSON.stringify({
   componentId:'related-programs',page:0,pageSize:1,filters:[{column:'title',op:'contains',value:'Program one'}],
 }))}}),relatedOptions);
 assert.equal(response.status,200);
 const result=await response.json();assert.equal(result.total,1);assert.equal(result.rows[0].id,1);
 if(prefix==='/ar'){
    const translated=await list({filters:[{column:'title',op:'contains',value:'الإعلان'}]});
    assert.equal(translated.status,200);
    const page=await translated.json();assert.equal(page.total,1);assert.deepEqual(page.rows.map(row=>row.id),[1]);
 }
}
// Switch only this in-memory fixture's active reader. Private previews cannot authorize persistence.
{
 const original=LiveLayoutPublicationStore.prototype.activeForServing;
 const {prepared,...publicOptions}=projectedOptions;
 LiveLayoutPublicationStore.prototype.activeForServing=async()=>prepared;
 try {
   for(const path of ['/explore/','/ar/explore/']){
     const route='https://live.example'+path;
     const rule={path,component:repeater.id,source:'source',table:'institutions',view:'usa-institutions',fields:['title']};
     const config=(extra={})=>JSON.stringify({origin:'https://live.example',deployment:'test',lists:[{...rule,...extra}]});
     const query=(ids,extra={},headers={},options=publicOptions)=>renderLiveLayoutPublication(db,'one',new Request(route,{headers:{
       'X-Frontbase-Offline':'records-v1','X-Frontbase-List':encodeURIComponent(JSON.stringify({componentId:repeater.id,page:0,pageSize:ids?.length??12,
          sortColumn:'id',filters:ids?[{column:'id',op:'in',value:ids}]:[]})),...headers}}),{...options,offlineLists:config(extra)});
     const doc=await renderLiveLayoutPublication(db,'one',new Request(route),{...publicOptions,offlineLists:config()});
     assert.match(await doc.text(),/name="frontbase-records"/);
     const {approvedRecord}=await import('../dist/api/traffic-operations.js');
     const readAgent=req=>renderLiveLayoutPublication(db,'one',req,{...publicOptions,discoveryOnly:true,offlineLists:config()});
     const requestField=(fields,id='1')=>approvedRecord(readAgent,route,{path,component:repeater.id,fields},id,new AbortController().signal);
     assert.deepEqual(Object.keys((await requestField(['title'])).fields),['title']);
     assert.equal(await requestField(['title','private']),null);
     assert.equal(await requestField(['title'],'unknown'),null);
     const saved=await query(['1','9']);assert.equal(saved.status,200);
     const body=await saved.json();
     assert.deepEqual(body.records.map(row=>row.id),['1']);
     assert.deepEqual(Object.keys(body.records[0].values),['title']);
     assert.equal(body.locale,path.startsWith('/ar')?'ar':'en');
     assert.equal((await query(null)).status,403);
     assert.equal((await query(null,{coverage:'pinned'})).status,200);
     assert.equal((await query(['1'],{view:'foreign'})).status,403);
     assert.equal((await query(['1'],{source:'foreign',view:undefined})).status,403);
     assert.equal((await query(['1'],{view:undefined})).status,200);
     assert.equal((await query(['1'],{schema:'foreign'})).status,403);
     assert.equal((await query(['1'],{path:'/other/'})).status,403);
     assert.equal((await query(['1'],{fields:['unknown_field']})).status,403);
     assert.equal((await query(['1'],{coverage:'other'})).status,403);
     assert.equal((await query(['1','1'])).status,403);
     assert.equal((await query(['1','9'],{maxRows:1})).status,403);
     assert.equal((await query(['1'],{}, {Authorization:'Bearer test'})).status,403);
     assert.equal((await query(['1'],{}, {'X-Project-Id':'other'})).status,403);
     assert.equal((await query(['1'],{}, {},{...publicOptions,resolveAudience:async()=>({authenticated:true})})).status,403);
     assert.equal((await query(['1'],{}, {Cookie:'session=test'})).status,403);
     assert.equal((await query(['1'],{}, {},projectedOptions)).status,403);
   }
 } finally {LiveLayoutPublicationStore.prototype.activeForServing=original;}
}
assert.equal(projectedRows.total,1,'Saved View filters apply to the projected list');
assert.equal(projectedRows.rows[0].originalPath,'/ar/first/');
assert.equal(projectedRows.rows[0].logo,'https://media.test/logo.png');
assert.doesNotMatch(JSON.stringify(projectedRows),/MUST_NOT_LEAK/);
assert.equal((await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),projectedOptions)).status,200);
await db.exec("UPDATE institutions SET path='/first/' WHERE id=1");
await db.exec('DELETE FROM programs WHERE id=9');
await db.exec('DELETE FROM institutions WHERE id=9');
assert.deepEqual((await store.active()).pointer,pointer,'verification leaves the active version unchanged');
await db.exec('UPDATE settings SET value = ? WHERE tenant_slug = ? AND key = ?',[JSON.stringify({revision:1,projectId:'proof-project',configuration:null}),'one','translation_storage:v1']);

const withoutDirectoryPlan={...options,prepared:{pointer,layout:open.layout,loadLayout:async page=>{
 const {directoryPlan,...olderArtifact}=await open.loadLayout(page);return structuredClone(olderArtifact);
}}};
const olderResponse=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),withoutDirectoryPlan);
assert.equal(olderResponse.status,200);
assert.equal(await olderResponse.text(),preparedHtml,'legacy artifacts without directory plans render identically');
const fetchKeys = [];
const cold = {
 dialect: db.dialect,
 query: (sql, params) => { if (params?.[0] === 'one') fetchKeys.push(...params.slice(1)); return db.query(sql, params); },
 exec: (sql, params) => db.exec(sql, params),
};
const coldResult = await renderLiveLayoutPublication(cold,'one',new Request('https://live.example/first/'),options);
assert.equal(coldResult.status,200);
assert.equal(fetchKeys.filter(key=>String(key).startsWith('live_layout:index:')).length,1);
const fetchedArtifacts=fetchKeys.filter(key=>String(key).startsWith('live_layout:artifact:'));
assert.equal(fetchedArtifacts.length,1,'a cold request loads only its selected artifact');
const corrupt = {...cold, query:async (sql, params) => {
 const rows = await cold.query(sql, params);
 return params?.[1] === fetchedArtifacts[0] ? rows.map(row=>({...row,value:row.value+' '})) : rows;
}};
assert.equal((await renderLiveLayoutPublication(corrupt,'one',new Request('https://live.example/first/'),options)).status,503,'tampered artifact fails closed');
const legacy=await publicationHash(plan);
await db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?)',['one','live_layout:version:v1:'+legacy,JSON.stringify(plan),'2026-11-15T00:00:00Z']);
assert.deepEqual(await store.get(legacy),plan,'pre-split releases remain readable');

for(const headers of [{},{Cookie:'visitor=1'},{Cookie:'frontbase_session=hint','X-Frontbase-Offline':'snapshot-v1'}]){
    const publicPage=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/',{headers}),{...options,frontendEditing:true});
    assert.doesNotMatch(await publicPage.text(),/frontend-edit\/script/);
}
const withEditor = await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/',{headers:{Cookie:'frontbase_session=hint'}}),{...options,frontendEditing:true});
assert.equal((await withEditor.text()).match(/\/api\/frontend-edit\/script\.js/g)?.length,1,'live document emits the editor once');
const head = await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/',{method:'HEAD'}),options);
assert.equal(head.status,200);
assert.equal(head.body,null);
const surface=await resolveLiveLayoutSurface(db,'one',new Request('https://live.example/first/'),options);
assert.equal(surface.pageId,templates[1].pageId);
const detail=homepageDisplayFields(surface.layout).find(field=>field.text==='First title');
assert.equal(detail.fieldKey,'title','live detail title remains a record field');
assert.deepEqual(detail.record,{connectionId:'frontbase:publication',collection:'institutions',key:[{column:'id',value:1}]});
assert.equal(await store.publish(id,null,'2026-11-15T00:00:00Z'),null,'stale writer refused');
assert.equal(await new LiveLayoutPublicationStore(db,'two').active(),null,'tenant isolation');
const immutable=await store.get(id);
assert.throws(()=>{immutable.configuration.site.name='Changed';},TypeError,'cached authored layout cannot be mutated');
assert.throws(()=>{immutable.templates[0].layout.content[0].props.initialRows=[];},TypeError,'records cannot be attached to cached authored nodes');
assert.equal((await store.get(id)).configuration.site.name,'Live site');
assert.equal(immutable.displayPlans[templates[0].pageId].version,1,'publication persists display instructions');
const alteredPlan=structuredClone(immutable);
alteredPlan.displayPlans[templates[0].pageId].programs[0].columns.push('private_secret');
assert.equal(liveLayoutPublicationSchema.safeParse(alteredPlan).success,false,'arbitrary display plan cannot expose an unbound column');
const {liveDisplayPlan}=await import('../dist/api/live-layout-publication.js');
assert.equal(liveDisplayPlan(plan,templates[0].pageId),liveDisplayPlan(plan,templates[0].pageId),'legacy plan compiled once without changing publication');


for(const forbidden of ['records','index','chunks','catalog','approvals']){
 assert.equal(liveLayoutPublicationSchema.safeParse({...plan,[forbidden]:[]}).success,false,forbidden+' cannot enter layout contract');
}
const seeded=structuredClone(plan);seeded.templates[0].layout.content[0].props.initialRows=[{title:'Frozen'}];
assert.equal(liveLayoutPublicationSchema.safeParse(seeded).success,false,'hydrated content refused');
// Reusing a compiled definition must never retain a previous request's runner.
const firstRunner=createLiveDirectoryQueries(configuration,'one','sqlite',async()=>[{total:1}]);
const secondRunner=createLiveDirectoryQueries(configuration,'one','sqlite',async()=>[{total:2}]);
assert.deepEqual(await firstRunner['directory.institution.count'].execute({},{tenant:'one'}),[{total:1}]);
assert.deepEqual(await secondRunner['directory.institution.count'].execute({},{tenant:'one'}),[{total:2}]);
await assert.rejects(()=>secondRunner['directory.institution.count'].execute({},{tenant:'two'}),/principal/);
const queries=createLiveDirectoryQueries(configuration,'one','sqlite',(sql,params)=>db.query(sql,params));
await assert.rejects(()=>queries['directory.institution.list'].execute({},{tenant:'other'}),/principal/);
const authoring=createDirectoryQueries(configuration,'one','sqlite',(sql,params)=>db.query(sql,params));
await assert.rejects(()=>authoring['directory.institution.list'].execute({},{tenant:'one'}),/principal/,'preview still requires principal');
const reader={queries,liveQuery:async()=>{throw Error('unexpected live view');},resolveRoute:async path=>{
 const matches=await Promise.all(['institution','program'].map(async role=>({role,rows:await queries['directory.'+role+'.detail'].execute({path},{tenant:'one'})})));
 const found=matches.filter(item=>item.rows.length);
 if(found.length>1)throw Error('live_route_ambiguous');
 return found.length?{role:found[0].role,row:found[0].rows[0]}:null;
}};
// A detached choice batch must not include the two default layout chrome strings.
const {localizeLiveLayout:localizeChoices}=await import('../dist/api/live-translation.js');
const choiceField={blockId:'eligible-programs',path:['option','0'],fieldKey:'title',text:'Program one',label:'Title',
 record:{connectionId:'frontbase:publication',collection:'programs',key:[{column:'id',value:1}]}};
let detached;
await localizeChoices({root:{},content:[]},{scope:{tenantId:'one',projectId:'site'},sourceLocale:'en',locale:'ar',pageId:templates[1].pageId,
 fieldsOnly:true,menuFields:[choiceField],resolvedFields:fields=>{detached=fields;},reader:{readCurrentHeads:async()=>new Map()}});
assert.deepEqual(detached,[choiceField]);
const choiceLayout=structuredClone(templates[1].layout);
choiceLayout.content.push(block('eligible-programs','directory.program.list'));
const resolveOptions=async path=>{
 const resolved=await resolveLiveLayoutPage(plan,id,'one',db,new Request('https://live.example'+path),reader,'en',null,undefined,undefined,{pageId:templates[1].pageId,layout:choiceLayout});
 return resolved.readChoices('eligible-programs');
};
assert.deepEqual(await resolveOptions('/first/'),[{value:'1',label:'Program one',recordKey:1}]);
const choiceCount=plan.configuration.browsing.pageSize+2;
for(let i=0;i<choiceCount;i++)await db.exec('INSERT INTO programs(id,title,path,institution_id,country) VALUES(?,?,?,?,?)',[100+i,'Eligible '+i,'/eligible-'+i+'/',1,22]);
const paged=await resolveOptions('/first/');
assert.equal(paged.length,choiceCount+1);
assert.equal(new Set(paged.map(row=>row.value)).size,paged.length);
await db.exec('DELETE FROM programs WHERE id>=100 AND id<?',[100+choiceCount]);
await db.exec("INSERT INTO programs(id,title,path,institution_id,country) VALUES(2,'Different institution','/other-program/',2,22)");
assert.deepEqual(await resolveOptions('/first/'),[{value:'1',label:'Program one',recordKey:1}]);
await db.exec("DELETE FROM programs WHERE id=2");
const render=async(path,locale='en')=>{
 const resolved=await resolveLiveLayoutPage(plan,id,'one',db,new Request('https://live.example'+path),reader,locale);
 if(!resolved)return null;
 const manifest={version:id,pages:{[new URL('https://live.example'+path).pathname]:resolved.page},queries:{}};
 const response=await createEngine({manifest,data:directProvider(manifest),environment:'edge',document:resolved.document}).fetch(new Request('https://live.example'+path));
 assert.equal(response.status,200);return {resolved,html:await response.text()};
};
assert.match((await render('/first/')).html,/First title/);
await db.exec('UPDATE institutions SET title=? WHERE id=1',['Edited immediately']);
assert.match((await render('/first/')).html,/Edited immediately/);
assert.equal((await render('/first/')).resolved.page.title,'Edited immediately','SEO reflects current row');
response=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),options);
assert.match(await response.text(),/Edited immediately/,'full HTTP renderer rereads adapter');
response=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/sitemap-live-institution-0.xml'),options);
assert.equal(response.status,200);assert.match(await response.text(),/\/first\//);
// The public discovery files reuse the published selection and per-language indexing overrides.
const guidePlan=structuredClone(plan);
guidePlan.configuration.discovery={guideEnabled:true,description:'Public pages',socialImage:'https://live.example/default.jpg',crawlerRules:[{agent:'*',action:'Disallow',path:'/private-area/'}],links:[
 {section:'Study',label:'Program [EN]',path:'/program/'},{section:'Study',label:'برنامج',path:'/ar/program/'},
 {section:'Study',label:'Missing',path:'/not-a-record/'}]};
guidePlan.templates.find(page=>page.role==='program').layout.root.templatePolicy=seoLayout.root.templatePolicy;
const guideOptions={...options,prepared:{pointer,layout:guidePlan}};
const discovery=(path,method='GET')=>renderLiveLayoutPublication(db,'one',new Request('https://arbitrary.test'+path,{method}),guideOptions);
const guideResponse=await discovery('/llms.txt');
const robots=await (await discovery('/robots.txt')).text();
assert.match(robots,/Disallow: \/private-area\//);assert.doesNotMatch(robots,/arbitrary/);
assert.match(await (await discovery('/browse/')).text(),/property="og:image" content="https:\/\/live.example\/default.jpg"/);
assert.equal((await renderLiveLayoutPublication(db,'one',new Request('https://live.example/llms.txt'),options)).status,404);
assert.equal(guideResponse.status,200);assert.match(guideResponse.headers.get('Content-Type'),/text\/plain/);
const guideBody=await guideResponse.text();
assert.ok(guideBody.includes(new URL('/program/',configuration.site.origin).href));
assert.doesNotMatch(guideBody,/arbitrary|Missing|برنامج/);
assert.equal((await discovery('/llm.txt')).status,308);
for(const path of ['/llms.txt','/robots.txt','/sitemap.xml','/sitemap-v2-program-0.xml'])
 assert.equal(await (await discovery(path,'HEAD')).text(),'');
assert.equal((await discovery('/llms.txt','POST')).status,405);
assert.equal((await discovery('/sitemap.xml?x=1')).status,400);
const programShard=await (await discovery('/sitemap-v2-program-0.xml')).text();
assert.ok(programShard.includes(new URL('/program/',configuration.site.origin).href));
assert.doesNotMatch(programShard,/\/ar\/program\//);
const instShard=await (await discovery('/sitemap-v2-institution-0.xml')).text();
assert.match(instShard,/hreflang="ar"/);assert.match(instShard,/hreflang="en"/);
await db.exec("WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<20001) INSERT INTO programs(id,title,path,institution_id,country) SELECT i+50000,'capacity','/capacity-' || i || '/',1,22 FROM seq");
const sitemapIndex=await discovery('/sitemap.xml');assert.equal(sitemapIndex.status,200);
assert.match(await sitemapIndex.text(),/sitemap-v2-program-156\.xml/);
await db.exec("WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<128) INSERT INTO programs(id,title,path,institution_id,country) SELECT i+71000,'without eligible URL',CASE WHEN i%2=0 THEN NULL ELSE 'https://foreign.example/unpublished/' END,1,22 FROM seq");
const scopedIndex=await discovery('/sitemap.xml');
assert.equal(scopedIndex.status,200);
assert.doesNotMatch(await scopedIndex.text(),/sitemap-v2-program-157\.xml/,'records without public URLs do not advertise an empty shard');
assert.equal((await discovery('/sitemap-v2-program-157.xml')).status,404);
await db.exec('DELETE FROM programs WHERE id BETWEEN 71001 AND 71128');
const finalShard=await discovery('/sitemap-v2-program-156.xml');assert.equal(finalShard.status,200);
assert.match(await finalShard.text(),/capacity-20001\//);
await db.exec("DELETE FROM programs WHERE id BETWEEN 50001 AND 70001");
assert.equal((await discovery('/sitemap-v2-program-156.xml')).status,404);
await db.exec('INSERT INTO institutions(id,title,path,city_id,country) VALUES(2,?,?,1,22)',['New record','/new/']);
const listRequest=(componentId='live-list')=>new Request('https://live.example/browse/',{headers:{'X-Frontbase-List':encodeURIComponent(JSON.stringify({componentId,versionId:'default',page:1,pageSize:1,sortColumn:'title',direction:'asc',filters:[]}))}});
response=await renderLiveLayoutPublication(db,'one',listRequest(),options);
assert.equal(response.status,200);const currentList=await response.json();assert.equal(currentList.total,2);assert.equal(currentList.rows[0].title,'New record','pagination ignores obsolete source hash');
response=await renderLiveLayoutPublication(db,'one',listRequest('forged'),options);assert.equal(response.status,404,'only published elements may supply list reads');
assert.match((await render('/explore/?type=institution')).html,/New record/);
assert.match((await render('/new/')).html,/New record/,'new route without republish');
assert.equal((await queries['directory.institution.count'].execute({},{tenant:'one'}))[0].total,2);
assert.doesNotMatch((await render('/explore/?type=institution&q=New')).html,/Edited immediately/,'search current rows');
await db.exec('UPDATE institutions SET country=99 WHERE id=2');
assert.equal(await render('/new/'),null,'scope removal hides route');
await db.exec('DELETE FROM institutions WHERE id=1');
assert.equal(await render('/first/'),null,'deletion cannot fall back to saved content');
response=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/first/'),options);
assert.equal(response.status,404);
response=await renderLiveLayoutPublication(db,'one',new Request('https://live.example/explore/',{headers:{'X-Frontbase-List':'invalid'}}),options);
assert.equal(response.status,400);
assert.equal(await render('/program/'),null,'related scope/deletion enforced');
assert.deepEqual((await store.active()).pointer,pointer,'no republishing during mutations');
const arabic=await render('/explore/?type=institution','ar');
assert.match(arabic.html,/dir="rtl"/);
assert.match(arabic.html,/lang="ar"/);
const failing={...reader,resolveRoute:async()=>{throw Error('upstream unavailable');}};
await assert.rejects(()=>resolveLiveLayoutPage(plan,id,'one',db,new Request('https://live.example/first/'),failing),/upstream/,'no snapshot fallback');
console.log('live layout serving: real adapter edits, insert/delete/routes/SEO/search/scope, unchanged publication, tenant isolation and RTL PASS');
await db.close?.();
await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:100});
