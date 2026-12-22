// Public, read-only list snapshots. Never accept row contents from the DOM.
// Served alongside the existing PGlite worker, independently of the chat UI.
import {switchKey,masterKey,enabled,changeKey} from './list-settings.js'
import { openStorage } from './browser-storage.js'
import { PGliteWorker } from './pg/worker/index.js'

const deviceKey = 'fb.records.device.v1'
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length
const keyOf = ({path,component,version}) => JSON.stringify([path,component,version])
const lock = fn => navigator.locks.request('frontbase:public-lists', fn)
// Only a random change token crosses tabs. Read rows again under the same lock.
const changed=()=>localStorage.setItem(changeKey,crypto.randomUUID())
const validSite=site=>typeof site==='string'&&/^[0-9a-f]{64}$/.test(site)
const matches=(a,b)=>a && a.publication===b.publication && a.locale===b.locale &&
    a.grant.site===b.grant.site && a.grant.revision===b.grant.revision
let connection
async function database(){
    if (!connection) connection = open().catch(error => { connection = undefined; throw error })
    return connection
}

async function open(){
    let device = localStorage.getItem(deviceKey)
    if (!device) {
        device = crypto.randomUUID()
        localStorage.setItem(deviceKey,device)
    }
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['public-lists-v1',location.origin,device])))
    const scope = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
    return openStorage({
        Client:PGliteWorker,scope,path:new URL('./db-worker.js',import.meta.url),name:'Frontbase public records',
        schema:'CREATE TABLE IF NOT EXISTS public_lists (scope text PRIMARY KEY, saved bigint NOT NULL, expires bigint NOT NULL, payload jsonb NOT NULL)'
    })
}

async function remove(db,condition,param){
    const result=await db.query('DELETE FROM public_lists WHERE '+condition+' RETURNING scope',[param])
    if(result.rows.length)changed()
}
// One statement means one worker exchange and durability barrier. A modifying
// CTE and its SELECT share a snapshot, so explicitly exclude removed scopes.
async function readCopies(db,key=null){
    const {rows}=await db.query(`
        WITH removed AS (
            DELETE FROM public_lists WHERE expires <= $1 OR saved > $1
                OR payload->'grant'->>'site' IS NULL RETURNING scope
        )
        SELECT payload,saved FROM public_lists
        WHERE ($2::text IS NULL OR scope=$2) AND scope NOT IN (SELECT scope FROM removed)
        UNION ALL SELECT NULL,NULL WHERE EXISTS (SELECT 1 FROM removed)
        ORDER BY saved DESC NULLS FIRST`,[Date.now(),key])
    if(rows[0]?.payload===null){
        rows.shift()
        changed()
    }
    return rows
}
const drop=(db,key)=>remove(db,'scope=$1',key)
export class Denied extends Error {}
async function verifySite(db,{grant,publication},knownSite){
    const url=new URL(grant.path,location.origin)
    if(!validSite(grant.site)||url.origin!==location.origin||url.pathname+url.search!==grant.path||url.hash)throw new Denied()
    const response=await fetch(url,{credentials:'omit',mode:'same-origin',cache:'no-store',redirect:'manual',
        signal:AbortSignal.timeout(20000),referrerPolicy:'no-referrer',headers:{'X-Frontbase-Offline':'records-scope-v1'}})
    if(response.status===429||response.status>=500)throw Error('Refresh unavailable')
    const site=response.headers.get('X-Frontbase-Offline-Site')
    if(response.status!==204||!validSite(site))throw new Denied()
    // A fresh, anonymous server response is authoritative even when this tab
    // was opened by a previous installation. Retire all its routes and locales.
    if(site!==knownSite)await remove(db,"payload->'grant'->>'site' IS DISTINCT FROM $1",site)
    if(site!==grant.site||response.headers.get('X-Site-Version')!==publication)throw new Denied()
}
async function request(spec,page,ids,checkpoint){
    const {grant,locale,publication}=spec
    const url=new URL(grant.path,location.origin)
    if(url.origin!==location.origin || url.pathname+url.search!==grant.path || url.hash) throw new Denied()
    const input={componentId:grant.component,versionId:grant.version,page,pageSize:ids?.length??grant.pageSize,
        sortColumn:'id',direction:'asc',filters:ids?[{column:'id',op:'in',value:ids}]:[]}
    const response=await fetch(url,{credentials:'omit',mode:'same-origin',cache:'no-store',redirect:'manual',
        signal:AbortSignal.timeout(20000),referrerPolicy:'no-referrer',
        headers:{'X-Frontbase-Offline':'records-v1','X-Frontbase-List':encodeURIComponent(JSON.stringify(input)),
            ...(checkpoint?{'X-Frontbase-Checkpoint':JSON.stringify(checkpoint)}:{})}})
    if(response.status===429 || response.status>=500) throw Error('Refresh unavailable')
    if(response.headers.get('X-Frontbase-Offline')!=='records-v1')throw new Denied()
    if(response.status===204&&validSite(checkpoint?.scope)&&checkpoint.revisions.every(validSite)&&
        response.headers.get('X-Frontbase-Checkpoint')===checkpoint.scope&&response.headers.get('X-Site-Version')===publication){
        return {records:[],total:ids.length,checkpoint}
    }
    if(response.status!==200)throw new Denied()
    const data=await response.json()
    const approved=data.grant
    if(data.publication!==publication || data.locale!==locale || !approved ||
        Object.keys(approved).some(k=>JSON.stringify(approved[k])!==JSON.stringify(grant[k])) ||
        Object.keys(grant).length!==Object.keys(approved).length ||
        !Number.isSafeInteger(data.total) || data.total<0 || data.total>grant.maxRows ||
        !Array.isArray(data.records) || data.records.length>input.pageSize ||
        data.records.some(r=>typeof r.id!=='string'||!r.id||ids&&!ids.includes(r.id)||
            Object.keys(r.values).some(k=>!grant.fields.includes(k))))throw new Denied()
    return data
}

