import {useEffect,useState} from 'react'
import {api} from '../api/client'

type Mode='inherit'|'off'|'viewed'|'pinned'
type Scope={source:string;table:string;schema?:string;view?:string}
type Coverage={revision:number;canPin:boolean;disabled:boolean;mode:Mode;rules:{
    path:string;component:string;version:string;fields:string[];coverage:Exclude<Mode,'inherit'>
    maxRows:number;maxBytes:number;maxAgeMinutes:number
}[]}
const labels={off:'Saving off',viewed:'Viewed records only',pinned:'Keep full list on device'}

export default function OfflineCoverage(scope:Scope){
    const [open,setOpen]=useState(false)
    const path='/offline-coverage/?'+new URLSearchParams({source:scope.source,table:scope.table,
        ...(scope.schema&&{schema:scope.schema}),...(scope.view&&{view:scope.view})})
    return <details className="border-b px-4 py-2 text-sm" onToggle={e=>setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer font-medium">Offline coverage</summary>
        {open&&<Settings key={path} path={path} view={!!scope.view}/>}
    </details>
}
function Settings({path,view}:{path:string;view:boolean}){
    const [data,setData]=useState<Coverage>()
    const [choice,setChoice]=useState<Mode>('inherit')
    const [saving,setSaving]=useState(false)
    const [status,setStatus]=useState('')
    const [attempt,retry]=useState(0)
    useEffect(()=>{
        const controller=new AbortController()
        setData(undefined)
        setStatus('')
        api.get<Coverage>(path,{signal:controller.signal}).then(({data})=>{
            if(!controller.signal.aborted){setData(data);setChoice(data.mode??'inherit')}
        }).catch(()=>{if(!controller.signal.aborted)setStatus('Coverage unavailable. Administrator access is required.')})
        return ()=>controller.abort()
    },[attempt,path])
    const reload=<button type="button" className="ml-2 underline" onClick={()=>retry(n=>n+1)}>Reload</button>
    if(!data)return <p className="py-2" role="status">{status||'Loading coverage…'}{status&&reload}</p>
    if(!data.rules.length)return <p className="py-2 text-muted-foreground">No public lists approved for this selection. Configure FRONTBASE_OFFLINE_LISTS on the single-site server first.</p>
    async function save(){
        if(!data||saving)return
        setSaving(true)
        try{
            const {data:result}=await api.put<Coverage>(path,{revision:data.revision,mode:choice})
            setData(result)
            setChoice(result.mode)
            setStatus('Coverage saved. Devices pick up changes online.')
        }catch{setStatus('Could not save coverage. Reload to check the latest settings.')}
        finally{setSaving(false)}
    }
    return <div className="max-h-[34dvh] overflow-auto py-3 space-y-2">
        <p>{view?'This Saved View can override the table default.':'Applies to approved lists on this table. Saved Views can override the default. Turning saving off blocks all of them.'} Changes apply separately from Save View.</p>
        <div className="flex flex-wrap items-center gap-2">
            <label className="flex flex-wrap items-center gap-2">{view?'Saved View coverage':'Table coverage'}
                <select className="h-9 rounded-md border bg-background px-2" value={data.disabled?'off':choice} disabled={saving||data.disabled}
                    onChange={e=>{setChoice(e.target.value as Mode);setStatus('')}}>
                    <option value="inherit">{view?'Use table default':'Use deployment default'}</option>
                    <option value="viewed">{labels.viewed}</option>
                    <option value="pinned" disabled={!data.canPin}>{labels.pinned}</option>
                    <option value="off">{labels.off}</option>
                </select>
            </label>
            <button type="button" className="h-9 rounded-md bg-primary text-primary-foreground px-3 disabled:opacity-50"
                disabled={saving||data.disabled||choice===data.mode} onClick={()=>void save()}>{saving?'Saving…':'Save coverage'}</button>
            {!saving&&reload}
        </div>
        {data.disabled?<p>Saving is off for this table.</p>:!data.canPin?<p>The deployment permits viewed records only for one or more lists.</p>:null}
        {!data.disabled&&choice==='pinned'&&<p>Opening a list downloads all matching public rows, including unseen records. Copies are read-only and shared within this browser profile.</p>}
        <p role="status">{status}</p>
        <ul className="divide-y rounded-md border">
            {data.rules.map((r,i)=><li className="p-2 break-words" key={i}>
                <strong>{r.path}</strong> · {r.component} · {r.version} · {labels[r.coverage]}
                <div className="text-xs text-muted-foreground">{r.fields.join(', ')} · up to {r.maxRows} rows · {Math.ceil(r.maxBytes/1024)} KiB · {r.maxAgeMinutes} min</div>
            </li>)}
        </ul>
    </div>
}
