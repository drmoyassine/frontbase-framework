import {useState,type ReactNode} from 'react';
import {MoreHorizontal,Search,Server} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {keys,labels,matches,type AccountTile,type CapabilityKey} from './accountCatalog';
import {PROVIDER_ICONS} from './edgeConstants';

export function AccountMenu({name,children}:{name:string;children:ReactNode}){
    return <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="relative size-8 shrink-0" aria-label={'Actions for '+name}>
                <MoreHorizontal className="size-4"/>
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>;
}

export function AccountGrid({tiles,open,actions}:{
    tiles:AccountTile[];open:(id:string,cap?:CapabilityKey)=>void;actions:(id:string)=>ReactNode;
}){
    const [query,search]=useState('');
    const [chosen,filter]=useState<CapabilityKey>();
    const filters=keys.filter(k=>tiles.some(t=>t.caps.includes(k)));
    const selected=chosen && filters.includes(chosen)?chosen:undefined;
    const results=tiles.filter(t=>matches(query,t.provider,t.caps,t.title,t.name));
    const visible=results.filter(t=>!selected||t.caps.includes(selected));
    if(!tiles.length)return <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
        No saved accounts. Choose Add account to connect your first service.
    </p>;
    return <>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
            <div role="group" aria-label="Account capabilities" className="flex flex-wrap items-center gap-1">
                {[undefined,...filters].map(k=>{
                    const count=k?results.filter(t=>t.caps.includes(k)).length:results.length;
                    return <Button size="sm" variant={selected===k?'default':'ghost'} key={k??'all'}
                        aria-pressed={selected===k} onClick={()=>filter(k)} className="gap-1.5 px-2.5">
                        {k?labels[k]:'All'} <span className="text-xs opacity-75">{count}</span>
                    </Button>;
                })}
            </div>
            <div className="relative w-full sm:w-60">
                <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground"/>
                <Input type="search" value={query} onChange={e=>search(e.target.value)}
                    aria-label="Search accounts" placeholder="Search accounts" className="h-9 pl-9"/>
            </div>
        </div>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr))]">
            {visible.map(t=>{
                const Icon=PROVIDER_ICONS[t.provider]??Server;
                return <article key={t.id} className="relative flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 hover:border-primary/50">
                    <div className="flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted"><Icon aria-hidden className="size-5"/></span>
                        <div className="min-w-0 flex-1">
                            <button type="button" aria-label={'Open '+t.title+' · '+t.name} onClick={()=>open(t.id)}
                                className="block max-w-full truncate text-sm font-semibold after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2">{t.title}</button>
                            <p className="break-words text-xs text-muted-foreground">{t.name}</p>
                        </div>
                        <AccountMenu name={t.name}>
                            <DropdownMenuItem onSelect={()=>open(t.id)}>Account details</DropdownMenuItem>
                            {t.caps.includes('analytics')&&<DropdownMenuItem onSelect={()=>open(t.id,'analytics')}>Manage analytics</DropdownMenuItem>}
                            {actions(t.id)}
                        </AccountMenu>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {t.caps.map(k=><button type="button" key={k} onClick={()=>open(t.id,k)}
                            title={'View '+labels[k]+' for '+t.name} className="relative rounded-md border bg-muted/40 px-2 py-1 text-xs hover:bg-muted focus-visible:ring-2">
                            {labels[k]}
                        </button>)}
                    </div>
                    <div title="Saved permissions or provider capabilities. Open the account to check access." className="mt-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={'size-1.5 rounded-full '+(t.status==='Inactive'||t.status==='Reconnect required'?'bg-amber-500':'bg-emerald-500')}/>
                        {t.status}
                    </div>
                </article>;
            })}
        </div>
        {!visible.length&&<p role="status" className="py-5 text-center text-sm">No matching accounts.
            <Button variant="link" onClick={()=>{search('');filter(undefined)}}>Clear filters</Button></p>}
    </>;
}
