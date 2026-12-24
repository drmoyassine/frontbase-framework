import {translationUnitId,messageSourceFingerprint} from '@frontbase/edge-core/localization'
import {displayTranslationUnit} from '../dist/api/live-translation-identities.js'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {sqliteRunner} from '@frontbase/edge-infra'
import {createVersionedExploreDraft,emptyDirectoryConfiguration} from '@frontbase/edge-core/directory/configuration'
import {LiveLayoutPublicationStore,liveLayoutPublicationSchema} from '../dist/api/live-layout-publication.js'
import {renderLiveLayoutPublication} from '../dist/api/live-layout-serving.js'
import {publishedLiveQuery} from '../dist/api/published-live-query.js'
import {createApiApp} from '../dist/api/app.js'
import {migrateUp} from '../dist/db/migrations.js'
import {createSecretCipher} from '../dist/db/secret-cipher.js'
import {SyncStore} from '../dist/api/sync-store.js'

// Use an isolated principal and a local translation provider fixture. Never expose this fixture beyond loopback.
export async function fixture(dir,origin,{tenant='_root',projectId='proof-project',runner,secret=crypto.randomUUID()}={}){
    const session=crypto.randomUUID()
    const db=runner??sqliteRunner(':memory:'), url=pathToFileURL(join(dir,'catalog.db')).href
    const data=sqliteRunner(url)
    await migrateUp(db)
    const now=new Date().toISOString()
    if(tenant!=='_root')await db.exec('INSERT INTO tenants (slug,name,created_at) VALUES (?,?,?)',[tenant,tenant,now])
    const cipher=await createSecretCipher(secret),store=new SyncStore(db,tenant,cipher)
    await store.createDatasource({name:'Campuses',kind:'sqlite',config:{url}},'source',now)
    await data.exec('CREATE TABLE institutions(id INTEGER PRIMARY KEY,title TEXT,path TEXT,country INTEGER)')
    await data.exec('CREATE TABLE programs(id INTEGER PRIMARY KEY,title TEXT,path TEXT,institution_id INTEGER,country INTEGER)')
    await data.exec('CREATE TABLE cities(id INTEGER PRIMARY KEY,title TEXT,country INTEGER)')
    for(const [id,title] of [[1,'A campus'],[2,'B campus'],[3,'C campus'],[9,'Excluded campus']]){
        await data.exec('INSERT INTO institutions VALUES(?,?,?,22)',[id,title,'/campus-'+id+'/'])
    }
    const configuration=emptyDirectoryConfiguration()
    configuration.site={name:'Local',origin:'https://live.example',locale:'en'}
    configuration.datasourceId='source'
    configuration.directoryViewProjection={logoReplacements:[]}
    configuration.detailViews={institution:'campuses',program:'courses'}
    for(const [role,table] of [['institution','institutions'],['program','programs'],['city','cities']]){
        const mapping=configuration.collections[role]
        mapping.table=table
        mapping.scope={field:'country',value:22}
        Object.assign(mapping.fields,{id:'id',title:'title',...(role==='city'?{}:{originalPath:'path'})})
        if(role==='city')continue
        await store.createView({name:table,datasource_id:'source',target_table:table,
            filters:[{field:'id',operator:'neq',value:9}]},configuration.detailViews[role],now)
    }
    await data.exec('ALTER TABLE institutions ADD COLUMN city_id INTEGER DEFAULT 1')
    await data.exec("INSERT INTO cities VALUES(1,'City',22)")
    configuration.collections.institution.fields.cityId='city_id'
    configuration.collections.program.fields.institutionId='institution_id'
    const block=(id,queryId)=>({id,type:queryId.endsWith('.list')?'Repeater':'Container',
        props:{directoryQuery:{version:1,queryId,params:queryId.endsWith('.detail')?{path:'/sample/'}:{}}},
        children:[{id:id+'title',type:'Heading',props:{recordBindings:{text:'title'}}}]})
    const templates=['directory','institution','program'].map((role,i)=>({
        pageId:'00000000-0000-4000-8000-00000000000'+i,role,title:role,description:'',
        layout:{root:{siteConfiguration:{version:1,role}},content:[block(role,role==='directory'?'directory.institution.list':'directory.'+role+'.detail')]}
    }))
    templates[0].layout.content.push(block('program-list','directory.program.list'))
    templates[0].layout=createVersionedExploreDraft(templates[0].layout,configuration.browsing)
    const list=templates[0].layout.content.find(n=>n.type==='Repeater')
    Object.assign(list.props.binding,{dataSourceId:'source',viewId:'campuses',tableName:'institutions'})
    Object.assign(list.versions[0].overrides.props.binding,{dataSourceId:'source',viewId:'courses',tableName:'programs'})
    const publication=new LiveLayoutPublicationStore(db,tenant)
    const plan=liveLayoutPublicationSchema.parse({schemaVersion:3,runtimeVersion:'live-layout-v1',configuration,templates,staticPages:[],locales:['en','ar']})
    const hash=await publication.prepare(plan,now)
    assert.ok(await publication.publish(hash,null,now))
    const offlineLists=JSON.stringify({origin,deployment:'fixture',lists:[...['/explore/','/ar/explore/'].map(path=>({
        path,component:list.id,source:'source',table:'institutions',view:'campuses',fields:['title'],allowPin:true
    })),{path:'/reference/',source:'remote',table:'institutions',fields:['title'],component:'test-default'},
        {path:'/local/',source:'remote',table:'institutions',schema:'public',fields:['title'],component:'test-explicit'}]})
    await store.createDatasource({name:'Reference',kind:'supabase',config:{url:'https://reference.example.test',serviceKey:'fixture'}},'remote',now)
    await store.createView({name:'Reference',datasource_id:'remote',target_table:'institutions'},'reference',now)
    let approval
    const scope={tenantId:tenant,projectId},contextFingerprint='a'.repeat(64)
    await store.createDatasource({name:'Languages',kind:'supabase',config:{url:'https://translations.example.test',serviceKey:'fixture'}},'translations',now)
    await db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?)',[tenant,'translation_storage:v1',JSON.stringify({
        revision:1,projectId:scope.projectId,configuration:{version:1,datasourceId:'translations',endpoint:'postgrest',namespace:'translations'}
    }),now])
    async function approvedRow(){
        const title=(await data.query('SELECT title FROM institutions WHERE id=1'))[0].title
        const unit=displayTranslationUnit({fieldKey:'title',text:title,
            record:{connectionId:'frontbase:publication',collection:'institutions',key:[{column:'id',value:1}]}},scope,templates[0].pageId,'en')
        const unitId=await translationUnitId(scope,unit.resource), fingerprint=await messageSourceFingerprint(unit)
        return {unitId,snapshot:{version:2,
            source:{unit:{scope},sourceVersion:1,fingerprint,contextFingerprint},
            head:{scope,unitId,locale:'ar',sourceVersion:1,sourceFingerprint:fingerprint,contextFingerprint,text:approval??(title==='A campus'?'الجامعة الأولى':'الجامعة المعدلة')}
        }}
    }
    const externalFetch=async(input,init)=>{
        const request=new Request(input,init)
        assert.equal(new URL(request.url).hostname,'translations.example.test')
        assert.ok(request.url.endsWith('/translation_read_batch'))
        const {p_input}=await request.json()
        const row=await approvedRow()
        return Response.json(p_input.unitIds.includes(row.unitId)?[row]:[])
    }
    const app=await createApiApp({makeRunner:()=>db,sessionSecret:secret,externalFetch,offlineLists,
        resolvePrincipal:async req=>({tenant:req.headers.get('tenant')||tenant,user:req.headers.get('authorization')===session?
            {id:'operator',role:req.headers.get('role')||'owner'}:null})})
    const host={syncFor:owner=>new SyncStore(db,owner,cipher),externalFetch,accountConfigFor:async()=>null}
    const options={host,offlineLists,liveQuery:publishedLiveQuery(input=>app.fetch(input))}
    const render=req=>renderLiveLayoutPublication(db,tenant,req,options)
    const endpoint=origin+'/api/sync/offline-coverage/?source=source&table=institutions'
    const call=(extra='',body,headers={})=>app.request(endpoint+extra,{headers:{authorization:session,'content-type':'application/json',...headers},
        ...(body&&{method:'PUT',body:JSON.stringify(body)})})
    assert.equal((await call('',null,{authorization:''})).status,401)
    assert.equal((await call('',null,{role:'viewer'})).status,403)
    assert.equal((await call('',null,{tenant:'two'})).status,404)
    assert.equal((await call('&view=courses')).status,404)
    const policy=await call('&view=campuses')
    assert.equal(policy.status,200,await policy.clone().text())
    assert.equal((await policy.json()).rules.length,2)
    assert.equal((await call('',{mode:'pinned',revision:0,fields:['country']})).status,422)
    assert.equal((await call('',{mode:'viewed',revision:0})).status,200)
    assert.equal((await call('',{mode:'pinned',revision:0})).status,409)
    const remote=origin+'/api/sync/offline-coverage/?source=remote&table=institutions&view=reference'
    const settings=async(schema,mode)=>app.request(remote+'&schema='+schema,{headers:{authorization:session,'content-type':'application/json'},
        ...(mode&&{method:'PUT',body:JSON.stringify({mode,revision:1})})})
    assert.equal((await settings('private')).status,404)
    const aliases=await (await settings('public')).json()
    assert.equal(aliases.rules.length,2)
    assert.equal(aliases.canPin,false)
    assert.equal((await settings('public','pinned')).status,403)
    const turnedOff=await (await settings('public','off')).json()
    assert.deepEqual(turnedOff.rules.map(r=>r.coverage),['off','off'])
    assert.equal((await (await call()).json()).mode,'viewed')
    console.log('PASS default and explicit schema scope, pin limit and source isolation')
    for(const prefix of ['','/ar']){
        const url=origin+prefix+'/explore/'
        const check=headers=>render(new Request(url,{headers:{'X-Frontbase-Offline':'records-scope-v1',...headers}}))
        const probe=await check({})
        assert.equal(probe.status,204)
        assert.match(probe.headers.get('X-Frontbase-Offline-Site'),/^[a-f0-9]{64}$/)
        assert.equal((await check({Cookie:'user=example'})).status,403)
        assert.equal((await check({'X-Frontbase-List':'ignored'})).status,403)
        const response=await render(new Request(origin+prefix+'/explore/'))
        const html=await response.text()
        assert.equal(response.status,200,html.slice(0,200))
        assert.match(html,/name="frontbase-records"/)
        assert.match(html,/data-react-component="Repeater"/)
        if(prefix)assert.ok(html.includes('الجامعة الأولى'),'Arabic title')
        assert.ok(!html.includes('Excluded campus'))
    }
    console.log('PASS permission checks, scoped settings, revision conflicts and live publication')
    function replace(deployment,fields,maxRows,coverage='pinned',maxAgeMinutes){
        const config=JSON.parse(offlineLists)
        config.deployment=deployment
        for(const rule of config.lists.filter(r=>r.source==='source')){
            rule.fields=fields
            if(maxRows!==undefined)rule.maxRows=maxRows
            if(maxAgeMinutes!==undefined)rule.maxAgeMinutes=maxAgeMinutes
            rule.coverage=coverage
        }
        options.offlineLists=JSON.stringify(config)
    }
    return {app,session,render,data,replace,publication,plan,hash,store,offlineLists,approvedRow,
        ordinary:req=>renderLiveLayoutPublication(db,tenant,req,{...options,offlineLists:undefined}),
        approve:value=>{approval=value},
        filter:filters=>store.updateView('campuses',{filters},new Date().toISOString()),close(){if(!runner)db.close();data.close()}}
}
