// Run after pnpm -r build. Real browser, service worker, PGlite and hydration.
// Only the anonymous list endpoint is simulated. The backend test covers authorization.
import { chromium } from '@playwright/test'
import { createServer } from 'node:http'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const root=new URL('../../../packages/',import.meta.url)
const read=file=>readFile(new URL(file,root))
const base='/frontbase-admin/frontagent/'
const profile=await mkdtemp(join(tmpdir(),'fb-records-'))
let changed=false,denied=false,fault=''
const reads=[]
const routes={
    '/grid/':['Grid','en','viewed'], '/ar/table/':['DataTable','ar','viewed'],
    '/repeat/':['Repeater','en','viewed'], '/pinned/':['Grid','en','pinned'],
}
const server=createServer(async(req,res)=>{
    const path=req.url
    const send=(type,value,status=200)=>{res.writeHead(status,{'Content-type':type,'Cache-Control':'no-cache'});res.end(value)}
    try{
        if(path==='/favicon.ico')return send('image/x-icon','',204)
        if(path==='/sw.js'){
            const script=(await read('edge-core/dist/sw.js')).toString().replace(/^export /gm,'')
            return send('application/javascript',script+'\nattachServiceWorker(self)')
        }
        if(path==='/hydrate.js')return send('application/javascript',await read('hydrate/dist/hydrate.js'))
        if(path.startsWith(base)&&/^\/[\w./-]+$/.test(path)&&!path.includes('..')){
            const mime={html:'text/html',js:'application/javascript',wasm:'application/wasm',json:'application/json'}
            return send(mime[path.split('.').pop()]??'application/octet-stream',await read('console/dist/frontagent/'+path.slice(base.length)))
        }
        if(!Object.hasOwn(routes,path))return send('text/plain','missing',404)
        const [component,locale,coverage]=routes[path]
        const site='a'.repeat(64)
        if(req.headers['x-frontbase-offline']==='records-scope-v1'){
            res.setHeader('X-Frontbase-Offline-Site',site)
            res.setHeader('X-Site-Version','live')
            return send('text/plain','',204)
        }
        const grant={site,path,component:'items',version:'default',fields:['title'],coverage,maxRows:6,maxBytes:4096,maxAgeMinutes:30,revision:'one',pageSize:2}
        const title=locale==='ar'?'جامعة':'Campus'
        const rows=[1,2,3].filter(id=>!changed||id!==2).map(id=>({id,title:title+' '+id+(changed?' updated':'')}))
        if(req.headers['x-frontbase-list']){
            assert.equal(req.headers['x-frontbase-offline'],'records-v1')
            assert.equal(req.headers.cookie,undefined)
            const query=JSON.parse(decodeURIComponent(req.headers['x-frontbase-list']))
            const ids=query.filters[0]?.value
            reads.push({path,ids,page:query.page})
            if(denied)return send('text/plain','denied',403)
            if(fault==='down' && query.page===1)return send('text/plain','later',503)
            const selected=ids?rows.filter(r=>ids.includes(String(r.id))):rows
            const records=selected.slice(query.page*2,query.page*2+2).map(r=>({id:String(r.id),values:{title:r.title}}))
            if(coverage==='pinned'){
                if(fault==='duplicate'&&query.page===1)records[0].id='1'
                // Both pages fit individually. Combined UTF-8 bytes exceed the cap.
                if(fault==='oversize')records[0].values.title='ت'.repeat(1100)
            }
            res.setHeader('X-Frontbase-Offline','records-v1')
            return send('application/json',JSON.stringify({records,total:selected.length,grant,locale,publication:'live'}))
        }
        const hint=encodeURIComponent(JSON.stringify({lists:[grant],locale,publication:'live'}))
        const props={componentId:'items',mode:'edge',columns:1,initialRows:rows,initialTotal:rows.length,
            binding:{componentId:'items',dataSourceId:'public',viewId:'sample',tableName:'items',columnOrder:['title'],columnOverrides:{},
                pagination:{enabled:true,page:0,pageSize:3}},template:[{id:'card',type:'Text',props:{content:'Visible card'}}]}
        return send('text/html',`<!doctype html><html lang="${locale}"><head><meta name="frontbase-records" content="${hint}">
        <style>[data-fb-list-id],[data-fb-record-key]>* {display:block;height:980px}body{margin:0}</style>
        </head><body><div id="items" data-react-component="${component}" data-react-props='${JSON.stringify(props)}'></div>
        <script type="module" src="/hydrate.js"></script></body></html>`)
    }catch(e){console.error(e.message);send('text/plain','fixture error',500)}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port
const launch=()=>chromium.launchPersistentContext(profile,{headless:true,channel:process.env.CHROME_CHANNEL||undefined,viewport:{width:390,height:630}})
let context,tab
async function start(){
    context=await launch()
    tab=context.pages()[0]??await context.newPage()
    tab.setDefaultTimeout(45000)
    tab.on('pageerror',e=>console.error(e.message))
    tab.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,180))})
}
const saved=async(path)=>{
    await tab.goto(url+path)
    await tab.locator('a[href*="records.html"]').waitFor({state:'attached'})
    assert.deepEqual(reads.filter(r=>r.path===path).flatMap(r=>r.ids??[]),['1'])
    console.log('visible only',path)
}
try{
    await start()
    await saved('/grid/')
    await tab.locator('[data-fb-list-id="2"]').scrollIntoViewIfNeeded()
    for(let i=0;i<80&&!reads.some(r=>r.ids?.includes('2'));i++)await tab.waitForTimeout(100)
    assert.deepEqual(reads.flatMap(r=>r.ids),['1','2'])
    await tab.locator('a[data-saved-count="2"]').waitFor({state:'attached',timeout:12000})
    await saved('/ar/table/')
    await saved('/repeat/')
    await tab.goto(url+'/pinned/')
    await tab.getByText('Saved records on this device',{exact:true}).waitFor({state:'attached'})
    assert.deepEqual(reads.filter(r=>r.path==='/pinned/').map(r=>r.page),[0,1])
    await context.close()
    await start()
    await context.setOffline(true)
    const viewer=url+base+'records.html#ar'
    await tab.goto(viewer)
    await tab.locator('article').first().waitFor()
    assert.equal(await tab.locator('html').getAttribute('dir'),'rtl')
    assert.equal(await tab.locator('li').count(),7)
    assert.equal(await tab.getByText('Campus 3',{exact:true}).count(),1)
    await tab.locator('input').fill('جامعة')
    assert.equal(await tab.locator('li').count(),1)
    await tab.locator('input').fill('')
    console.log('offline restart, RTL and subset search passed')
    changed=true
    await context.setOffline(false)
    await tab.getByText('Campus 1 updated',{exact:true}).first().waitFor()
    assert.equal(await tab.getByText(/Campus 2/).count(),0)
    assert.equal(await tab.locator('li').count(),5)
    changed=false
    for(fault of ['down','duplicate','oversize']){
        await tab.locator('button').first().click()
        await tab.getByText(/تعذر التحديث/).waitFor()
        assert.equal(await tab.getByText('Campus 3 updated',{exact:true}).count(),1,fault)
    }
    fault=''
    denied=true
    await tab.locator('button').first().click()
    await tab.getByText('لا توجد سجلات محفوظة').waitFor()
    assert.equal(await tab.locator('li').count(),0)
    console.log('refresh, deletion, partial failure rollback and access denial passed')
    denied=false
    await tab.goto(url+'/pinned/')
    await tab.locator('a[data-saved-count="3"]').waitFor({state:'attached'})
    await tab.goto(url+base+'records.html#en')
    await tab.getByText('Campus 3',{exact:true}).waitFor()
    await tab.getByRole('button',{name:'Clear records and stop saving'}).click()
    await tab.getByText('Saving is off',{exact:true}).waitFor()
    const before=reads.length
    await tab.reload()
    await tab.getByText('Saving is off',{exact:true}).waitFor()
    await tab.getByRole('button',{name:'Allow saving'}).click()
    await tab.getByText('No saved records',{exact:true}).waitFor()
    assert.equal(reads.length,before)
    console.log('English local removal and persistent opt-out passed')
} catch(error) {
    console.error(reads,await tab?.locator('body').innerText({timeout:3000}).catch(()=>''),await tab?.evaluate(()=>caches.keys()).catch(()=>[]))
    throw error
} finally {
    await context?.close()
    server.close()
    await rm(profile,{recursive:true,force:true})
}