// Checkpoints are positional, like the IDs in the fixed, bounded request.
// Decode the entire batch before changing the candidate. An unchanged revision
// requires the corresponding existing row. A null revision is a removal.
function mergeViewed(batch,data,prior,current,revisions){
    const rows=new Map(data.records.map(row=>[row.id,row]))
    const next=data.checkpoint
    if(rows.size!==data.records.length)throw Error('Duplicate offline row')
    if(next===undefined){
        // Compatibility with servers that return complete batches. Never mix a
        // partial delta and an old server response in the same refresh.
        if(prior.scope||data.total!==rows.size)throw Error('Missing checkpoint')
        for(const id of batch)current.delete(id)
        for(const row of data.records)current.set(row.id,row)
        return null
    }
    if(!validSite(next?.scope)||prior.scope&&next.scope!==prior.scope)throw new Denied()
    if(!Array.isArray(next.revisions)||next.revisions.length!==batch.length||
        next.revisions.filter(Boolean).length!==data.total)throw Error('Incomplete checkpoint')
    const updates=batch.map((id,index)=>{
        const value=next.revisions[index],row=rows.get(id)
        if(value===null&&!row)return
        if(!validSite(value))throw Error('Invalid revision')
        if(row)return row
        if(value!==prior.revisions[index]||!current.has(id))throw Error('Missing changed row')
        return current.get(id)
    })
    batch.forEach((id,index)=>{
        current.delete(id)
        revisions.delete(id)
        if(updates[index]){
            current.set(id,updates[index])
            revisions.set(id,next.revisions[index])
        }
    })
    return next.scope
}

// Read pages outside the transaction. Never replace a complete copy with a
// partial response, even on a timeout or a change to the published version.
export async function reconcile(spec,seen,full,viewer=false){
    return lock(async()=>{
        if(!enabled())return
        const db=await database()
        const [copy]=await readCopies(db,keyOf(spec.grant))
        return reconcileLocked(db,spec,seen,full,viewer,copy)
    })
}

