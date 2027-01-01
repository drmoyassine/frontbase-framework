import {useState} from 'react';
import {Search, Server} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {PROVIDER_ICONS,type ProviderConfig} from './edgeConstants';
import {keys, labels, matches, type AccountTile, type CapabilityKey} from './accountCatalog';

export type AccountOptions = {
    saved:AccountTile[];
    open:(id:string)=>void;
    sheets:()=>void;
    linkedCloudflare?:boolean;
};
type Choice = {provider:string; title:string; caps:CapabilityKey[]; select:()=>void; account?:AccountTile};

export function ProviderPicker({providers,options,select}:{
    providers:[string,ProviderConfig][]; options?:AccountOptions; select:(provider:string)=>void;
}){
    const [query,search]=useState('');
    const [filter,change]=useState('');
    const choices:Choice[]=providers.map(([provider,config])=>({
        provider,title:config.label, select:()=>select(provider),
        caps:[...(config.capabilities??[]),...(provider==='cloudflare' && options ? ['analytics' as const] : [])],
    }));
    if(options){
        choices.push({provider:'google',title:'Google',caps:['analytics'],select:()=>options.open('google')},
            {provider:'google_sheets',title:'Google Sheets',caps:['database'],select:options.sheets});
        if(!options.linkedCloudflare)choices.push({provider:'token',title:'Cloudflare · Read-only token',caps:['analytics'],select:()=>options.open('token')});
    }
    const rows=choices.flatMap((choice):Choice[]=>{
        const saved=options?.saved.filter(t=>choice.provider==='token'?t.id==='token':
            t.provider===choice.provider && t.id!=='token' && t.status!=='Inactive')??[];
        const existing=saved.map(account=>({...choice,account,caps:account.caps,select:()=>options?.open(account.id)}));
        return saved.length && ['google','token'].includes(choice.provider)?existing:[...existing,choice];
    }).filter(r=>(!filter||r.caps.some(k=>k===filter)) && matches(query,r.provider,r.caps,r.title,r.account?.name??''))
      .sort((a,b)=>Number(!!b.account)-Number(!!a.account)||a.title.localeCompare(b.title));
    return <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-2">
            <div className="relative min-w-0 flex-[1_1_12rem]">
                <Search className="absolute left-3 top-3 size-4 text-muted-foreground"/>
                <Input autoFocus type="search" aria-label="Search providers" placeholder="Search providers or services"
                    className="h-10 pl-9" value={query} onChange={e=>search(e.target.value)}/>
            </div>
            <select className="h-10 rounded-md border bg-background px-2 text-sm" value={filter}
                aria-label="Filter by capability" onChange={e=>change(e.target.value)}>
                <option value="">All capabilities</option>
                {keys.filter(k=>choices.some(c=>c.caps.includes(k))).map(k=><option key={k} value={k}>{labels[k]}</option>)}
            </select>
        </div>
        <div className="max-h-[min(50dvh,25rem)] divide-y overflow-y-auto">
            {rows.map(({provider,title,caps,account,select})=>{
                const Icon=PROVIDER_ICONS[provider==='token'?'cloudflare':provider]??Server;
                const action=account?'Use':rows.some(r=>r.provider===provider&&r.account)?'Add another':'Connect';
                const duplicate=account && options?.saved.some(t=>t.id!==account.id&&t.name===account.name&&t.provider===account.provider);
                const subtitle=account?account.name+(duplicate?' · '+account.id.slice(-8):''):provider==='google'?'Analytics (GA4) · Search Console':caps.map(k=>labels[k]).join(' · ');
                return <button type="button" aria-label={[title,subtitle,action].filter(Boolean).join(' ')} key={provider+':'+(account?.id??'new')} onClick={select}
                    className="flex w-full items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset">
                    <Icon className="size-5 shrink-0"/>
                    <span className="min-w-0 flex-1 text-sm font-medium">{title}
                        <span className="block break-words text-xs font-normal text-muted-foreground">{subtitle}</span>
                    </span>
                    <span className="text-xs font-medium text-primary">{action}</span>
                </button>;
            })}
            {!rows.length&&<div className="py-8 text-center text-sm" role="status">No matching providers.
                {(query||filter)&&<Button variant="link" onClick={()=>{search('');change('')}}>Clear filters</Button>}
            </div>}
        </div>
    </div>;
}
