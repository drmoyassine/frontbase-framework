import {useEffect,useState} from 'react';
import {request} from './transport';
type Summary={total:number;unassigned:number;overdue:string[];response:number|null;resolution:number|null;oldest:number};
function elapsed(ms:number|null){
    if(ms===null)return '—';
    if(ms<60000)return '<1 min';
    return ms>=3600000?(ms/3600000).toFixed(1)+' h':Math.floor(ms/60000)+' min';
}
export function Metrics({kit,revision,filter}:{kit?:string;revision:unknown;filter:(value:string)=>void}){
    const [stats,set]=useState<Summary>(),[error,warn]=useState('');
    useEffect(()=>{let here=true;void request<Summary>('staff.metrics',undefined,undefined,kit).then(x=>{if(here)set(x)})
        .catch(()=>here&&warn('Metrics unavailable.'));return ()=>{here=false}},[revision,kit]);
    return <details className="rounded-lg border p-3 text-sm"><summary className="cursor-pointer font-medium">
        Queue performance {stats&&'· '+stats.overdue.length+' overdue'}</summary>
        {error&&<p role="alert">{error}</p>}
        {stats&&<>
            <dl className="my-3 grid grid-cols-2 gap-3 md:grid-cols-5">
                {[['Tickets',stats.total],['Unassigned',stats.unassigned],['Median first reply',elapsed(stats.response)],['Median resolution',elapsed(stats.resolution)],['Oldest active',elapsed(stats.oldest)]].map(([key,value])=>
                    <div key={key}><dt className="text-muted-foreground">{key}</dt><dd className="text-lg font-semibold">{value}</dd></div>)}
            </dl>
            <p>Internal first-reply targets · Urgent 1h · High 4h · Normal 24h · Low 48h</p>
            {stats.overdue.map(id=><button key={id} className="mr-2 underline" onClick={()=>filter(id)}>#{id.slice(0,8)}</button>)}
            <button className="mt-2 block underline" onClick={async()=>{
                try{
                    const data=await request('staff.export',undefined,undefined,kit);
                    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
                    a.download='support-metrics.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
                }catch{warn('Export unavailable.')}
            }}>Export metrics without message contents</button>
        </>}
    </details>;
}
