// Local npm CMS image supplied by the operator. No pulls, host ports or real data.
// Run after workspace build. The current Node entry and browser payload are mounted
// on the installed Linux dependency layer so a registry is not needed.
import {execFileSync} from 'node:child_process'
import {mkdtemp,rm} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sqliteRunner} from '@frontbase/edge-infra'
import {fixture} from './offline-coverage.fixture.mjs'

const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:90000,windowsHide:true}).trim()
const image=process.argv[2]
assert.match(image,/^frontbase-npm-proof-[a-f0-9]+-cms:latest$/)
assert.match(docker('context','inspect','--format','{{.Endpoints.docker.Host}}'),/^(npipe:|unix:)/)
const base=docker('image','inspect','--format','{{.Id}}',image)
const app='/app/node_modules/@frontbase-framework/frontbase/app'
assert.equal(docker('image','inspect','--format','{{.Config.WorkingDir}}',base),app)
const dir=await mkdtemp(join(tmpdir(),'fb-p21-'))
const origin='http://127.0.0.1:8787'
const secret=randomUUID()+randomUUID()
const runner=sqliteRunner(pathToFileURL(join(dir,'app.db')).href)
const volume='fb-p21-'+randomUUID()
const bind=name=>['--mount','type=bind,source='+fileURLToPath(new URL('../../frontbase/dist/'+name,import.meta.url))+',target='+app.slice(0,-4)+'/'+name+',readonly']
const args=['--pull=never','--network=none','--cap-drop=ALL','--security-opt=no-new-privileges','--mount','type=volume,source='+volume+',target=/data']
let site,created=false
try{
    site=await fixture(dir,origin,{runner,secret})
    await site.store.updateDatasource('source',{config:{url:'file:/data/catalog.db'}},new Date().toISOString())
    const approved=await site.approvedRow()
    await runner.query('PRAGMA wal_checkpoint(TRUNCATE)')
    await site.data.query('PRAGMA wal_checkpoint(TRUNCATE)')
    const config=site.offlineLists
    site.close()
    runner.close()
    docker('volume','create',volume)
    created=true
    docker('run','--rm',...args,'--mount','type=bind,source='+dir+',target=/seed,readonly',
        '--entrypoint','node',base,'-e',`const fs=require('node:fs')
        for(const name of ['app.db','catalog.db']){
            fs.copyFileSync('/seed/'+name,'/data/'+name)
        }`)
    // Probe the actual HTTP host with the provider unreachable. In a separate
    // process supply a fixture at the backend's externalFetch boundary to
    // exercise successful bilingual projections on the same package and data.
    const inspect=`const url='${origin}'
        const {sqliteRunner}=await import('../edge-infra/dist/providers/runners.js')
        const api=module=>import('../backend/dist/api/'+module+'.js')
        const {renderLiveLayoutPublication}=await api('live-layout-serving')
        const {publishedLiveQuery}=await api('published-live-query')
        const {createApiApp}=await api('app')
        const {SyncStore}=await api('sync-store')
        const {createSecretCipher}=await import('../backend/dist/db/secret-cipher.js')
        const db=sqliteRunner('file:/data/app.db')
        const sessionSecret=process.env.SESSION_SECRET
        const cipher=await createSecretCipher(sessionSecret)
        const row=${JSON.stringify(approved)}
        const externalFetch=async(input,init)=>{
            const req=new Request(input,init)
            if(!req.url.startsWith('https://translations.example.test/')||!req.url.endsWith('/translation_read_batch'))throw Error('unexpected request')
            return Response.json((await req.json()).p_input.unitIds.includes(row.unitId)?[row]:[])
        }
        const host={syncFor:owner=>new SyncStore(db,owner,cipher),externalFetch,accountConfigFor:async()=>null}
        const offlineLists=process.env.FRONTBASE_OFFLINE_LISTS
        const app=await createApiApp({makeRunner:()=>db,sessionSecret,externalFetch,offlineLists})
        const render=(path,init)=>renderLiveLayoutPublication(db,'_root',new Request(url+path,init),
            {host,offlineLists,liveQuery:publishedLiveQuery(input=>app.fetch(input))})
        for(let i=0;i<60;i++){
            if(await fetch(url+'/health').then(r=>r.ok,()=>false))break
            await new Promise(r=>setTimeout(r,500))
        }
        const rows=[]
        for(const lang of ['en','ar']){
            const path=lang==='en'?'/explore/':'/ar/explore/'
            const direct=await fetch(url+path,{redirect:'manual'})
            const http=direct.status
            const live=await direct.text()
            if(lang==='ar'&&(live.includes('A campus')||live.includes('Excluded campus')||live.includes(row.snapshot.head.text)))throw Error('provider failure leaked data')
            if(lang==='en'&&(!live.includes('A campus')||live.includes('Excluded campus')))throw Error('unexpected HTTP projection')
            const httpGrant=live.includes('name="frontbase-records"')
            const page=await render(path)
            const html=await page.text()
            const meta=html.match(/name="frontbase-records" content="([^"]+)"/)
            const hint=meta&&JSON.parse(decodeURIComponent(meta[1]))
            let data
            if(hint){
                const g=hint.lists[0]
                const query={componentId:g.component,versionId:g.version,page:0,pageSize:2,
                    sortColumn:'id',direction:'asc',filters:[{column:'id',op:'in',value:['1','9']}]}
                const result=await render(path,{headers:{'X-Frontbase-Offline':'records-v1','X-Frontbase-List':encodeURIComponent(JSON.stringify(query)),
                    'X-Frontbase-Checkpoint':JSON.stringify({scope:null,revisions:[null,null]})}})
                data=await result.json()
            }
            rows.push({lang,http,httpGrant,status:page.status,html:html.match(/<html[^>]*>/)?.[0],visible:html.includes(lang==='en'?'A campus':row.snapshot.head.text),excluded:html.includes('Excluded campus'),
                grant:!!hint,scope:data?.checkpoint?.scope,ids:data?.records?.map(r=>r.id)})
        }
        db.close()
        console.log(JSON.stringify(rows))`
    const snapshots=[]
    for(const current of [false,true,false]){
        const id=docker('run','-d',...args,...(current?[...bind('app/dist/node.mjs'),...bind('app/console-dist'),...bind('backend/dist'),...bind('edge-core/dist'),...bind('edge-infra/dist')]:[]),
            '-e','APP_DB_URL=file:/data/app.db','-e','SESSION_SECRET='+secret,'-e','FRONTBASE_OFFLINE_LISTS='+config,
            '-e','PORT=8787','--entrypoint','node',base,'dist/node.mjs')
        assert.match(id,/^[a-f0-9]{64}$/)
        try{
            const rows=JSON.parse(docker('exec',id,'node','--input-type=module','-e',inspect))
            console.log(current?'current':'installed',rows)
            for(const row of rows){
                assert.equal(row.http,row.lang==='en'?200:503)
                assert.equal(row.httpGrant,current&&row.lang==='en')
                assert.equal(row.status,200)
                assert.ok(row.visible&&!row.excluded)
                assert.match(row.html,new RegExp('lang="'+row.lang+'"'))
                assert.match(row.html,row.lang==='ar'?/dir="rtl"/:/dir="ltr"/)
                if(current){
                    assert.deepEqual(row.ids,['1'])
                    assert.match(row.scope,/^[0-9a-f]{64}$/)
                }
            }
            if(current)assert.notEqual(rows[0].scope,rows[1].scope)
            snapshots.push(rows)
        }finally{docker('rm','-fv',id)}
    }
    assert.deepEqual(snapshots[0],snapshots[2])
    console.log('PASS offline package rollback over the same fixture volume',base)
}finally{
    if(created)docker('volume','rm',volume)
    globalThis.gc?.()
    await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:250})
}