// Reuse a copy only while its original Web Lock is held. Network reads never
// run inside a database transaction. Recheck expiry after any wait.
async function reconcileLocked(db,spec,seen,full,viewer,copy,knownSite){
    if(!enabled())return
    const {grant,publication,locale}=spec
    const key=keyOf(grant)
    const old=copy && Number(copy.saved)<=Date.now() && copy.payload.expires>Date.now()?copy.payload:undefined
    const same=matches(old,spec)
    // A viewer can only refresh the exact version it read. A stale page must
    // never delete a newer copy on a grant or publication mismatch.
    if(viewer&&!same)return 0
    const previous=same?old.records:[]
    const current=new Map(previous.map(r=>[r.id,r]))
    let checkpoint
    const saved=Date.now()
    const expires=saved+grant.maxAgeMinutes*60000
    try{
        await verifySite(db,spec,knownSite)
        if(grant.coverage==='pinned'){
            current.clear()
            // Count UTF-8 JSON once per page, including separators. Keep the
            // final size check below for both pinned and viewed snapshots.
            let total,used=2
            for(let page=0;page===0 || page*grant.pageSize<total;page++){
                const data=await request(spec,page)
                total??=data.total
                if(total!==data.total || !data.records.length&&current.size!==total)throw Error('List changed')
                if(data.records.length)used+=bytes(data.records)-2+(current.size?1:0)
                if(used>grant.maxBytes)throw Error('List exceeds limit')
                for(const r of data.records){
                    if(current.has(r.id))throw Error('List changed')
                    current.set(r.id,r)
                }
            }
            if(current.size!==total)throw Error('Incomplete list')
        }else{
            const last=same&&old.checkpoint
            const revisions=new Map()
            let scope=null,legacy=false
            if(validSite(last?.scope)&&Array.isArray(last.revisions)&&last.revisions.length===previous.length&&
                last.revisions.every(validSite)){
                scope=last.scope
                previous.forEach((r,i)=>revisions.set(r.id,last.revisions[i]))
            }
            // A pre-checkpoint copy needs a complete revalidation on first use.
            // An explicit null records a completed legacy refresh. Append only
            // newly viewed IDs until the next full check negotiates support again.
            const legacyAppend=!full&&last===null
            const ids=[...new Set([...(full||(!scope&&!legacyAppend)?current.keys():[]),...seen])].slice(-grant.maxRows)
            if(!ids.length)return
            for(let i=0;i<ids.length;i+=grant.pageSize){
                const batch=ids.slice(i,i+grant.pageSize)
                const prior={scope,revisions:batch.map(id=>revisions.get(id)??null)}
                const data=await request(spec,0,batch,legacyAppend?undefined:prior)
                if(legacy&&data.checkpoint!==undefined)throw Error('Server changed during refresh')
                scope=mergeViewed(batch,data,prior,current,revisions)
                legacy=!scope
            }
            checkpoint=scope?{scope,revisions:[...current.keys()].slice(-grant.maxRows).map(id=>revisions.get(id))}:null
        }
    }catch(error){
        if(error instanceof Denied&&same)await drop(db,key)
        throw error
    }
    if(!enabled()||Date.now()>=expires||Date.now()<saved)return
    if(viewer&&Date.now()>=old.expires){await drop(db,key);return 0}
    const records=[...current.values()].slice(-grant.maxRows)
    if(!records.length){await drop(db,key);return 0}
    if(bytes(records)>grant.maxBytes)throw Error('List exceeds limit')
    // Incremental additions cannot extend the lifetime of older rows.
    const deadline=same && !full && grant.coverage==='viewed'?Math.min(expires,old.expires):expires
    if(deadline<=Date.now()){await drop(db,key);return 0}
    // One JSONB row, one durable transaction. No cursor can advance ahead of
    // a changed value or survive a rolled-back deletion.
    const payload=JSON.stringify({publication,locale,grant,records,checkpoint,expires:deadline})
    await db.transaction(async tx=>{
        await tx.query('INSERT INTO public_lists(scope,saved,expires,payload) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(scope) DO UPDATE SET saved=excluded.saved,expires=excluded.expires,payload=excluded.payload',
            [key,saved,deadline,payload])
        // Hard device limit even if the deployment configures many lists.
        await tx.exec('DELETE FROM public_lists WHERE scope IN (SELECT scope FROM (SELECT scope,sum(octet_length(payload::text)) OVER (ORDER BY saved DESC,scope) AS used FROM public_lists) t WHERE used>33554432)')
    })
    changed()
    return records.length
}

export async function savedCopy(spec){
    return lock(async()=>{
        const db=await database()
        const copy=(await db.query('SELECT payload,saved FROM public_lists WHERE scope=$1',[keyOf(spec.grant)])).rows[0]
        return matches(copy?.payload,spec)?copy:undefined
    })
}

