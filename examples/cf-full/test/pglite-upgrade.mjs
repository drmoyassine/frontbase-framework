// After a workspace build, run with Chrome and the pre-interface Git object available.
// Disposable loopback profiles. The driver keeps the synthetic unlock key across restarts.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from '@playwright/test'

const root=new URL('../../../packages/',import.meta.url)
const {build}=createRequire(new URL('console/package.json',root))('esbuild')
const before=name=>execFileSync('git',['show','8a98952f:packages/frontagent/src/offline/'+name],{cwd:root,encoding:'utf8'})
const assets=new URL('console/dist/frontagent/offline-db/',root)
const runtime=(await readFile(new URL('db-worker.js',assets),'utf8')).match(/runtime-[0-9a-f]{32}/)[0]
const prefix='/frontbase-admin/frontagent/offline-db/'
const directory=await mkdtemp(join(tmpdir(),'fb-compat-'))
let legacy=false,context
const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<div id="root"></div>')}
    if(!req.url.startsWith(prefix)||req.url.includes('..')){res.writeHead(404);return res.end()}
    const name=req.url.slice(prefix.length)
    try{
        const file=legacy&&name==='db-worker.js'?before(name):await readFile(new URL((legacy?runtime+'/':'')+name,assets))
        res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.wasm')?'application/wasm':'application/octet-stream')
        res.end(file)
    }catch{res.writeHead(404);res.end()}
})

