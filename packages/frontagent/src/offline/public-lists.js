// Public, read-only list snapshots. Never accept row contents from the DOM.
// Served alongside the existing PGlite worker, independently of the chat UI.
import { PGliteWorker } from './pg/worker/index.js'

const switchKey = 'fb.offline.v1.records.disabled'
const masterKey = 'fb.offline.v1.public.disabled'
const deviceKey = 'fb.records.device.v1'
const enabled = () => localStorage.getItem(masterKey) !== '1' && localStorage.getItem(switchKey) !== '1'
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length
const keyOf = ({path,component,version}) => JSON.stringify([path,component,version])
const lock = fn => navigator.locks.request('frontbase:public-lists', fn)
// Only a random change token crosses tabs. Read rows again under the same lock.
const changeKey='fb.records.changed.v1'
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
    const worker = new Worker(new URL('./db-worker.js',import.meta.url),{type:'module',name:'Frontbase public records'})
    const db = new PGliteWorker(worker,{id:'fb-offline-v1-'+scope,meta:{scope}})
    let timer
    try {
        await Promise.race([db.waitReady,new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('Storage unavailable')),30000)
            worker.addEventListener('error',()=>reject(Error('Storage unavailable')),{once:true})
        })])
        await db.exec('CREATE TABLE IF NOT EXISTS public_lists (scope text PRIMARY KEY, saved bigint NOT NULL, expires bigint NOT NULL, payload jsonb NOT NULL)')
        return db
    } catch(error) { worker.terminate(); throw error }
    finally { clearTimeout(timer) }
}

