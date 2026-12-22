// After a workspace build. Usage: CHROME_CHANNEL=chrome node examples/cf-full/test/pglite-baseline.mjs 3
// Fresh disposable profiles, no remote endpoints. Timings are browser wall time in ms.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {chromium} from '@playwright/test'
import {fixture} from '../../../packages/backend/test/offline-coverage.fixture.mjs'

// Optional --asset-cache comparison enables HTTP caching only for database assets.
const assetCache=process.argv.includes('--asset-cache')
// Optional --rows=250 or --rows=2000, --pressure and --contend (a competing tab).
const count=Number(process.argv.find(v=>v.startsWith('--rows='))?.slice(7)??3)
assert.ok([3,250,2000].includes(count))
const pressure=process.argv.includes('--pressure')
const contend=process.argv.includes('--contend')
const runs=Number(process.argv[2]||3)
assert.ok(Number.isInteger(runs)&&runs>=1&&runs<=20)
const root=new URL('../../../packages/',import.meta.url)
// In a fresh isolated profile, change only the served list module for a paired control.
const reference=process.argv.includes('--reference')
    ?execFileSync('git',['show','b9486d9f:packages/frontagent/src/offline/list-store.js'],{cwd:root}):undefined
const base='/frontbase-admin/frontagent/'
const read=path=>readFile(new URL(path,root))
const {build}=createRequire(new URL('console/package.json',root))('esbuild')
// Synthetic device item. Exercise the actual encrypted store without a login or a sync endpoint.
const edit=(await build({bundle:true,write:false,format:'iife',platform:'browser',stdin:{
    resolveDir:fileURLToPath(new URL('frontagent/',root)),contents:`
    import {openDatabase} from './src/offline/database'
    import {encryptedCodec,OfflineStore} from './src/offline/client'
    window.checkDevice=async({bytes,scope,value,restore})=>{
        const key=await crypto.subtle.importKey('raw',Uint8Array.from(bytes),'AES-GCM',false,['encrypt','decrypt'])
        const start=performance.now()
        const db=await openDatabase(scope)
        const store=new OfflineStore(scope,db,encryptedCodec(key),()=>{throw Error('Unexpected exchange')})
        const ready=performance.now()
        if(!restore)await store.putLocal('sample',value)
        const written=performance.now()
        const saved=await store.getLocal('sample')
        return {open:ready-start,write:written-ready,read:performance.now()-written,saved}
    }`
}})).outputFiles[0].text
const dir=await mkdtemp(join(tmpdir(),'frontbase-p16-'))
let site,context,disconnected=false
const requests=[]
// Test-only marks in the loopback response. No changes to build output or stored data.
function instrument(path,body){
    if(reference&&path.endsWith('/list-store.js'))body=reference
    let js=body.toString().replaceAll('\r\n','\n')
    const marks=path.endsWith('/browser-storage.js')?[
        ['const worker = new Worker','worker'],['await db.exec(schema)','ready'],['return {','schema']
    ]:path.endsWith('/public-lists.js')?[
        ['if (!ready) await install()','install'],['storage ??= await import','installed']
    ]:[
        ['await verifySite(db,spec,knownSite)','scope'],["if(grant.coverage==='pinned')",'checked'],['await db.transaction','commit'],
        ['await tx.query','began'],['await tx.exec','upserted'],['changed()\n    return records.length','durable'],
        ['items=saved','readback'],['paint()\n            if(items.length)','paint']]
    if(contend&&path.endsWith('/list-store.js')){
        // Queue before COMMIT so a separate lock acquisition for readback must wait its turn.
        js=js.replace('await db.transaction',`if(performance.getEntriesByName('online').length)
            void navigator.locks.request('frontbase:public-lists',async()=>{
                performance.mark('contender')
                await new Promise(resolve=>setTimeout(resolve,17000))
                performance.mark('released')
            })
        await db.transaction`)
    }
    for(const [needle,name] of marks){
        assert.equal(js.split(needle).length,2,needle)
        js=js.replace(needle,'performance.mark("'+name+'");'+needle)
    }
    return Buffer.from(js.replace('}catch(error){\n            if(!root.isConnected', '}catch(error){ console.error(error);\n            if(!root.isConnected'))
}
const server=createServer(async(req,res)=>{
    try{
        // Chrome's service worker may bypass context.setOffline on a fresh launch.
        // Drop the connection. An HTTP error is intentionally never an offline fallback.
        if(disconnected)return req.socket.destroy()
        if(!site||req.headers.host!==new URL(origin).host||req.method!=='GET'){
            res.writeHead(503);return res.end()
        }
        const path=new URL(req.url,origin).pathname
        if(path==='/favicon.ico'||path==='/static/icon.png'){res.writeHead(204);return res.end()}
        const event={path,kind:req.headers['x-frontbase-offline']||'asset'}
        if(event.kind==='records-v1'){
            const {page,pageSize}=JSON.parse(decodeURIComponent(req.headers['x-frontbase-list']))
            Object.assign(event,{page,pageSize})
        }
        requests.push(event)
        const send=(type,body)=>{
            event.bytes=body.length
            const cache=assetCache&&path.startsWith(base+'offline-db/')?'public, max-age=3600':'no-cache'
            res.writeHead(200,{'Content-Type':type,'Cache-Control':cache,'Content-Length':body.length})
            res.end(body)
        }
        if(path==='/sw.js')return send('application/javascript',Buffer.from((await read('edge-core/dist/sw.js')).toString().replace(/^export /gm,'')+'\nattachServiceWorker(self)'))
        if(path==='/static/react/hydrate.js')return send('application/javascript',await read('hydrate/dist/hydrate.js'))
        if(path.startsWith(base)&&/^\/[\w./-]+$/.test(path)&&!path.includes('..')){
            const mime={js:'application/javascript',html:'text/html',wasm:'application/wasm',json:'application/json'}
            const file=await read('console/dist/frontagent/'+path.slice(base.length))
            return send(mime[path.split('.').pop()]||'application/octet-stream',/\/(public-lists|list-store|browser-storage)\.js$/.test(path)?instrument(path,file):file)
        }
        if(['/explore/','/ar/explore/'].includes(path)){
            const start=performance.now()
            const response=await site.render(new Request(origin+path,{headers:req.headers}))
            const body=Buffer.from(await response.arrayBuffer())
            Object.assign(event,{bytes:body.length,status:response.status,serverMs:performance.now()-start})
            res.writeHead(response.status,Object.fromEntries(response.headers))
            return res.end(body)
        }
        res.writeHead(404);res.end()
    }catch(e){console.error(e);res.writeHead(500);res.end()}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port

async function memory(cdp){
    const workers=(await cdp.send('Target.getTargets')).targetInfos.filter(t=>t.type==='worker'&&t.url.startsWith(origin+base+'offline-db/')&&t.url.endsWith('/db-worker.js'))
    assert.equal(workers.length,1,'expected one public database worker')
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:workers[0].targetId})
    try{
        const heap=await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>reject(Error('worker memory timeout')),5000)
            function receive(e){
                if(e.sessionId!==sessionId)return
                const reply=JSON.parse(e.message)
                if(reply.id!==1)return
                cdp.off('Target.receivedMessageFromTarget',receive)
                clearTimeout(timer)
                resolve(reply.result)
            }
            cdp.on('Target.receivedMessageFromTarget',receive)
            cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id:1,method:'Runtime.getHeapUsage'})}).catch(reject)
        })
        return {heap:heap.usedSize,backing:heap.backingStorageSize}
    }finally{await cdp.send('Target.detachFromTarget',{sessionId})}
}
async function storage(cdp){
    const {usageBreakdown}=await cdp.send('Storage.getUsageAndQuota',{origin})
    return Object.fromEntries(usageBreakdown.filter(t=>t.usage).map(t=>[t.storageType,t.usage]))
}
// Also set navigator.onLine explicitly through Chrome. A dropped socket alone
// simulates an unreachable host but does not exercise the browser online event.
const connectivity=(cdp,online)=>cdp.send('Network.overrideNetworkState',{
    offline:!online,latency:0,downloadThroughput:-1,uploadThroughput:-1
})
async function launch(profile,lang){
    context=await chromium.launchPersistentContext(profile,{channel:process.env.CHROME_CHANNEL||undefined,headless:true,
        // Routing disables the HTTP cache. Use a dead proxy for non-loopback traffic in the control.
        ...(assetCache?{proxy:{server:'http://127.0.0.1:1',bypass:'127.0.0.1'}}:{}),
        locale:lang==='ar'?'ar-KW':'en-US',viewport:{width:390,height:680}})
    if(!assetCache)await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
    const tab=context.pages()[0]??await context.newPage()
    tab.on('pageerror',e=>console.error(e.message))
    tab.on('console',msg=>{if(msg.type()==='error')console.error(msg.text())})
    tab.setDefaultTimeout(45000)
    await tab.addInitScript(count=>{
        new MutationObserver(()=>{
            if(!performance.getEntriesByName('saved').length&&document.querySelector('a[data-saved-count="'+count+'"]'))performance.mark('saved')
            if(document.querySelectorAll('article li').length===count){
                const name=performance.getEntriesByName('online').length?'updated':'rows'
                if(!performance.getEntriesByName(name).length)performance.mark(name)
            }
        }).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-saved-count']})
    },count)
    const cdp=await context.newCDPSession(tab)
    await context.setOffline(disconnected)
    if(disconnected)await connectivity(cdp,false)
    return [tab,cdp]
}
const marks=tab=>tab.evaluate(()=>Object.fromEntries(performance.getEntriesByType('mark').map(m=>[m.name,m.startTime])))
async function cycle(lang,run){
    const profile=join(dir,lang+run)
    const arabic=lang==='ar'
    const path=arabic?'/ar/explore/':'/explore/'
    const title=arabic?'الجامعة الأولى':'A campus'
    const next=arabic?'الجامعة المعدلة':'A updated'
    const device={scope:randomBytes(32).toString('hex'),bytes:[...randomBytes(32)],value:title.repeat(80)}
    const result={lang,run,assetCache,count,pressure,contend,reference:!!reference}
    disconnected=false
    await site.data.exec("UPDATE institutions SET title='A campus' WHERE id=1")
    let [tab,cdp]=await launch(profile,lang)
    result.chrome=(await cdp.send('Browser.getVersion')).product
    requests.length=0
    await tab.goto(origin+path)
    try{await tab.locator('a[data-saved-count="'+count+'"]').waitFor({state:'attached',timeout:45000})}
    catch(error){console.error(await marks(tab),requests.map(r=>r.path),await tab.locator('body').innerText());throw error}
    result.cold=await marks(tab)
    assert.ok(result.cold.saved>result.cold.commit&&result.cold.ready>result.cold.worker)
    result.coldRequests=requests.splice(0)
    const assets=result.coldRequests.filter(r=>r.path.startsWith(base+'offline-db/')).map(r=>r.path)
    assert.ok(assets.some(p=>p.endsWith('/pglite.wasm'))&&assets.some(p=>p.endsWith('/pglite.data')))
    assert.deepEqual(assets,[...new Set(assets)],'each database asset must be transferred just once')
    result.coldMemory=await memory(cdp)
    result.coldStorage=await storage(cdp)
    console.error(lang,run,'cold',result.cold)
    async function local(restore){
        await tab.addScriptTag({content:edit})
        const {saved,...durations}=await tab.evaluate(p=>window.checkDevice(p),{...device,restore})
        assert.equal(saved,device.value)
        return durations
    }
    result.edit=await local(false)
    await context.close()
    disconnected=true
    ;[tab,cdp]=await launch(profile,lang)
    const viewer=origin+base+'records.html#'+lang
    const response=await tab.goto(viewer)
    assert.ok(response.fromServiceWorker()&&response.ok())
    await tab.getByText(title,{exact:true}).waitFor()
    assert.equal(await tab.locator('html').getAttribute('dir'),arabic?'rtl':'ltr')
    assert.equal(await tab.locator('li').count(),count)
    result.restart=await marks(tab)
    assert.ok(result.restart.rows>result.restart.ready)
    assert.equal(await tab.evaluate(()=>navigator.onLine),false)
    assert.ok(!result.restart.scope,'no refresh while offline')
    result.restartMemory=await memory(cdp)
    result.restartStorage=await storage(cdp)
    result.search=await tab.evaluate(({title,count})=>{
        const input=document.querySelector('input')
        const start=performance.now()
        for(let i=0;i<25;i++){
            for(const q of [title,'']){
                input.value=q
                input.dispatchEvent(new Event('input'))
                if(document.querySelectorAll('li').length!==(q?1:count))throw Error('Search mismatch')
            }
        }
        return (performance.now()-start)/50
    },{title,count})
    if(pressure){
        await tab.evaluate(()=>{window.loadBuffer=new Uint8Array(48*1024*1024).fill(53)})
        result.pageBacking=(await cdp.send('Runtime.getHeapUsage')).backingStorageSize
        await cdp.send('Memory.simulatePressureNotification',{level:'critical'})
    }
    result.recoverEdit=await local(true)
    console.error(lang,run,'restart',result.restart)
    await site.data.exec("UPDATE institutions SET title='A updated' WHERE id=1")
    requests.length=0
    disconnected=false
    await tab.evaluate(()=>{
        window.addEventListener('online',()=>performance.mark('online'),{capture:true,once:true})
    })
    await context.setOffline(false)
    await connectivity(cdp,true)
    try{await tab.getByText(next,{exact:true}).waitFor({timeout:16000})}
    catch(error){console.error(await marks(tab),requests.slice(-2),await tab.evaluate(async()=>[navigator.onLine,document.body.innerText.slice(0,120),await navigator.locks.query()]));throw error}
    assert.equal(await tab.locator('li').count(),count)
    if(pressure)assert.equal(await tab.evaluate(()=>window.loadBuffer.at(-1)),53)
    result.refresh=await marks(tab)
    assert.ok(result.refresh.updated>result.refresh.online)
    if(contend){
        await tab.waitForFunction(()=>performance.getEntriesByName('contender').length>0)
        assert.ok(result.refresh.readback>result.refresh.durable)
        assert.ok(result.refresh.readback<=(await marks(tab)).contender,'readback must precede the competing lock')
    }
    result.refreshRequests=requests.splice(0)
    // Count stored bodies after all timed operations. Chrome's origin quota also
    // includes internal metadata and code caches outside these response bodies.
    result.shell=await tab.evaluate(async()=>{
        const paths=[],sizes=[]
        for(const key of await caches.keys()){
            const cache=await caches.open(key)
            for(const request of await cache.keys()){
                const path=new URL(request.url).pathname
                if(!path.includes('/offline-db/'))continue
                paths.push(path)
                sizes.push((await (await cache.match(request)).arrayBuffer()).byteLength)
            }
        }
        return {paths:paths.sort(),bytes:sizes.reduce((a,b)=>a+b,0)}
    })
    // The mutable tracker initiates installation and is intentionally network-only.
    const installed=assets.filter(path=>path!==base+'offline-db/public-lists.js')
    assert.deepEqual(result.shell.paths,installed.sort())
    assert.equal(result.shell.bytes,result.coldRequests.filter(e=>installed.includes(e.path)).reduce((n,e)=>n+e.bytes,0))
    for(const events of [result.coldRequests,result.refreshRequests]){
        const [scope,...pages]=events.filter(e=>e.kind.startsWith('records-'))
        assert.deepEqual([scope.kind,scope.status],['records-scope-v1',204])
        const size=pages[0].pageSize
        assert.equal(pages.length,Math.ceil(count/size))
        pages.forEach((p,i)=>assert.deepEqual([p.kind,p.status,p.page,p.pageSize],['records-v1',200,i,size]))
    }
    await context.close()
    console.log(JSON.stringify(result))
}
try{
    site=await fixture(dir,origin)
    site.replace('baseline',['title'],count>3?count:undefined)
    if(count>3)await site.data.exec(`WITH RECURSIVE rows(n) AS
        (SELECT 10 UNION ALL SELECT n+1 FROM rows WHERE n<?)
        INSERT INTO institutions(id,title,path,country)
        SELECT n,printf('Campus %04d · جامعة · International School of Arts and Sciences',n),'/campus-'||n||'/',22 FROM rows`,[count+6])
    for(let run=1;run<=runs;run++)for(const lang of run%2?['en','ar']:['ar','en'])await cycle(lang,run)
}finally{
    await context?.close()
    server.close()
    site?.close()
    await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:250})
}
