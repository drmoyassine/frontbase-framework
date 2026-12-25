// Local-only integration. Build the workspace first. No accounts or production URLs.
import {chromium,firefox,webkit} from '@playwright/test'
import {createServer as createHttps} from 'node:https'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from '../../../packages/backend/test/offline-coverage.fixture.mjs'

const dir=await mkdtemp(join(tmpdir(),'fb-checkpoint-'))
const read=path=>readFile(new URL('../../../packages/'+path,import.meta.url))
const base='/frontbase-admin/frontagent/'
const paths=['/explore/','/ar/explore/']
const flag='X-Frontbase-Checkpoint'
const calls=[]
let host,active,context,first,other,origin,offline=false,modulePath,ordinary=false
const engine=process.env.P21_ENGINE??'chromium'
const driver={chromium,firefox,webkit,chrome:chromium,msedge:chromium}[engine]
assert.ok(driver,'Unknown browser')
const tls=driver===webkit
async function loopback(){
    if(!tls)return createServer()
    const key=join(dir,'localhost.key'),cert=join(dir,'localhost.crt')
    const openssl=process.env.OPENSSL??(process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl')
    execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN=localhost',
        '-addext','subjectAltName=IP:127.0.0.1','-days','1','-keyout',key,'-out',cert],{stdio:'ignore'})
    return createHttps({key:await readFile(key),cert:await readFile(cert)})
}
const server=await loopback()
server.on('request',async(req,res)=>{
    try{
        if(offline)return req.socket.destroy()
        if(req.method!=='GET'||req.headers.host!==new URL(origin).host){res.writeHead(403);return res.end()}
        const path=new URL(req.url,origin).pathname
        const send=(mime,file)=>{res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'});res.end(file)}
        if(path==='/sw.js')return send('application/javascript',(await read('edge-core/dist/sw.js')).toString().replace(/^export /gm,'')+'\nattachServiceWorker(self)')
        if(path==='/static/react/hydrate.js')return send('application/javascript',await read('hydrate/dist/hydrate.js'))
        if(path.startsWith(base)&&/^\/[\w./-]+$/.test(path)&&!path.includes('..')){
            const types={html:'text/html',js:'application/javascript',wasm:'application/wasm',json:'application/json'}
            let file=await read('console/dist/frontagent/'+path.slice(base.length))
            if(path.endsWith('/list-store.js')){
                modulePath=path
                // Faults after the real UPSERT but before COMMIT, in this fixture only.
                const mark="await tx.exec('DELETE FROM public_lists"
                const source=file.toString()
                assert.equal(source.split(mark).length,2)
                file=source.replace(mark,`if(window.fault==='interrupt'){
                    window.staged=true
                    await new Promise(()=>{})
                }
                if(window.fault==='quota')throw new DOMException('Device full','QuotaExceededError')
                `+mark)
            }
            return send(types[path.split('.').pop()]??'application/octet-stream',file)
        }
        if(!paths.includes(path)){res.writeHead(404);return res.end()}
        const response=await (ordinary?active.ordinary:active.render)(new Request(origin+req.url,{headers:req.headers}))
        let body=Buffer.from(await response.arrayBuffer())
        // Set geometry before the first visibility observation in every engine.
        if(!ordinary&&paths.includes(req.url)&&!req.headers['x-frontbase-offline']){
            body=Buffer.from(body.toString().replace('</head>','<style>[data-fb-record-key]>* {display:block!important;min-height:950px!important;grid-column:1/-1!important;width:100%!important} [data-react-component=Repeater]{display:block!important} [data-fb-record-key]:first-child{display:contents}</style></head>'))
            response.headers.delete('content-length')
        }
        if(req.headers['x-frontbase-offline']){
            const prior=req.headers[flag.toLowerCase()]
            const result=response.ok&&body.length?JSON.parse(body):{}
            calls.push({path,status:response.status,bytes:body.length,prior:prior&&JSON.parse(prior),
                requested:req.headers['x-frontbase-list']&&JSON.parse(decodeURIComponent(req.headers['x-frontbase-list'])).filters[0].value,
                ids:prior?(result.records??[]).map(row=>row.id):undefined})
        }
        res.writeHead(response.status,Object.fromEntries(response.headers))
        res.end(body)
    }catch(e){console.error(e);res.writeHead(500);res.end()}
})
const hint=html=>JSON.parse(decodeURIComponent(html.match(/name="frontbase-records" content="([^"]+)"/)[1]))
const nil=n=>({scope:null,revisions:Array(n).fill(null)})
const specs=[]
async function protocol(){
    const controls=origin+'/api/sync/offline-coverage/?source=source&table=institutions'
    for(const [site,peer] of [[first,other],[other,first]]){
        const access=authorization=>site.app.request(controls,{headers:{authorization}})
        assert.equal((await access(site.session)).status,200)
        assert.equal((await access(peer.session)).status,401)
    }
    let english
    for(const path of paths){
        const page=await first.render(new Request(origin+path))
        const {publication,locale,lists:[grant]}=hint(await page.text())
        specs.push({publication,locale,grant})
        const ids=['3','1','9']
        const input={componentId:grant.component,versionId:grant.version,page:0,pageSize:ids.length,
            sortColumn:'id',direction:'asc',filters:[{column:'id',op:'in',value:ids}]}
        const query=(site,prior,extra={})=>site.render(new Request(origin+path,{headers:{
            'X-Frontbase-Offline':'records-v1','X-Frontbase-List':encodeURIComponent(JSON.stringify(input)),
            ...(prior&&{[flag]:JSON.stringify(prior)}),...extra}}))
        const legacy=await (await query(first)).json()
        assert.equal(legacy.checkpoint,undefined)
        const fresh=await query(first,nil(3))
        assert.equal(fresh.status,200)
        assert.equal(fresh.headers.get('cache-control'),'no-store')
        const {records,checkpoint}=await fresh.json()
        assert.deepEqual(records,legacy.records)
        assert.deepEqual(records.map(r=>r.id),['1','3'])
        assert.equal(checkpoint.revisions[2],null)
        // ID 9 is excluded. Return its explicit tombstone even on a repeat.
        const same=await (await query(first,checkpoint)).json()
        assert.deepEqual(same.records,[])
        assert.deepEqual(same.checkpoint,checkpoint)
        const swapped=await (await query(first,{scope:checkpoint.scope,revisions:[...checkpoint.revisions].reverse()})).json()
        assert.deepEqual(swapped.records.map(row=>row.id),['3'])
        assert.equal((await query(other,checkpoint)).status,409)
        assert.equal((await query(first,nil(2))).status,409)
        assert.equal((await query(first,{...checkpoint,extra:1})).status,409)
        for(const extra of [{Cookie:'session=1'},{Authorization:first.session},{'X-Project-Id':'other'}])
            assert.equal((await query(first,checkpoint,extra)).status,403)
        if(english)assert.equal((await query(first,english)).status,409)
        else english=checkpoint
        const allPresent={...input,pageSize:2,filters:[{column:'id',op:'in',value:['3','1']}]}
        const headers={'X-Frontbase-List':encodeURIComponent(JSON.stringify(allPresent))}
        const prior={scope:checkpoint.scope,revisions:checkpoint.revisions.slice(0,2)}
        const full=await query(first,null,headers)
        const delta=await query(first,prior,headers)
        assert.equal(delta.status,204)
        assert.equal(delta.headers.get(flag),prior.scope)
        assert.equal((await delta.arrayBuffer()).byteLength,0)
        assert.equal((await query(first,prior,{...headers,Authorization:first.session})).status,403)
        console.log(locale,'legacy body bytes',(await full.arrayBuffer()).byteLength,'unchanged header bytes',JSON.stringify(prior).length)
        console.log('PASS',locale,'anonymous scope, cross-tenant, account, locale, malformed and reordered ID checks')
    }
}
async function browser(){
    let tab,cdp
    const connectivity=async disconnected=>{
        offline=disconnected
        if(driver!==chromium){
            // Firefox automation can reject navigation before the worker sees
            // it. Drop every HTTP socket at the origin and signal connectivity
            // separately. A cold viewer still has to load entirely from disk.
            if(disconnected)await context.addInitScript(()=>{
                Object.defineProperty(navigator,'onLine',{configurable:true,value:false})
            })
            else if(tab.url().startsWith(origin+'/'))await tab.evaluate(()=>{
                if(!navigator.onLine){
                    delete navigator.onLine
                    window.dispatchEvent(new Event('online'))
                }
            })
            return
        }
        await context.setOffline(disconnected)
        if(cdp)await cdp.send('Network.overrideNetworkState',{offline:disconnected,latency:0,downloadThroughput:-1,uploadThroughput:-1})
    }
    const physical=process.argv.includes('--native-touch')
    async function launch(device,disconnected=false){
        const manual=physical&&disconnected
        const desktop=!!process.env.P21_ENGINE&&device==='B'
        const channel=driver!==chromium?undefined:engine==='chromium'?process.env.CHROME_CHANNEL:engine
        context=await driver.launchPersistentContext(join(dir,device),{channel,ignoreHTTPSErrors:tls,
            locale:device==='A'?'en-US':'ar-KW',
            ...(manual?{viewport:null,headless:false}:{
                hasTouch:!!process.env.P21_ENGINE&&!desktop,
                viewport:desktop?{width:1360,height:800}:{width:390,height:680},headless:true})})
        console.log('launch',engine,context.browser()?.version(),device,desktop?'desktop':'narrow',disconnected?'offline':'online')
        if(!disconnected||driver===chromium)await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
        tab=context.pages()[0]??await context.newPage()
        tab.setDefaultTimeout(driver===webkit?180000:90000)
        if(process.env.P21_TRACE){
            tab.on('console',message=>console.log('console',message.text().slice(0,180)))
            tab.on('worker',worker=>console.log('worker',worker.url()))
            tab.on('requestfailed',req=>console.log('failed',req.url().slice(0,130)))
        }
        tab.on('pageerror',e=>console.error(e.stack||e.message))
        if(driver===chromium)cdp=await context.newCDPSession(tab)
        await connectivity(disconnected)
    }
    // Same build, viewer size, catalog and page. The control has no offline grant.
    ordinary=true
    await launch('control')
    for(const path of paths){
        for(const state of ['cold','repeat']){
            const start=performance.now()
            await tab.goto(origin+path,{waitUntil:'networkidle'})
            const card=tab.locator('[data-fb-record-key="1"]')
            await card.waitFor({state:'attached'})
            assert.equal(await card.count(),1)
            const stats=await tab.evaluate(()=>({
                response:Math.round(performance.getEntriesByType('navigation')[0].responseEnd),
                bytes:performance.getEntriesByType('resource').reduce((sum,e)=>sum+e.transferSize,0),
                offline:performance.getEntriesByType('resource').filter(e=>e.name.includes('/offline-db/')).length
            }))
            assert.equal(stats.offline,0)
            assert.equal(tab.workers().length,0)
            console.log('control',path,state,JSON.stringify({...stats,heap:cdp?(await cdp.send('Runtime.getHeapUsage')).usedSize:null,idle:Math.round(performance.now()-start)}))
        }
    }
    assert.equal(calls.length,0)
    await context.close()
    ordinary=false
    const copies=()=>tab.evaluate(async({modulePath,specs})=>{
        const {savedCopy}=await import(modulePath)
        return Promise.all(specs.map(spec=>savedCopy(spec)))
    },{modulePath,specs})
    const ready=()=>tab.getByText(/Read-only copies|نسخ محلية/).waitFor()
    const reload=async(lang)=>{
        const response=await tab.goto(origin+base+'records.html#'+lang)
        // Firefox/WebKit lack Chromium's service-worker response flag. The
        // origin drops every socket, so a successful offline load must be local.
        assert.ok(offline&&response.ok()&&(!cdp||response.fromServiceWorker()))
        await ready()
        assert.equal(await tab.locator('html').getAttribute('dir'),lang==='ar'?'rtl':'ltr')
    }
    const refresh=async fault=>{
        await tab.evaluate(fault=>{window.fault=fault;document.querySelector('button').click()},fault)
        if(fault==='interrupt')return tab.waitForFunction(()=>window.staged)
        if(fault==='quota')return tab.getByText(/Refresh failed|تعذر التحديث/).waitFor()
        if(fault==='deny')return tab.getByText(/No saved records|لا توجد سجلات/).waitFor()
        await ready()
    }
    const selected=async(id,n)=>{
        // The scroll is cosmetic; WebKit can reach this before the record's
        // inner content attaches, so scroll only when the child exists.
        await tab.locator('[data-fb-record-key="'+id+'"]').first().evaluate(el=>{const inner=el.firstElementChild;if(inner)inner.scrollIntoView()})
        await tab.locator('a[data-saved-count="'+n+'"]').waitFor({state:'attached'}).catch(async error=>{
            console.error('save failed',await tab.evaluate(()=>[isSecureContext,!!navigator.serviceWorker,!!navigator.locks,document.querySelector('[data-saved-count]')?.dataset.savedCount]),calls.slice(-3))
            throw error
        })
    }
    const restartOnly=physical||process.argv.includes('--restart')
    const seed=async(device)=>{
        await launch(device)
        for(const path of paths){
            const start=performance.now()
            const page=await tab.goto(origin+path)
            const {publication,locale,lists:[grant]}=hint(await page.text())
            specs[paths.indexOf(path)]={publication,locale,grant}
            await tab.locator('[data-fb-record-key="4"]').waitFor({state:'attached'})
            assert.equal(await tab.locator('[data-fb-record-key="4"]').count(),1)
            await selected('1',1)
            const firstSaved=performance.now()
            if(!restartOnly){
                await selected('2',2)
                await selected('3',3)
            }
            const stats=await tab.evaluate(()=>({
                response:Math.round(performance.getEntriesByType('navigation')[0].responseEnd),
                bytes:performance.getEntriesByType('resource').reduce((sum,e)=>sum+e.transferSize,0),
                dbBytes:performance.getEntriesByType('resource').filter(e=>e.name.includes('/offline-db/')).reduce((sum,e)=>sum+e.transferSize,0)
            }))
            console.log(device,path,JSON.stringify({...stats,heap:cdp?(await cdp.send('Runtime.getHeapUsage')).usedSize:null,firstSave:Math.round(firstSaved-start),twoMore:restartOnly?null:Math.round(performance.now()-firstSaved)}))
        }
        const saved=await copies()
        for(const {payload} of saved){
            assert.deepEqual(payload.records.map(r=>r.id),restartOnly?['1']:['1','2','3'])
            assert.ok(payload.records.every(r=>Object.keys(r.values).join()==='title'))
            assert.equal(payload.checkpoint.revisions.length,restartOnly?1:3)
        }
        assert.notEqual(saved[0].payload.checkpoint.scope,saved[1].payload.checkpoint.scope)
        assert.ok(calls.every(c=>!c.requested?.includes('4')))
        const cached=await tab.evaluate(async path=>({
            active:!!(await navigator.serviceWorker.getRegistration())?.active,
            shell:!!(await caches.match(path))
        }),base+'records.html')
        console.log('pre-restart',device,cached)
        assert.ok(cached.active&&cached.shell)
        await context.close()
        return saved
    }
    await first.data.exec("INSERT INTO institutions(id,title,path,country) VALUES(4,'D unseen','/campus-4/',22)")
    if(process.argv.includes('--resilience')){
        const {checkResilience}=await import('./offline-resilience.mjs')
        return checkResilience({first,seed,launch,copies,reload,connectivity,origin,base,calls,
            current:()=>({tab,context,cdp})})
    }
    const savedA=await seed('A')
    if(restartOnly){
        for(const lang of ['en','ar']){
            await launch('A',true)
            await reload(lang)
            if(physical){
                await tab.exposeFunction('reportInput',(kind,pointer)=>console.log('native input',lang,kind,pointer))
                const touches=await tab.evaluate(()=>{
                    const field=document.querySelector('input[type=search]')
                    const hint=document.createElement('p')
                    hint.textContent=document.documentElement.lang==='ar'?'المس مربع البحث بإصبعك':'Touch the search box with your finger'
                    field.before(hint)
                    field.style.cssText='outline:4px solid orange;padding:1rem'
                    document.title='P21 · '+document.documentElement.lang.toUpperCase()+' · '+document.title
                    const record=event=>{
                        if(!event.isTrusted)return
                        const touch=event.pointerType==='touch'||event.type==='touchstart'
                        if(touch)field.dataset.finger='true'
                        if(event.type==='focus')field.dataset.focused='true'
                        void window.reportInput(event.type,event.pointerType||event.type)
                        if(field.dataset.finger&&field.dataset.focused){
                            hint.textContent='✓'
                            field.style.outlineColor='green'
                        }
                    }
                    for(const event of ['pointerdown','touchstart','focus','click'])field.addEventListener(event,record,{passive:true})
                    return navigator.maxTouchPoints
                })
                console.log('Waiting for native tap',lang,touches)
                assert.ok(touches>0,'No native touch device')
                await tab.bringToFront()
                const input=tab.locator('input[data-finger=true][data-focused=true]')
                await input.waitFor({timeout:210000})
                await input.fill(lang==='ar'?'الجامعة الأولى':'A campus')
                assert.equal(await tab.locator('li').count(),1)
                console.log('PASS native finger and offline search',lang)
            }
            assert.deepEqual(await copies(),savedA)
            await context.close()
            console.log('PASS offline restart',lang)
        }
        return
    }
    const savedB=await seed('B')
    await launch('A',true)
    const started=performance.now()
    await reload('en')
    assert.equal(await tab.locator('li').count(),6)
    assert.equal(await tab.locator('small').count(),2)
    assert.ok((await tab.locator('small').first().innerText()).includes('3 on device'))
    assert.deepEqual(await copies(),savedA)
    console.log('PASS offline restart ms',Math.round(performance.now()-started))
    for(const q of ['A campus','الجامعة الأولى']){
        await tab.locator('input').fill(q)
        assert.equal(await tab.locator('li').count(),1)
    }
    await tab.locator('input').fill('')
    const before=calls.length
    await connectivity(false)
    // Observe the actual loopback requests even when a service worker hides
    // fetch headers from browser automation.
    const deadline=Date.now()+(driver===webkit?180000:90000)
    while(calls.length<before+4&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,100))
    await ready()
    const unchanged=calls.slice(before)
    assert.equal(unchanged.length,4)
    assert.ok(unchanged.every(e=>e.status===204&&e.bytes===0))
    assert.equal(unchanged.filter(e=>e.prior).length,2)
    for(const {payload} of await copies())assert.equal(payload.records.length,3)
    console.log('PASS unchanged refresh',JSON.stringify(unchanged.map(e=>[e.status,e.bytes])))
    first.approve('عنوان معتمد جديد')
    await refresh()
    assert.equal(await tab.getByText('عنوان معتمد جديد',{exact:true}).count(),1)
    const stable=await copies()
    assert.deepEqual(stable[0].payload.checkpoint,savedA[0].payload.checkpoint)
    assert.notDeepEqual(stable[1].payload.checkpoint,savedA[1].payload.checkpoint)
    assert.deepEqual(calls.slice(-4).filter(e=>e.ids).map(e=>e.ids.length).sort(),[0,1])
    console.log('PASS Arabic-only approval, unchanged English')
    await first.data.exec("UPDATE institutions SET title='A changed' WHERE id=1")
    first.approve('عنوان نهائي')
    await first.data.exec('UPDATE institutions SET country=23 WHERE id=2')
    await first.data.exec('DELETE FROM institutions WHERE id=3')
    await refresh('quota')
    assert.deepEqual(await copies(),stable)
    await refresh('interrupt')
    await context.close()
    await launch('A',true)
    await reload('ar')
    assert.deepEqual(await copies(),stable)
    console.log('PASS quota and interrupted transaction preserve old rows and checkpoints')
    await connectivity(false)
    await tab.getByText('عنوان نهائي',{exact:true}).waitFor()
    const after=await copies()
    for(const {payload} of after){
        assert.deepEqual(payload.records.map(r=>r.id),['1'])
        assert.equal(payload.checkpoint.revisions.length,1)
    }
    assert.equal(await tab.getByText('A changed',{exact:true}).count(),1)
    console.log('PASS atomic retry, changed record, filter exit and deletion')
    await context.close()
    await launch('B',true)
    await reload('ar')
    assert.deepEqual(await copies(),savedB)
    await connectivity(false)
    await tab.getByText('عنوان نهائي',{exact:true}).waitFor()
    assert.deepEqual((await copies()).map(v=>v.payload.checkpoint),after.map(v=>v.payload.checkpoint))
    await first.filter([{field:'id',operator:'neq',value:9},{field:'country',operator:'eq',value:22}])
    await refresh('deny')
    assert.deepEqual(await copies(),[undefined,undefined])
    assert.equal(calls.slice(-4).filter(c=>c.status===409).length,2)
    await context.close()
    console.log('PASS independent device recovery and Saved View revision mismatch')
    await launch('A',true)
    await reload('en')
    active=other
    const start=calls.length
    await connectivity(false)
    await tab.getByText(/No saved records/).waitFor()
    assert.deepEqual(await copies(),[undefined,undefined])
    assert.ok(calls.slice(start).length&&calls.slice(start).every(e=>e.status===204&&!e.requested))
    console.log('PASS same origin tenant replacement, no IDs sent to replacement')
}
async function main(){
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    origin=(tls?'https':'http')+'://127.0.0.1:'+server.address().port
    await mkdir(join(dir,'other'))
    let runner
    if(process.argv.includes('--d1')){
        const {createRequire}=await import('node:module')
        const {Miniflare,convertV4MiniflareOptions}=createRequire(createRequire(import.meta.url).resolve('wrangler'))('miniflare')
        const {d1RunnerFromBinding}=await import('../../../packages/edge-infra/dist/providers/runners.js')
        host=new Miniflare(convertV4MiniflareOptions({modules:true,resourcePersistencePath:join(dir,'d1'),
            d1Databases:{DB:'checkpoints'},compatibilityDate:'2026-09-07',
            script:'export default {fetch(){return new Response("local")}}'}))
        runner=d1RunnerFromBinding(await host.getD1Database('DB'))
    }
    active=first=await fixture(dir,origin,{runner})
    other=await fixture(join(dir,'other'),origin,{tenant:'other',projectId:'other-project',runner})
    await protocol()
    if(!process.argv.includes('--protocol'))await browser()
}
try{await main()}finally{
    await context?.close()
    server.close()
    first?.close()
    other?.close()
    await host?.dispose()
    // Short protocol-only runs can finish before Windows releases the last
    // native SQLite reader. Avoid multiplying retries through nested paths.
    if(process.platform==='win32'){
        globalThis.gc?.()
        for(const root of [dir,join(dir,'other')]){
            await rm(join(root,'catalog.db'),{force:true,maxRetries:8,retryDelay:250,recursive:true})
        }
    }
    await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:250})
}