export async function showRecords(){
    const ar=location.hash.startsWith('#ar')
    document.documentElement.lang=ar?'ar':'en'
    document.documentElement.dir=ar?'rtl':'ltr'
    const el=(name,text)=>{const node=document.createElement(name);node.textContent=text;return node}
    const title=ar?'السجلات المحفوظة':'Saved records'
    document.title=title
    const status=el('p','')
    status.setAttribute('role','status')
    const search=el('input','')
    search.type='search'
    search.placeholder=ar?'ابحث في السجلات المحفوظة':'Search saved records'
    search.setAttribute('aria-label',search.placeholder)
    const content=el('section','')
    const refresh=el('button',ar?'تحديث':'Refresh')
    const clear=el('button',ar?'مسح السجلات وإيقاف الحفظ':'Clear records and stop saving')
    document.body.replaceChildren(el('h1',title),status,search,refresh,clear,content)
    let items=[],expiry,generation=0,loading=false,dirty=false
    function paint(){
        content.replaceChildren()
        if(!enabled())return
        const q=search.value.toLowerCase()
        for(const {payload,saved} of items){
            if(payload.expires<=Date.now()||Number(saved)>Date.now())continue
            const {grant,locale,records}=payload
            const section=el('article','')
            section.lang=locale
            section.dir=locale.startsWith('ar')?'rtl':'ltr'
            section.append(el('h2',grant.path+' · '+grant.component),
                el('small',new Date(Number(saved)).toLocaleString(locale)+' · '+records.length+(ar?' على الجهاز':' on device')))
            const list=el('ul','')
            for(const {values} of records){
                const text=Object.values(values).join(' · ')
                if(text.toLowerCase().includes(q))list.append(el('li',text))
            }
            if(list.childElementCount){section.append(list);content.append(section)}
        }
    }
    async function load(sync){
        const current=++generation
        loading=true
        dirty=false
        clearTimeout(expiry)
        content.replaceChildren()
        items=[]
        status.textContent=ar?'جارٍ التحميل…':'Loading…'
        try{
            clear.disabled=localStorage.getItem(masterKey)==='1'
            if(!enabled()){
                clear.textContent=ar?'السماح بالحفظ':'Allow saving'
                status.textContent=ar?'الحفظ متوقف':'Saving is off'
                return
            }
            clear.textContent=ar?'مسح السجلات وإيقاف الحفظ':'Clear records and stop saving'
            let saved
            let failed=false
            const handleFailure=error=>{if(!(error instanceof Denied))failed=true}
            if(sync && navigator.onLine){
                // Refresh the first list using the snapshot we already need for
                // enumeration. Release between lists so other tabs can make progress.
                const rest=await lock(async()=>{
                    const db=await database()
                    const copies=await readCopies(db)
                    if(!copies.length||current!==generation)return []
                    const first=copies[0]
                    const site=first.payload.grant.site
                    const knownSite=copies.every(c=>c.payload.grant.site===site)?site:undefined
                    await reconcileLocked(db,first.payload,[],true,true,first,knownSite).catch(handleFailure)
                    // Read back before releasing the last lock. A queued tab
                    // can spend its entire network timeout holding the next one.
                    if(copies.length===1)saved=await readCopies(db)
                    return copies.slice(1)
                })
                for(const [index,{payload}] of rest.entries()){
                    if(current!==generation)return
                    await lock(async()=>{
                        if(current!==generation||!enabled())return
                        const db=await database()
                        const [copy]=await readCopies(db,keyOf(payload.grant))
                        await reconcileLocked(db,payload,[],true,true,copy).catch(handleFailure)
                        if(index===rest.length-1)saved=await readCopies(db)
                    })
                }
                saved??=[]
            }else saved=await lock(async()=>readCopies(await database()))
            if(current!==generation||!enabled())return
            items=saved
            status.textContent=failed?(ar?'تعذر التحديث. قد تكون البيانات قديمة.':'Refresh failed. Saved data may be out of date.')
                :ar?'نسخ محلية للقراءة فقط':'Read-only copies on this device'
            if(!items.length)status.textContent=ar?'لا توجد سجلات محفوظة':'No saved records'
            paint()
            if(items.length)expiry=setTimeout(()=>void load(false),Math.max(0,Math.min(...items.map(x=>x.payload.expires))-Date.now()))
        }catch{if(current===generation)status.textContent=ar?'التخزين غير متاح':'Storage unavailable'}
        finally{
            if(current===generation){
                loading=false
                if(dirty)void load(false)
            }
        }
    }
    search.oninput=paint
    clear.onclick=async()=>{
        generation++
        items=[]
        content.replaceChildren()
        if(enabled()){
            localStorage.setItem(switchKey,'1')
            await lock(async()=>{await (await database()).exec('DELETE FROM public_lists')})
        }else localStorage.removeItem(switchKey)
        await load(false)
    }
    refresh.onclick=()=>void load(true)
    window.addEventListener('online',()=>void load(true))
    window.addEventListener('storage',event=>{
        if(!event.key||event.key===masterKey||event.key===switchKey)void load(false)
        else if(event.key===changeKey){
            if(loading)dirty=true
            else void load(false)
        }
    })
    document.addEventListener('visibilitychange',()=>{
        if(document.visibilityState!=='visible')return
        // Suspended tabs can miss a timer. Hide expired copies before touching storage.
        paint()
        if(!loading)void load(false)
    })
    window.addEventListener('pageshow',e=>{if(e.persisted)void load(true)})
    await load(true)
}
