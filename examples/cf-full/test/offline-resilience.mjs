// Invoked by offline-checkpoints.mjs --resilience. The source and browser
// store are real. Only this temporary origin's clock and quota are controlled.
import assert from 'node:assert/strict'

export async function checkResilience({first,seed,launch,copies,reload,connectivity,origin,base,calls,current}){
    const day=86400000
    const viewer=origin+base+'records.html#'
    const offlineAt=async(when,lang,expired=false)=>{
        await launch('A',true)
        const {context,tab}=current()
        await context.clock.setFixedTime(new Date(when))
        if(!expired)return reload(lang)
        await tab.goto(viewer+lang)
        await tab.getByText(/No saved records|لا توجد سجلات/).waitFor()
        assert.equal(await tab.locator('li').count(),0)
        assert.deepEqual(await copies(),[undefined,undefined])
    }
    first.replace('long',['title'],100,'viewed',7*1440)
    const earliest=Date.now()
    const before=await seed('A')
    const start=Math.max(...before.map(v=>Number(v.saved)))
    // A partial append keeps the earliest authorized expiry.
    for(const copy of before){
        assert.equal(copy.payload.grant.maxAgeMinutes,7*1440)
        assert.ok(copy.payload.expires>=earliest+7*day&&copy.payload.expires<=Number(copy.saved)+7*day)
    }
    const last=calls.length
    await first.data.exec("UPDATE institutions SET title='After outage' WHERE id=1")
    first.approve('بعد الانقطاع')
    for(const [hours,lang] of [[24,'en'],[144,'ar']]){
        await offlineAt(start+hours*3600000,lang)
        assert.deepEqual(await copies(),before)
        assert.equal(calls.length,last)
        if(hours===24)await current().context.close()
    }
    await connectivity(false)
    const {tab,cdp,context}=current()
    await tab.getByText('بعد الانقطاع',{exact:true}).waitFor()
    assert.equal(await tab.getByText('After outage',{exact:true}).count(),1)
    const updated=await copies()
    for(const copy of updated)assert.ok(Number(copy.saved)>=start+6*day)
    console.log('PASS 24 h and 144 h disconnected restarts, EN/AR catch-up')

    // Isolate real Chromium quota enforcement from the injected transaction
    // fault exercised by the full matrix. Never fill a disk to trigger failure.
    assert.ok(cdp,'This storage test needs Chromium')
    const {usage}=await cdp.send('Storage.getUsageAndQuota',{origin})
    const budget=usage+512*1024
    await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:budget})
    try{
        const result=await tab.evaluate(async()=>{
            const cache=await caches.open('test-quota')
            try{
                await cache.put('/p21-large',new Response(crypto.getRandomValues(new Uint8Array(65536)).buffer))
                await cache.put('/p21-larger',new Response(new Uint8Array(8*1024*1024)))
                return 'unexpected success'
            }catch(e){return e.name}
        })
        console.log('Chromium quota',budget,result)
        assert.equal(result,'QuotaExceededError')
        assert.deepEqual(await copies(),updated)
    }finally{
        await cdp.send('Storage.overrideQuotaForOrigin',{origin})
        await tab.evaluate(()=>caches.delete('test-quota'))
    }
    await context.close()
    await offlineAt(start+12*day,'en')
    assert.deepEqual(await copies(),updated)
    await current().context.close()
    console.log('PASS real origin pressure, retained rows and checkpoints after restart')
    for(const [when,lang] of [[start+14*day,'ar'],[start+day,'en']]){
        await offlineAt(when,lang,true)
        await current().context.close()
    }
    console.log('PASS expired copies purged in both languages, no revival on clock rollback')

    const {publication,plan,hash}=first
    const original=(await publication.active()).pointer
    const draft=structuredClone(plan)
    draft.templates[0].title='Alternate publication'
    const nextHash=await publication.prepare(draft,new Date().toISOString())
    assert.notEqual(nextHash,hash)
    const initial=await seed('A')
    const publish=async(hash,expected)=>{
        const pointer=await publication.publish(hash,expected,new Date().toISOString())
        assert.equal(pointer.hash,hash)
        assert.equal(pointer.generation,expected.generation+1)
        return pointer
    }
    const transition=async(target,expected,lang)=>{
        await launch('A',true)
        await reload(lang)
        const old=await copies()
        assert.ok(old.every(v=>v.payload.publication===expected.hash))
        const pointer=await publish(target,expected)
        assert.equal(await publication.publish(expected.hash,expected,new Date().toISOString()),null)
        const since=calls.length
        await connectivity(false)
        await current().tab.getByText(/No saved records|لا توجد سجلات/).waitFor()
        assert.ok(calls.slice(since).length>0)
        assert.deepEqual(await copies(),[undefined,undefined])
        await current().context.close()
        return pointer
    }
    const next=await transition(nextHash,original,'en')
    // Keep ID 1 first in the source sort so a different visible row does
    // not join the retained set while switching publication versions.
    await first.data.exec("UPDATE institutions SET title='A live after change' WHERE id=1")
    first.approve('ترجمة جديدة')
    await seed('A')
    await transition(hash,next,'ar')
    const restored=await seed('A')
    assert.deepEqual(restored.map(r=>r.payload.grant),initial.map(r=>r.payload.grant))
    assert.ok(restored.every(r=>r.payload.publication===hash))
    assert.deepEqual(restored.map(r=>r.payload.records.find(v=>v.id==='1').values.title),['A live after change','ترجمة جديدة'])
    console.log('PASS A/B/A publication rollback, stale publish rejected, live EN/AR edits retained')
}
