// Run after building @frontbase/edge-core. Only the installer can stage these files.
import assert from 'node:assert/strict'
import {offlineFallback} from '../dist/sw.js'

const origin='https://example.test'
const base='/frontbase-admin/'
const prefix=base+'frontagent/offline-db/'
const path=prefix+'runtime-'+'a'.repeat(32)+'/pg/pglite.data'
const bundle='frontbase-offline-v1-records-00000000-0000-4000-8000-000000000001'
const savedFetch=globalThis.fetch, savedCaches=globalThis.caches
let installed=true, headers={}, reads=0
globalThis.caches={
    async match(key,{cacheName}){
        if(installed&&cacheName==='frontbase-offline-index-v1'&&key===origin+base+'.offline-records')
            return new Response(bundle)
        if(cacheName===bundle&&key===origin+path)return new Response('stored',{headers})
    }
}
globalThis.fetch=async()=>{reads++;return new Response('denied',{status:403})}
const request=(url,options)=>offlineFallback(new Request(origin+url,options),origin)
try{
    assert.equal(await (await request(path)).text(),'stored')
    assert.equal(reads,0)
    for(const url of [path.replace('aaaa','bbbb'),prefix+'db-worker.js',prefix+'public-lists.js',
        base+'frontagent/records.html']){
        assert.equal((await request(url)).status,403,url)
    }
    assert.equal(request(path+'?v=1'),undefined)
    assert.equal(request('/explore/'),undefined)
    for(const name of ['X-Frontbase-Offline','X-Frontbase-List','Authorization','Range','X-Project-Id']){
        assert.equal(request(path,{headers:{[name]:'test'}}),undefined)
    }
    for(const policy of ['private','no-store']){
        headers={'Cache-Control':policy}
        assert.equal((await request(path)).status,403)
    }
    headers={}
    installed=false
    assert.equal((await request(path)).status,403)
    console.log('PASS immutable installed assets, version misses, protected requests and network denials')
}finally{
    globalThis.fetch=savedFetch
    if(savedCaches===undefined)delete globalThis.caches
    else globalThis.caches=savedCaches
}