async function remove(db,condition,param){
    const result=await db.query('DELETE FROM public_lists WHERE '+condition+' RETURNING scope',[param])
    if(result.rows.length)changed()
}
async function prune(db){
    await remove(db,"expires <= $1 OR saved > $1 OR payload->'grant'->>'site' IS NULL",Date.now())
}
const drop=(db,key)=>remove(db,'scope=$1',key)
class Denied extends Error {}
async function verifySite(db,{grant,publication}){
    const url=new URL(grant.path,location.origin)
    if(!validSite(grant.site)||url.origin!==location.origin||url.pathname+url.search!==grant.path||url.hash)throw new Denied()
    const response=await fetch(url,{credentials:'omit',mode:'same-origin',cache:'no-store',redirect:'manual',
        signal:AbortSignal.timeout(20000),referrerPolicy:'no-referrer',headers:{'X-Frontbase-Offline':'records-scope-v1'}})
    if(response.status===429||response.status>=500)throw Error('Refresh unavailable')
    const site=response.headers.get('X-Frontbase-Offline-Site')
    if(response.status!==204||!validSite(site))throw new Denied()
    // A fresh, anonymous server response is authoritative even when this tab
    // was opened by a previous installation. Retire all its routes and locales.
    await remove(db,"payload->'grant'->>'site' IS DISTINCT FROM $1",site)
    if(site!==grant.site||response.headers.get('X-Site-Version')!==publication)throw new Denied()
}
async function request(spec,page,ids){
    const {grant,locale,publication}=spec
    const url=new URL(grant.path,location.origin)
    if(url.origin!==location.origin || url.pathname+url.search!==grant.path || url.hash) throw new Denied()
    const input={componentId:grant.component,versionId:grant.version,page,pageSize:ids?.length??grant.pageSize,
        sortColumn:'id',direction:'asc',filters:ids?[{column:'id',op:'in',value:ids}]:[]}
    const response=await fetch(url,{credentials:'omit',mode:'same-origin',cache:'no-store',redirect:'manual',
        signal:AbortSignal.timeout(20000),referrerPolicy:'no-referrer',
        headers:{'X-Frontbase-Offline':'records-v1','X-Frontbase-List':encodeURIComponent(JSON.stringify(input))}})
    if(response.status===429 || response.status>=500) throw Error('Refresh unavailable')
    if(response.status!==200 || response.headers.get('X-Frontbase-Offline')!=='records-v1') throw new Denied()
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

// Read pages outside the transaction. Never replace a complete copy with a
// partial response, even on a timeout or a change to the published version.
async function reconcile(spec,seen=[],full=false,viewer=false){
    return lock(async()=>{
        if(!enabled())return
        const db=await database()
        await prune(db)
        const {grant,publication,locale}=spec
        const key=keyOf(grant)
        const old=(await db.query('SELECT payload FROM public_lists WHERE scope=$1',[key])).rows[0]?.payload
        const same=matches(old,spec)
        // A viewer can only refresh the exact version it read. A stale page must
        // never delete a newer copy on a grant or publication mismatch.
        if(viewer&&!same)return 0
        const previous=same?old.records:[]
        const current=new Map(previous.map(r=>[r.id,r]))
        const saved=Date.now()
        const expires=saved+grant.maxAgeMinutes*60000
        try{
            await verifySite(db,spec)
            if(grant.coverage==='pinned'){
                current.clear()
                let total
                for(let page=0;page===0 || page*grant.pageSize<total;page++){
                    const data=await request(spec,page)
                    total??=data.total
                    if(total!==data.total || !data.records.length&&current.size!==total)throw Error('List changed')
                    for(const r of data.records)current.set(r.id,r)
                    if(bytes([...current.values()])>grant.maxBytes)throw Error('List exceeds limit')
                }
                if(current.size!==total)throw Error('Incomplete list')
            }else{
                const ids=[...new Set([...(full?current.keys():[]),...seen])].slice(-grant.maxRows)
                if(!ids.length)return
                for(let i=0;i<ids.length;i+=grant.pageSize){
                    const batch=ids.slice(i,i+grant.pageSize)
                    const data=await request(spec,0,batch)
                    for(const id of batch)current.delete(id)
                    for(const r of data.records)current.set(r.id,r)
                }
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
        const payload=JSON.stringify({publication,locale,grant,records,expires:deadline})
        await db.transaction(async tx=>{
            await tx.query('INSERT INTO public_lists(scope,saved,expires,payload) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(scope) DO UPDATE SET saved=excluded.saved,expires=excluded.expires,payload=excluded.payload',
                [key,saved,deadline,payload])
            // Hard device limit even if the deployment configures many lists.
            await tx.exec('DELETE FROM public_lists WHERE scope IN (SELECT scope FROM (SELECT scope,sum(octet_length(payload::text)) OVER (ORDER BY saved DESC,scope) AS used FROM public_lists) t WHERE used>33554432)')
        })
        changed()
        return records.length
    })
}

export function trackList(root,spec,install){
    if(!root.isConnected||!enabled()||window.top!==window||!navigator.locks||!window.IntersectionObserver)return
    const ar=spec.locale.startsWith('ar')
    let timer,ready=false,opening=false
    const seen=new Set(), pending=new Set(), visible=new Map()
    const link=document.createElement('a')
    link.href='/frontbase-admin/frontagent/records.html#'+encodeURIComponent(spec.locale)
    link.lang=spec.locale
    link.dir=ar?'rtl':'ltr'
    link.style.cssText='display:block;font-size:.875rem;margin-block:.75rem;text-decoration:underline'
    let deadline,expiry
    function hide(){
        clearTimeout(expiry)
        link.remove()
        delete link.dataset.savedCount
    }
    async function updateLink(){
        if(!enabled()||!root.isConnected)return hide()
        const copy=await lock(async()=>{
            const db=await database()
            return (await db.query('SELECT payload,saved FROM public_lists WHERE scope=$1',[keyOf(spec.grant)])).rows[0]
        })
        const now=Date.now()
        if(!enabled()||!root.isConnected||!matches(copy?.payload,spec)||Number(copy.saved)>now||copy.payload.expires<=now)return hide()
        deadline=copy.payload.expires
        clearTimeout(expiry)
        expiry=setTimeout(hide,deadline-now)
        link.dataset.savedCount=String(copy.payload.records.length)
        link.textContent=ar?'السجلات المحفوظة على هذا الجهاز':'Saved records on this device'
        if(!link.isConnected)root.after(link)
    }
    function peer(event){
        if(event.key&&![changeKey,switchKey,masterKey].includes(event.key))return
        if(!enabled()||event.key!==changeKey){
            hide()
            ready=false
            seen.clear()
            pending.clear()
        }else if(ready)void updateLink().catch(hide)
    }
    window.addEventListener('storage',peer)
    async function sync(full){
        if(!enabled()||!root.isConnected||!navigator.onLine||opening)return
        if(!ready&&!pending.size&&spec.grant.coverage==='viewed')return
        opening=true
        link.setAttribute('aria-busy','true')
        const ids=[...pending]
        try{
            if(!ready)await install()
            const count=await reconcile(spec,ids,full||!ready)
            if(!root.isConnected||!enabled())return
            ready=true
            ids.forEach(id=>pending.delete(id))
            if(count)await updateLink()
            else if(count===0)hide()
        }catch(error){
            if(!root.isConnected||!enabled())return
            if(error instanceof Denied)hide()
            else if(spec.grant.coverage==='pinned'){
                link.textContent=ar?'تعذّر تحديث النسخة المحفوظة':'Offline copy could not be refreshed'
                if(!link.isConnected)root.after(link)
            }
        }finally{
            opening=false
            link.setAttribute('aria-busy','false')
            if(root.isConnected&&[...pending].some(id=>!ids.includes(id)))schedule()
        }
    }
    function schedule(){clearTimeout(timer);timer=setTimeout(()=>void sync(false),200)}
    function collect(){
        if(deadline&&Date.now()>=deadline)hide()
        if(document.visibilityState!=='visible'||!enabled())return
        for(const id of visible.values())if(!seen.has(id)){
            seen.add(id);pending.add(id);schedule()
            if(seen.size>spec.grant.maxRows)seen.delete(seen.values().next().value)
            if(pending.size>spec.grant.maxRows)pending.delete(pending.values().next().value)
        }
    }
    const io=new IntersectionObserver(entries=>{
        for(const entry of entries){
            if(entry.isIntersecting && entry.intersectionRect.width>0 && entry.intersectionRect.height>0){
                const row=entry.target.closest('[data-fb-list-id],[data-fb-record-key]')
                const id=row?.dataset.fbListId||row?.dataset.fbRecordKey
                if(id && id.length<=128 && getComputedStyle(entry.target).visibility==='visible')visible.set(entry.target,id)
            }else visible.delete(entry.target)
        }
        collect()
    })
    function observe(){
        io.disconnect()
        visible.clear()
        if(spec.grant.coverage==='pinned')return
        for(const row of root.querySelectorAll('[data-fb-list-id],[data-fb-record-key]')){
            if(row.closest('[data-react-component],[data-fb-hydrate]')!==root)continue
            if(row.hasAttribute('data-fb-record-key')){
                for(const child of row.children)io.observe(child)
            }else io.observe(row)
        }
    }
    const changes=new MutationObserver(observe)
    changes.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['data-fb-list-id','data-fb-record-key']})
    observe()
    document.addEventListener('visibilitychange',collect)
    const reconnect=()=>void sync(true)
    window.addEventListener('online',reconnect)
    const removal=new MutationObserver(()=>{
        if(root.isConnected)return
        clearTimeout(timer)
        removal.disconnect()
        io.disconnect()
        changes.disconnect()
        hide()
        window.removeEventListener('storage',peer)
        document.removeEventListener('visibilitychange',collect)
        window.removeEventListener('online',reconnect)
    })
    removal.observe(document.body,{childList:true,subtree:true})
    if(spec.grant.coverage==='pinned')void sync(true)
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
            const read=()=>lock(async()=>{
                const db=await database()
                await prune(db)
                return (await db.query('SELECT payload,saved FROM public_lists ORDER BY saved DESC')).rows
            })
            let failed=false
            if(sync && navigator.onLine){
                for(const {payload} of await read()){
                    if(current!==generation)return
                    try{await reconcile(payload,[],true,true)}
                    catch(error){if(!(error instanceof Denied))failed=true}
                }
            }
            const saved=await read()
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
