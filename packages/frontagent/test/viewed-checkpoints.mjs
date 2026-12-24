// Run in a standalone Node process. Use a real in-memory PGlite database and
// replace only the browser worker transport, device globals and HTTP fixture.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {PGlite} from '@electric-sql/pglite'
import {fileURLToPath} from 'node:url'
const {build}=createRequire(new URL('../../console/package.json',import.meta.url))('esbuild')
const db=new PGlite()
globalThis.Worker=class extends EventTarget {}
globalThis.TestWorker=class {constructor(){return db}}
const memory=new Map()
globalThis.localStorage={getItem:key=>memory.get(key)??null,setItem:(k,v)=>memory.set(k,v)}
Object.defineProperty(globalThis,'navigator',{value:{locks:{request:(_,run)=>run()}},configurable:true})
globalThis.location=new URL('http://127.0.0.1/')
const result=await build({bundle:true,write:false,format:'esm',define:{'import.meta.url':JSON.stringify(location.href)},
    entryPoints:[fileURLToPath(new URL('../src/offline/list-store.js',import.meta.url))],
    plugins:[{name:'memory-worker',setup(b){
        b.onResolve({filter:/^\.\/pg\/worker\/index\.js$/},()=>({path:'worker',namespace:'test'}))
        b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const PGliteWorker=globalThis.TestWorker'}))
    }}]})
const {reconcile,savedCopy,Denied}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const site='a'.repeat(64),scope='b'.repeat(64),grant={site,path:'/list/',component:'cards',version:'default',
    revision:'grant-1',fields:['title'],coverage:'viewed',maxAgeMinutes:15,maxRows:4,maxBytes:4096,pageSize:2}
const spec={publication:'v1',locale:'ar',grant}
const titles=new Map([['1','جامعة'],['2','School'],['3','Campus']])
let fault='',legacy=false
const batches=[]
globalThis.fetch=async(url,init)=>{
    assert.equal(init.credentials,'omit')
    const headers=new Headers(init.headers)
    if(headers.get('X-Frontbase-Offline')==='records-scope-v1')
        return new Response(null,{status:204,headers:{'X-Frontbase-Offline-Site':site,'X-Site-Version':'v1'}})
    const ids=JSON.parse(decodeURIComponent(headers.get('X-Frontbase-List'))).filters[0].value
    const check=JSON.parse(headers.get('X-Frontbase-Checkpoint'))
    batches.push(ids)
    const second=ids.includes('3')
    if(second&&fault==='unavailable')return new Response(null,{status:503})
    const revisions=ids.map(id=>titles.has(id)?(titles.get(id)==='Updated'?'f':id).repeat(64):null)
    const records=ids.flatMap((id,i)=>titles.has(id)&&(legacy||revisions[i]!==check.revisions[i])?[{id,values:{title:titles.get(id)}}]:[])
    if(second&&fault==='truncated')records.length=0
    const checkpoint={scope:second&&fault==='scope'?'c'.repeat(64):scope,revisions}
    return Response.json({...spec,total:revisions.filter(Boolean).length,records,...(legacy?{}:{checkpoint})},
        {headers:{'X-Frontbase-Offline':'records-v1'}})
}
try{
    legacy=true
    await reconcile(spec,['1'],true)
    await reconcile(spec,['2'],false)
    assert.deepEqual(batches.splice(0),[['1'],['2']])
    legacy=false
    await reconcile(spec,['3'],true)
    assert.deepEqual(batches.splice(0),[['1','2'],['3']])
    const original=await savedCopy(spec)
    assert.equal(original.payload.checkpoint.revisions.length,3)
    titles.set('1','Updated')
    titles.delete('2')
    titles.set('3','Updated')
    for(fault of ['unavailable','truncated']){
        await assert.rejects(reconcile(spec,[],true),/Refresh unavailable|Missing changed row/)
        assert.deepEqual(await savedCopy(spec),original)
        assert.deepEqual(batches.splice(0),[['1','2'],['3']])
    }
    fault=''
    await reconcile(spec,[],true)
    const {payload}=await savedCopy(spec)
    assert.deepEqual(payload.records.map(r=>[r.id,r.values.title]),[['1','Updated'],['3','Updated']])
    assert.deepEqual(payload.checkpoint.revisions,['f'.repeat(64),'f'.repeat(64)])
    titles.set('2','School')
    await reconcile(spec,['2'],false)
    // Move ID 3 to the last batch and change its returned scope.
    await reconcile(spec,['3'],false)
    fault='scope'
    await assert.rejects(reconcile(spec,[],true),Denied)
    assert.equal(await savedCopy(spec),undefined)
    console.log('PASS legacy append, multi-batch interruption, incomplete delta, atomic retry and scope denial')
}finally{await db.close()}
