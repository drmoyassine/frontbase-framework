// Run at the workspace root with Node 22 after a frozen install.
// node --test docs/evidence/m4-sync-control.mjs
// Set M4_STORE_CONTROL=main for the c3405c00 store with the same test dependencies.
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {test} from 'node:test'
import assert from 'node:assert/strict'
const {buildSync}=createRequire(resolve('packages/console/package.json'))('esbuild')
const path='packages/frontagent/src/offline/store.ts'
const entry=process.env.M4_STORE_CONTROL==='main'
  ? {stdin:{contents:execFileSync('git',['show','c3405c00:'+path],{encoding:'utf8'}),
      loader:'ts',resolveDir:resolve('packages/frontagent/src/offline')}}
  : {entryPoints:[path]}
const {outputFiles}=buildSync({...entry,bundle:true,platform:'browser',format:'esm',target:'es2022',write:false})
const {OfflineStore}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
// Pause at the lock, query or batch boundary. No real storage or network access.
const deferred=()=>Promise.withResolvers()
function fixture(t){
 const calls=[]
 const o=new OfflineStore('demo',{close:async()=>{calls.push('closed')}, query:async()=>({rows:[]})}, {},async()=>{calls.push('exchange');return {more:false}})
 o.batch=async()=>[];o.pending=async()=>0;o.apply=async()=>{}
 t.after(()=>o.close())
 return {o,calls}
}
test('queued revocation releases lock without network and new instance may sync',async t=>{
 const {o,calls}=fixture(t), gate=deferred()
 let waiting=false,owner=false
 const original=Object.getOwnPropertyDescriptor(navigator,'locks')
 Object.defineProperty(navigator,'locks',{configurable:true,value:{async request(k,work){assert.equal(k,'fb-sync-demo');waiting=true;await gate.promise;assert(!owner);owner=true;try{return await work()}finally{owner=false}}}})
 t.after(()=>original?Object.defineProperty(navigator,'locks',original):delete navigator.locks)
 const first=o.sync()
 assert(waiting)
 o.close();o.close();assert.deepEqual(calls,[])
 await assert.rejects(o.sync(),/locked/)
 gate.resolve()
 await assert.rejects(first,/locked/)
 assert(!owner);assert.deepEqual(calls,['closed'])
 const next=fixture(t);await next.o.sync();assert.deepEqual(next.calls,['exchange'])
})
for (const step of ['query','batch'])test('account change during '+step+' prevents the outgoing batch',async t=>{
 const {o,calls}=fixture(t), gate=deferred(),entered=deferred()
 const hold=async()=>{entered.resolve();await gate.promise;return step==='query'?{rows:[]}:[]}
 if(step==='batch')o.batch=hold;else o.db.query=hold
 const p=o.sync();await entered.promise;o.close()
 assert.deepEqual(calls,[]);gate.resolve()
 await assert.rejects(p,/locked/);assert.deepEqual(calls,['closed'])
})
test('successful manual sync preserves timer scheduled by a later edit',async t=>{
 const {o,calls}=fixture(t),gate=deferred(),entered=deferred()
 const real=o.exchange
 o.exchange=async()=>{entered.resolve();await gate.promise;return real()}
 o.schedule();const original=o.syncTimer
 const p=o.sync();await entered.promise
 o.schedule();const next=o.syncTimer;assert.notEqual(original,next)
 gate.resolve();await p;assert.equal(o.syncTimer,next)
 await new Promise(ok=>setTimeout(ok,1100))
 assert.deepEqual(calls,['exchange','exchange']);assert.equal(o.syncTimer,undefined)
})
test('failed manual sync retains one scheduled retry',async t=>{
 const {o,calls}=fixture(t),real=o.exchange
 o.exchange=async()=>{o.exchange=real;calls.push('failure');throw Error('offline')}
 o.schedule();const retry=o.syncTimer
 await assert.rejects(o.sync(),/offline/);assert.equal(o.syncTimer,retry)
 await new Promise(ok=>setTimeout(ok,1100))
 assert.deepEqual(calls,['failure','exchange']);assert.equal(o.syncTimer,undefined)
})
