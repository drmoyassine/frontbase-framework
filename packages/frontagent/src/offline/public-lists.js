// The public page observes visibility before installing or importing the database.
import {switchKey,masterKey,enabled,changeKey} from './list-settings.js'

export function trackList(root,spec,install){
    if(!root.isConnected||!enabled()||window.top!==window||!navigator.locks||!window.IntersectionObserver)return
    const ar=spec.locale.startsWith('ar')
    let storage,timer,ready=false,opening=false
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
        const copy=await storage.savedCopy(spec)
        const now=Date.now()
        if(!enabled()||!root.isConnected||!copy||Number(copy.saved)>now||copy.payload.expires<=now)return hide()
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
            storage??=await import('./runtime/list-store.js')
            const count=await storage.reconcile(spec,ids,full||!ready)
            if(!root.isConnected||!enabled())return
            ready=true
            ids.forEach(id=>pending.delete(id))
            if(count)await updateLink()
            else if(count===0)hide()
        }catch(error){
            if(!root.isConnected||!enabled())return
            if(storage && error instanceof storage.Denied)hide()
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
