import React, {useEffect, useId, useRef} from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ChevronDown, ExternalLink } from 'lucide-react';
import type { EdgeProviderAccount } from '@/hooks/useEdgeInfrastructure';

const compute='/edge?tab=compute', db='/edge?tab=database', storage='/storage';
const services:Record<string,[string,string][]> = {
 cloudflare:[['Workers',compute],['D1',db],['Workers KV','/edge?tab=caching'],['R2',storage]],
 supabase:[['Database',db],['Storage',storage]], lightning:[['Compute',compute]],
 s3:[['Object storage',storage]], vercel:[['Compute',compute]], neon:[['Database',db]],
 upstash:[['Caching','/edge?tab=caching']], malware_scanner:[['Upload scanning',storage]],
};
export function Services({account}:{account:EdgeProviderAccount}){
 const items=services[account.provider];
 if(!items?.length||!account.is_active)return null;
 const grants=account.provider_metadata?.grants;
 return <div className="flex flex-wrap gap-2 px-4 pb-3">
   {items.map(([title,to])=>{
     const declared=grants?.includes(title);
     return <Link key={title} to={to} title={declared?'Permission recorded at sign-in. Open the service to manage resources.':'Open this service. Resource access has not been verified.'}
       className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs hover:bg-muted focus-visible:ring-2">
       {title}{declared&&<span className="text-muted-foreground">· Granted</span>}<ExternalLink className="size-3"/>
     </Link>;
   })}
 </div>
}

export function Capability({title,state,action,expanded,toggle,children,disabled=false}:
 {title:string;state:string;action:string;expanded:boolean;toggle:()=>void;children:React.ReactNode;disabled?:boolean}){
 const id=useId(),ref=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(expanded)ref.current?.scrollIntoView?.({block:'nearest'})},[expanded]);
 return <div className="border-t">
   <button type="button" ref={ref} className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left text-sm hover:bg-muted/50 focus-visible:ring-2 disabled:opacity-60"
     aria-label={[title,state,expanded?'Close':action].join(' ')} aria-expanded={expanded} aria-controls={id} disabled={disabled} onClick={toggle}>
     <BarChart3 className="size-4 text-muted-foreground"/><span className="font-medium">{title}</span>
     <span className="break-all text-xs text-muted-foreground">{state}</span>
     <span className="ml-auto flex items-center gap-2 font-medium">{expanded?'Close':action}<ChevronDown className={'size-4 '+(expanded?'rotate-180':'')}/></span>
   </button>
   <div id={id} hidden={!expanded} className="px-3 pb-3">{expanded&&children}</div>
 </div>
}
