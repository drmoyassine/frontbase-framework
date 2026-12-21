import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectResource} from './m6-resource-policy.mjs'

for (const language of ['en','ar']) {
  const scope = {deployment:'test',tenant:'a',project:'b',account:'c',device:'d',resource:'r',language,revision:'1'}
  const base = {...scope,kind:'savedView',issuedAt:50,maxAgeMs:100,allowedFields:['title']}
  const context = {...scope,authorized:true,cloud:false,impersonating:false}
  const copy = {...scope,fields:['title'],mode:'snapshot'}
  const check = (d={},c={},g={},now=100) => inspectResource({...base,...g},{...context,...c},{...copy,...d},now)
  test(language+' existing configurations and server-only operations',()=>{
    assert.equal(inspectResource().mode,'online')
    for(const kind of ['application','upload','booking','inquiry','publish','translate','workflow','constructor'])
      assert.equal(check({},{},{kind}).readable,false)
  })
  test(language+' snapshot field and expiry boundaries',()=>{
    assert.deepEqual(check().fields,['title'])
    assert.equal(check().status,'local')
    assert.equal(check({fields:['title','secret']}).readable,false)
    assert.equal(check({mode:'sync'}).readable,false)
    assert.equal(check({},{},{},149).readable,true)
    for(const t of [0,150,NaN]) assert.equal(check({},{},{},t).status,'expired')
    assert.equal(check({mode:'online'}).clearLocal,true)
    assert.equal(check({mode:'device'},{},{kind:'preference'}).deletion,'remove-device-copy')
  })
  test(language+' authority and scope changes lock access',()=>{
    for(const k of Object.keys(scope)){
      assert.equal(check({[k]:'other'}).readable,false)
      assert.equal(check({},{[k]:'other'}).readable,false)
    }
    for(const c of [{authorized:false},{cloud:true},{impersonating:true}]) assert.equal(check({},c).readable,false)
  })
  test(language+' a receipt must match the saved edit',()=>{
    const receipt={...scope,operation:'x',accepted:true}
    const sync=(patch={})=>check({mode:'sync',operation:'x',...patch},{},{kind:'note'})
    assert.equal(sync().status,'pending')
    assert.equal(sync({receipt}).status,'synced')
    for(const k of [...Object.keys(scope),'operation','accepted'])
      assert.equal(sync({receipt:{...receipt,[k]:'different'}}).status,'pending')
    assert.equal(sync({receipt,conflict:true}).status,'conflicted')
    assert.equal(sync({receipt,rejected:true}).status,'rejected')
    assert.equal(sync().replay,false)
  })
}
