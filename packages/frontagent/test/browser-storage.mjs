import assert from 'node:assert/strict'
import {openStorage} from '../src/offline/browser-storage.js'

// Exercise the worker lifecycle independently of the integrated Chrome suite.
const workers=[]
const original=globalThis.Worker
class WorkerStub extends EventTarget {
    constructor(path,options){
        super()
        assert.equal(options.type,'module')
        workers.push(this)
    }
    terminate(){this.terminated=true}
}
class Client {
    constructor(worker,{id,meta}){
        this.worker=worker
        this.id=id
        this.scope=meta.scope
        this.waitReady=Promise.resolve()
    }
    async exec(sql){this.worker.schema=sql}
    async query(){return [this.id,this.scope]}
    async transaction(fn){return fn(this)}
    async close(){this.worker.terminate()}
}
try{
    globalThis.Worker=WorkerStub
    const options={Client,path:'db-worker.js',scope:'a'.repeat(64),schema:'public',name:'fixture'}
    await assert.rejects(openStorage({...options,scope:'invalid'}),/partition/)
    assert.equal(workers.length,0)
    const publicDb=await openStorage(options)
    const privateDb=await openStorage({...options,scope:'b'.repeat(64),schema:'private'})
    assert.deepEqual(Object.keys(publicDb).sort(),['close','exec','query','transaction'])
    assert.deepEqual(await publicDb.query(),['fb-offline-v1-'+options.scope,options.scope])
    assert.deepEqual(await privateDb.transaction(tx=>tx.query()),['fb-offline-v1-'+'b'.repeat(64),'b'.repeat(64)])
    assert.deepEqual(workers.map(w=>w.schema),['public','private'])
    await publicDb.close()
    assert.ok(workers[0].terminated&&!workers[1].terminated)
    await privateDb.close()
    for(const Broken of [
        class {constructor(){throw Error('constructor failure')}},
        class extends Client {async exec(){throw Error('schema failure')}},
        class extends Client {
            constructor(...args){
                super(...args)
                this.waitReady=new Promise(()=>{})
                queueMicrotask(()=>this.worker.dispatchEvent(new Event('error')))
            }
        }
    ]){
        await assert.rejects(openStorage({...options,Client:Broken}),/failure|Unable to start/)
        assert.ok(workers.at(-1).terminated)
    }
    console.log('PASS separate partitions, bound storage methods and failed worker cleanup')
}finally{
    if(original===undefined)delete globalThis.Worker
    else globalThis.Worker=original
}
