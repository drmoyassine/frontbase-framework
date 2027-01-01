import React, {useEffect, useId, useRef} from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ChevronDown, ExternalLink } from 'lucide-react';
import type { EdgeProviderAccount } from '@/hooks/useEdgeInfrastructure';

import {API_BASE} from './edgeConstants';

export function accountCards(rows:EdgeProviderAccount[],linked?:string,target?:string){
 const groups=new Map<string,EdgeProviderAccount[]>();
 for(const account of rows){
   const identity=account.provider==='cloudflare'&&account.provider_metadata?.identity_group;
   const key=identity?'cloudflare:'+identity:'single:'+account.id;
   const group=groups.get(key);
   if(group)group.push(account);
   else groups.set(key,[account]);
 }
 return Array.from(groups.values(),members=>{
   const active=members.filter(p=>p.is_active);
   const primary=active.find(p=>p.id===linked)??active.find(p=>p.id===target)??
     active.find(p=>p.provider_metadata?.grants?.includes('Analytics'))??active[0]??members[0]!;
   return {primary,members};
 });
}

export function ConnectionUsage({id}:{id:string}){
 const [result,set]=React.useState<string>(),[checking,wait]=React.useState(false);
 async function check(){
   wait(true);set(undefined);
   try{
     const r=await fetch(API_BASE+'/api/edge-providers/'+encodeURIComponent(id)+'/credentials?usage=1',{cache:'no-store'});
     if(!r.ok)throw Error();
     const {uses}=await r.json();
     if(!Array.isArray(uses))throw Error();
     set(uses.length?'Used by '+uses.join(', '):'No saved references found. Check external uses before removal.');
   }catch{set('Unable to verify dependencies. Keep this connection.')}
   finally{wait(false)}
 }
 return <div className="flex flex-wrap gap-2 text-xs">
   <button type="button" className="underline" disabled={checking} onClick={check}>{checking?'Checking…':'Check usage'}</button>
   <span role="status">{result}</span>
 </div>;
}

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
     return <Link key={title} to={to} aria-label={declared?title+' · Granted':account.provider==='cloudflare'?title+' · Unverified':title} title={declared?'Permission recorded at sign-in. Open the service to manage resources.':'Open this service. Resource access has not been verified.'}
       className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs hover:bg-muted focus-visible:ring-2">
       {title}{(declared||account.provider==='cloudflare')&&<span className="text-muted-foreground">· {declared?'Granted':'Unverified'}</span>}<ExternalLink className="size-3"/>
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