async function bundle(previous){
    return (await build({bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',
        nodePaths:[fileURLToPath(new URL('frontagent/node_modules/',root))],
        plugins:[{name:'storage-compat',setup(b){
            if(previous)b.onLoad({filter:/[\\/]frontagent[\\/]src[\\/]offline[\\/](database|store)\.ts$/},args=>({
                contents:before(args.path.split(/[\\/]/).pop()),loader:'ts'
            }))
            // Exercise the actual draft reader and download handler without the admin app.
            b.onLoad({filter:/BuilderDraftSync\.tsx$/},async args=>({
                contents:await readFile(args.path,'utf8')+'\nexport {DraftRow}',loader:'tsx'
            }))
            b.onResolve({filter:/^@\//},args=>({path:args.path,namespace:'isolated-ui'}))
            b.onLoad({filter:/.*/,namespace:'isolated-ui'},()=>({contents:"module.exports={Button:'button',Input:'input'}"}))
        }}],stdin:{resolveDir:fileURLToPath(new URL('console/',root)),contents:`
            import {createRoot} from 'react-dom/client'
            import {createElement} from 'react'
            import {openDatabase} from '../frontagent/src/offline/database'
            import {OfflineStore, encryptedCodec} from '../frontagent/src/offline/client'
            import {tables} from '../frontagent/src/offline/store'
            import {PGliteWorker} from '@electric-sql/pglite/worker'
            import {noteSourceDigest} from '../agent/dist/browser-models.js'
            import {preparedPages,reviewableDrafts} from './src/lib/offline-builder/drafts'
            import {DraftRow} from './src/lib/offline-builder/BuilderDraftSync'
            const view=createRoot(document.getElementById('root'))
            window.openSample=async({scope,key,seed,page,text})=>{
                const codec=encryptedCodec(await crypto.subtle.importKey('raw',Uint8Array.from(key),'AES-GCM',false,['encrypt','decrypt']))
                const db=await openDatabase(scope)
                const store=new OfflineStore(scope,db,codec,()=>{throw Error('Disconnected')},undefined,true)
                store.enableNoteVectors()
                const vector=new Float32Array(384)
                vector[0]=1
                const digest=await noteSourceDigest(text)
                window.edit=async page=>store.putLocal('builder:draft:'+page.id,{page,revision:page.name,state:'new'})
                if(seed){
                    await store.putLocal('builder:pages:v1',{pages:[],account:{tenant:'demo',user:'synthetic'}})
                    await window.edit(page)
                    await store.put('memory','topic',{text})
                    await store.saveNoteVectors([{key:'topic',digest,vector}])
                    await store.indexVectors([{digest:'match',value:vector,category:'tool'},
                        {digest:'other',value:vector.slice().reverse(),category:'tool'}])
                }
                const [restored]=await preparedPages(store)
                const {remaining:[draft]}=await reviewableDrafts(store)
                view.render(createElement(DraftRow,{draft}))
                const note=(await store.readNoteVectors(['topic'])).get('topic')
                return {restored,text:(await store.get('memory','topic')).text,
                    vector:note?.digest===digest&&note.vector[0]===1,
                    nearest:(await store.nearest(vector,['match','other'],1))[0].digest}
            }
            // Separate pre-vector fixture. Pause between the two real ALTERs, then
            // close the context with a live transaction. No partial schema may survive.
            window.interrupt=async(scope,start)=>{
                const worker=new Worker('${prefix}db-worker.js',{type:'module'})
                const db=new PGliteWorker(worker,{id:'fb-offline-v1-'+scope,meta:{scope}})
                await db.waitReady
                if(start){
                    await db.exec(tables.split('ALTER TABLE')[0])
                    await db.query('INSERT INTO device_items VALUES ($1,$2)',['sentinel','original'])
                    await db.transaction(async tx=>{
                        await tx.exec(tables.match(/ALTER TABLE replicated[^;]+;/)[0])
                        await tx.query('UPDATE device_items SET payload=$1',['incomplete'])
                        window.staged=true
                        await new Promise(()=>{})
                    })
                }
                const columns=async d=>(await d.query("SELECT column_name FROM information_schema.columns WHERE table_name='replicated' AND column_name IN ('vector_dirty','note_vector')")).rows.length
                const prior=await columns(db)
                const value=(await db.query("SELECT payload FROM device_items WHERE id='sentinel'")).rows[0].payload
                await db.close()
                const upgraded=await openDatabase(scope)
                return [prior,value,await columns(upgraded)]
            }
        `}})).outputFiles[0].text
}
try{
    const scripts=[await bundle(false),await bundle(true)]
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    const origin='http://127.0.0.1:'+server.address().port
    for(const lang of ['en','ar']){
        const profile=join(directory,lang)
        const scope=randomBytes(32).toString('hex'), key=[...randomBytes(32)]
        const interrupted=randomBytes(32).toString('hex')
        const text=lang==='ar'?'ملاحظة خاصة':'Personal note'
        const page={id:'local-1',name:text,slug:'demo',content:[{type:'Heading',props:{text}}]}
        for(const step of ['seed','upgrade','retry','rollback']){
            legacy=step==='seed'||step==='rollback'
            context=await chromium.launchPersistentContext(profile,{headless:true,locale:lang,channel:process.env.CHROME_CHANNEL||undefined})
            await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
            const tab=context.pages()[0]
            tab.on('pageerror',e=>console.error(e.message))
            await tab.goto(origin)
            await tab.addScriptTag({content:scripts[Number(legacy)]})
            const sample=await tab.evaluate(opts=>window.openSample(opts),{scope,key,page,text,seed:step==='seed'})
            assert.deepEqual(sample,{restored:page,text,vector:true,nearest:'match'})
            const downloaded=tab.waitForEvent('download')
            await tab.getByText('Download JSON').click()
            assert.equal(await readFile(await (await downloaded).path(),'utf8'),JSON.stringify(page,null,2))
            if(step==='upgrade'){
                page.name+=' 2'
                await tab.evaluate(p=>window.edit(p),page)
                await tab.evaluate(id=>{void window.interrupt(id,true)},interrupted)
                await tab.waitForFunction(()=>window.staged)
            }
            if(step==='retry')assert.deepEqual(await tab.evaluate(id=>window.interrupt(id,false),interrupted),[0,'original',2])
            await context.close()
            console.log('PASS',lang,step)
        }
    }
}finally{
    await context?.close()
    server.close()
    await rm(directory,{recursive:true,force:true,maxRetries:5})
}
