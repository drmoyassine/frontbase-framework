// Run from the candidate checkout with a built previous checkout as the argument.
// The only store used is a disposable in-memory SQLite database.
import {strict as assert} from 'node:assert'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
assert(process.argv[2], 'Specify the previous built checkout')
const pkg=(file,base='.')=>import(pathToFileURL(resolve(base,'packages',file)))
const {createApiApp}=await pkg('backend/dist/api/app.js')
const {sqliteRunner}=await pkg('edge-infra/dist/index.js')
const {migrateUp}=await pkg('backend/dist/db/migrations.js')
const {emptyDirectoryConfiguration}=await pkg('edge-core/dist/directory/configuration.js')
const previous=await pkg('backend/dist/api/live-layout-publication.js',process.argv[2])
const candidate=await pkg('backend/dist/api/live-layout-publication.js')
const db=sqliteRunner(':memory:')
await migrateUp(db)
const now='2026-12-21T01:00:00.000Z'
const make=tenant=>createApiApp({
  makeRunner:async()=>db,resolvePrincipal:async()=>({user:{id:'owner',role:'owner'},tenant}),
  sessionSecret:'frontbase-isolated-test-only',externalFetch:async()=>{throw Error('not connected')},
  now:()=>now,includeApiRoot:true
})
const one=await make('one'),two=await make('two')
async function call(app,path,body,status=200) {
 const form=body instanceof FormData
 const response=await app.fetch(new Request('http://api.local/api/'+path,{
   method:!body?'GET':form?'POST':'PUT',
   headers:body&&!form?{'content-type':'application/json'}:{},body:form?body:JSON.stringify(body)
 }))
 assert.equal(response.status,status,path+' '+response.status)
 return response.json()
}
await call(one,'agent/settings',{general:{max_tokens:777},system:{}})
assert.equal((await call(one,'agent/settings')).settings.general.max_tokens,777)
assert.notEqual((await call(two,'agent/settings')).settings.general.max_tokens,777)
const before=await call(one,'settings/redis/')
const saved=await call(one,'settings/redis/',{redis_url:'https://example.invalid',redis_token:'fixture',redis_type:'upstash',redis_enabled:true,cache_ttl_data:300,cache_ttl_count:300})
assert.equal(saved.redis_token,null)
assert.deepEqual(await call(one,'settings/redis/'),before)
assert.equal(before.redis_token,null)
const upload=async(name,status)=>{
 const data=new FormData()
 data.append('file',new Blob(['x'],{type:'image/png'}),name)
 return call(one,'project/assets/upload/',data,status)
}
const result=await upload('logo.png',200)
assert.equal(result.success,true)
const key='project_asset:'+result.publicUrl.split('/').pop()
const assets=tenant=>db.query('SELECT key,value FROM settings WHERE tenant_slug=? AND key LIKE ? ORDER BY key',[tenant,'project_asset:%'])
const rows=await assets('one')
assert.deepEqual(rows.map(r=>r.key),[key,key+'#0'])
assert.equal(JSON.parse(rows[1].value).data_b64,'eA==')
assert.deepEqual(await assets('two'),[])
await upload('refused.txt',400)
assert.deepEqual(await assets('one'),rows)
console.log('settings, compatibility defaults, tenant-scoped asset storage and denial passed')
const configuration=emptyDirectoryConfiguration()
configuration.site={name:'Live site',origin:'https://live.example',locale:'en'}
configuration.datasourceId='source'
for(const [role,table] of [['city','cities'],['institution','institutions'],['program','programs']]){
 const mapping=configuration.collections[role]
 mapping.table=table
 mapping.scope={field:'country',value:22}
 Object.assign(mapping.fields,{id:'id',title:'title',...(role==='city'?{}:{originalPath:'path'})})
}
configuration.collections.institution.fields.cityId='city_id'
configuration.collections.program.fields.institutionId='institution_id'
const page={pageId:'00000000-0000-4000-8000-000000000009',originalPath:'/browse/',title:'Browse',description:'',layout:{root:{},content:[{id:'heading',type:'Heading',props:{text:'عنوان'}}]}}
const plan={schemaVersion:3,runtimeVersion:'live-layout-v1',configuration,templates:[],staticPages:[page],locales:['en','ar']}
const orig=new previous.LiveLayoutPublicationStore(db,'one')
const next=new candidate.LiveLayoutPublicationStore(db,'one')
const a=await orig.prepare(plan,now)
const p1=await orig.publish(a,null,now)
assert(p1)
assert.deepEqual((await next.active()).pointer,p1)
const b=await next.prepare(plan,now)
assert.notEqual(a,b)
const p2=await next.publish(b,p1,now)
assert(p2)
const active=await next.activeForServing()
assert.equal((await active.loadLayout(active.layout.staticPages[0])).requestPlan.version,1)
assert.equal(await next.publish(a,p1,now),null)
assert.deepEqual((await next.active()).pointer,p2)
const oldRead=await orig.activeForServing()
await assert.rejects(oldRead.loadLayout(oldRead.layout.staticPages[0]))
const restored=await next.publish(a,p2,now)
assert(restored)
const after=await new previous.LiveLayoutPublicationStore(db,'one').active()
assert.deepEqual(after.pointer,restored)
assert.equal(after.layout.staticPages[0].layout.content[0].props.text,'عنوان')
console.log('both readers, stale guard, required pointer-first rollback and Arabic text passed')
