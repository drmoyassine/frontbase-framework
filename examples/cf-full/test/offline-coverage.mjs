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
    tab.on('pageerror',e=>console.error(e.message))
    await tab.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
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
const visit=async(prefix,n)=>{
    const path=prefix+'/explore/'
    await tab.goto(origin+path)
    // Use tall cards so only the first row fits in a mobile viewport.
    await tab.addStyleTag({content:'[data-fb-record-key]>* {display:block!important;min-height:950px} [data-react-component=Repeater]{display:block!important} [data-fb-record-key]:first-child{display:contents}'})
    await tab.locator('[data-fb-record-key="1"]').first().evaluate(el=>el.firstElementChild.scrollIntoView())
    await tab.locator('a[data-saved-count="'+n+'"]').waitFor({state:'attached'})
    assert.deepEqual(calls.filter(item=>item.path===path).at(-1).ids,n===1?['1']:['1','2','3'])
    console.log('saved',path,n)
}
try {
    site=await fixture(dir,origin)
    await open()
    await configure('table','pinned')
    await configure('view','viewed')
    for(const prefix of ['','/ar'])await visit(prefix,1)
    await configure('view','inherit')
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
    await tab.getByText('الجامعة المعدلة',{exact:true}).waitFor()
    assert.equal(await tab.getByText('A updated',{exact:true}).count(),1)
    assert.equal(await tab.locator('li').count(),4)
    assert.equal(await tab.getByText('B campus',{exact:true}).count(),0)
    await configure('table','off')
    await tab.goto(origin+base+'records.html#en')
    await tab.getByText('No saved records',{exact:true}).waitFor()
    assert.deepEqual(calls.slice(-2).map(r=>r.status),[403,403])
    console.log('PASS integrated offline restart, bilingual refresh, deletion and denial')
}catch(e){
    console.error(calls,await tab?.locator('body').innerText({timeout:2000}).then(s=>s.slice(0,450)).catch(()=>'')); throw e
}finally{
    await context?.close()
    server.close()
    site?.close()
    await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:250})
}
