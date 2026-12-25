// Run after pnpm -r build. No hosted servers or real credentials.
import {chromium} from '@playwright/test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from '../../../packages/backend/test/offline-coverage.fixture.mjs'

const root=new URL('../../../packages/',import.meta.url)
const consoleRoot=fileURLToPath(new URL('console/',root))
const {build}=createRequire(new URL('console/package.json',root))('esbuild')
const ui=await build({write:false,bundle:true,jsx:'automatic',platform:'browser',alias:{'@':join(consoleRoot,'src')},
    define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},stdin:{resolveDir:consoleRoot,loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import OfflineCoverage from './src/modules/dbsync/components/OfflineCoverage'
    createRoot(document.getElementById('control')).render(<OfflineCoverage source="source" table="institutions"
        view={location.search?'campuses':undefined}/>)`}})
const dir=await mkdtemp(join(tmpdir(),'fb-list-'))
const read=path=>readFile(new URL(path,root))
const base='/frontbase-admin/frontagent/'
let site,origin,context,tab
const calls=[]
const server=createServer(async(req,res)=>{
    const send=(type,body,status=200)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-cache'});res.end(body)}
    try{
        const path=new URL(req.url,origin).pathname
        if(!site||req.headers.host!==new URL(origin).host)return send('text/plain','Unavailable',404)
        if(path==='/control')return send('text/html','<div id="control"></div><script src="/control.js"></script>')
        if(path==='/control.js')return send('application/javascript',ui.outputFiles[0].contents)
        if(path==='/sw.js')return send('application/javascript',(await read('edge-core/dist/sw.js')).toString().replace(/^export /gm,'')+'\nattachServiceWorker(self)')
        if(path==='/static/react/hydrate.js')return send('application/javascript',await read('hydrate/dist/hydrate.js'))
        if(path.startsWith(base)&&/^\/[\w./-]+$/.test(path)&&!path.includes('..')){
            const mime={html:'text/html',js:'application/javascript',wasm:'application/wasm',json:'application/json'}
            return send(mime[path.split('.').pop()]??'application/octet-stream',await read('console/dist/frontagent/'+path.slice(base.length)))
        }
        let result
        if(path==='/api/sync/offline-coverage/'){
            if(!req.headers.referer?.startsWith(origin+'/control')||req.headers.origin&&req.headers.origin!==origin)return send('text/plain','Denied',403)
            const chunks=[]
            for await(const chunk of req)chunks.push(chunk)
            result=await site.app.request(origin+req.url,{method:req.method,headers:{...req.headers,authorization:site.session},
                ...(chunks.length&&{body:Buffer.concat(chunks)})})
        }else if(['/explore/','/ar/explore/'].includes(path)){
            result=await site.render(new Request(origin+req.url,{headers:req.headers}))
            if(req.headers['x-frontbase-offline']==='records-v1'){
                const records=result.ok?(await result.clone().json()).records:[]
                calls.push({path,status:result.status,ids:records.map(row=>row.id)})
            }
        }else return send('text/plain','',404)
        res.writeHead(result.status,Object.fromEntries(result.headers))
        res.end(Buffer.from(await result.arrayBuffer()))
    }catch(e){console.error(e);send('text/plain','Fixture failure',500)}
})
await new Promise(done=>server.listen(0,'127.0.0.1',done))
origin='http://127.0.0.1:'+server.address().port
async function open(){
    context=await chromium.launchPersistentContext(join(dir,'device'),{channel:process.env.CHROME_CHANNEL||undefined,headless:true,
        viewport:{width:390,height:680}})
    tab=context.pages()[0]??await context.newPage()
    tab.setDefaultTimeout(45000)
    tab.on('pageerror',e=>console.error(e.stack||e.message))
    await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
}
async function configure(scope,choice){
    await tab.goto(origin+'/control'+(scope==='view'?'?view':''))
    await tab.getByText('Offline coverage',{exact:true}).click()
    const select=tab.getByRole('combobox')
    await select.selectOption(choice)
    await tab.getByRole('button',{name:'Save coverage'}).click()
    await tab.getByText(/Coverage saved/).waitFor()
    console.log('saved',scope,choice)
}
const visit=async(prefix,n,expectedPair=['1','3'])=>{
    const path=prefix+'/explore/'
    await tab.goto(origin+path)
    // Use tall cards so only the first row fits in a mobile viewport.
    await tab.addStyleTag({content:'[data-fb-record-key]>* {display:block!important;min-height:950px} [data-react-component=Repeater]{display:block!important} [data-fb-record-key]:first-child{display:contents}'})
    await tab.locator('[data-fb-record-key="1"]').first().evaluate(el=>el.firstElementChild.scrollIntoView())
    await tab.locator('a[data-saved-count="'+n+'"]').waitFor({state:'attached'})
    assert.deepEqual(calls.filter(item=>item.path===path).at(-1).ids,n===1?['1']:n===2?expectedPair:['1','2','3'])
    console.log('saved',path,n)
}
try {
    site=await fixture(dir,origin)
    await open()
    await configure('table','pinned')
    await configure('view','viewed')
    for(const prefix of ['','/ar'])await visit(prefix,1)
    const other=await context.newPage()
    await other.goto(origin+'/control?view')
    await other.getByText('Offline coverage',{exact:true}).click()
    await other.getByRole('combobox').selectOption('pinned')
    await configure('view','inherit')
    const conflict=other.waitForResponse(r=>r.request().method()==='PUT'&&r.url().includes('/offline-coverage/'))
    await other.getByRole('button',{name:'Save coverage'}).click()
    assert.equal((await conflict).status(),409)
    await other.getByText(/Could not save coverage/).waitFor()
    await other.getByRole('button',{name:'Reload',exact:true}).click()
    await other.waitForFunction(()=>document.querySelector('select')?.value==='inherit')
    await other.close()
    console.log('PASS concurrent Builder change rejected and recovered')
    for(const prefix of ['','/ar'])await visit(prefix,3)
    await context.close()
    await open()
    await context.setOffline(true)
    await tab.goto(origin+base+'records.html#ar')
    await tab.getByText('الجامعة الأولى',{exact:true}).waitFor()
    assert.equal(await tab.locator('li').count(),6)
    assert.equal(await tab.locator('html').getAttribute('dir'),'rtl')
    assert.equal(await tab.getByText('A campus',{exact:true}).count(),1)
    await site.data.exec("UPDATE institutions SET title='A updated' WHERE id=1")
    await site.data.exec("DELETE FROM institutions WHERE id=2")
    await context.setOffline(false)
    // Playwright's network emulation (CDP) does not dispatch the browser's
    // `online` event on current Chromium; a real connectivity change does.
    // Replaying it here reproduces the real-browser reconnect signal that the
    // records page uses to revalidate viewed rows.
    await tab.evaluate(()=>window.dispatchEvent(new Event('online')))
    await tab.getByText('الجامعة المعدلة',{exact:true}).waitFor()
    assert.equal(await tab.getByText('A updated',{exact:true}).count(),1)
    assert.equal(await tab.locator('li').count(),4)
    assert.equal(await tab.getByText('B campus',{exact:true}).count(),0)
    await configure('table','off')
    await context.clock.install()
    await tab.goto(origin+base+'records.html#en')
    await tab.getByText('No saved records',{exact:true}).waitFor()
    assert.deepEqual(calls.slice(-2).map(r=>r.status),[403,403])
    console.log('PASS integrated offline restart, bilingual refresh, deletion and denial')
    // Replace a deployment without changing the URL, component IDs or publication.
    // Keep a stale mounted page and both viewer tabs open throughout.
    site.replace('first',['title','originalPath'])
    await site.data.exec("INSERT INTO institutions(id,title,path,country) VALUES(2,'B campus','/campus-2/',22)")
    for(const prefix of ['','/ar'])await visit(prefix,3)
    const mounted=tab
    const viewer=async lang=>{
        const page=await context.newPage()
        page.setDefaultTimeout(60000)
        page.on('pageerror',e=>console.error(e.stack||e.message))
        await page.goto(origin+base+'records.html#'+lang)
        await page.locator('li').first().waitFor()
        return page
    }
    console.log('opening peer viewers')
    const en=await viewer('en')
    const ar=await viewer('ar')
    console.log('opened peer viewers')
    const both=async (text,n)=>Promise.all([en,ar].map(async page=>{
        await page.getByText(text).first().waitFor()
        await page.waitForFunction(count=>document.querySelectorAll('li').length===count,n)
    }))
    const empty=async()=>Promise.all([en.getByText('No saved records',{exact:true}).waitFor(),ar.getByText('لا توجد سجلات محفوظة',{exact:true}).waitFor()])
    const refresh=page=>page.getByRole('button').first().click()
    await both(/campus-2/,6)
    await site.data.exec("UPDATE institutions SET title='A campus' WHERE id=1")
    await site.data.exec("DELETE FROM institutions WHERE id=2")
    await refresh(en)
    await both(/الجامعة الأولى/,4)
    await both(/A campus/,4)
    console.log('PASS second tab received changes and deletions without a manual reload')
    site.replace('first',['title'])
    await refresh(ar)
    await empty()
    await mounted.locator('a[data-saved-count]').waitFor({state:'detached'})
    console.log('PASS withdrawn field purged both locales and removed stale saved indicator')
    tab=await context.newPage()
    for(const prefix of ['','/ar'])await visit(prefix,2)
    await both(/الجامعة الأولى/,4)
    for(const page of [en,ar])assert.doesNotMatch(await page.locator('body').innerText(),/campus-1/)
    const before=calls.length
    site.replace('second',['title'])
    await site.data.exec("UPDATE institutions SET title='New tenant' WHERE id=1")
    await refresh(en)
    await empty()
    assert.equal(calls.length,before,'a replaced deployment must not receive old list requests')
    // After the rename, C campus sorts before New tenant.
    await visit('',2,['3','1'])
    await both(/New tenant/,2)
    // A still-open page from the old installation cannot evict the new list.
    const probe=mounted.waitForResponse(r=>r.request().headers()['x-frontbase-offline']==='records-scope-v1')
    await mounted.evaluate(()=>window.dispatchEvent(new Event('online')))
    await probe
    await refresh(ar)
    await both(/New tenant/,2)
    await visit('/ar',2,['3','1'])
    await both(/الجامعة المعدلة/,4)
    console.log('PASS deployment replacement, same URL and stale tab isolation')
    await context.setOffline(true)
    const disconnected=calls.length
    await context.clock.fastForward(25*60*60*1000)
    await empty()
    assert.equal(calls.length,disconnected)
    await tab.locator('a[data-saved-count]').waitFor({state:'detached'})
    console.log('PASS offline expiry in two languages and both viewer tabs')
    await context.close()
    await open()
    await context.setOffline(true)
    await tab.goto(origin+base+'records.html#ar')
    await tab.getByText('لا توجد سجلات محفوظة',{exact:true}).waitFor()
    console.log('PASS expired copies stay gone after restart and clock reset')
}catch(e){
    console.error(calls,await tab?.locator('body').innerText({timeout:2000}).then(s=>s.slice(0,450)).catch(()=>'')); throw e
}finally{
    await context?.close()
    server.close()
    site?.close()
    await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:250})
}
