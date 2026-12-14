import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, Cloud, LayoutTemplate, Search, Server, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { client } from '@/client/client.gen';
import { canShowTemplateInstaller } from '@/lib/templateInstallerAccess';
import { useAuthStore } from '@/stores/auth';
import { agentIntegrationsApi, type McpServerCreate } from '@/services/agentIntegrationsApi';
import { McpServerForm, McpServersManager, useMcpScope } from '@/modules/admin/components/McpServersManager';
import { edgeAction, edgeRoute } from '@/modules/admin/components/McpCatalog';
import { InstallTemplateDialog } from './InstallTemplateDialog';

const builtins = {
    'frontbase.keyword-seeds': { source:'offline', summary:'Clean up keyword lists and remove duplicates locally.', color:'bg-emerald-50 text-emerald-700' },
    'frontbase.google-ads': { source:'google', summary:'Discover keyword ideas, monthly searches and bid estimates.', color:'bg-amber-50 text-amber-700' },
    'frontbase.google-ads-search': { source:'search', summary:'Draft Search campaigns and edit responsive ads with admin review.', color:'bg-sky-50 text-sky-700' },
    'frontbase.google-ads-rest': { source:'simulation', summary:'Plan campaigns, review performance and test bulk changes in simulation.', color:'bg-violet-50 text-violet-700' },
} as const;
type Tool = { name:string; effect:string; description:string };
type Builtin = { id:keyof typeof builtins; title:string; version:string; tools:Tool[] };
type Worker = { id:string; title:string; version:string; sha256:string };
type EdgeCatalog = { providers:{id:string;name:string}[]; packages:Worker[] };
type Template = { id:string; name:string; description:string; roles:string[]; version:number };
type Card = { key:string; title:string; summary:string; meta:string; color:string; source:string } & (
    { kind:'builtin'; item:Builtin } | { kind:'worker'; item:Worker } | { kind:'template'; item:Template }
);
const filters = [['all','All'],['mcp','MCP Servers'],['templates','Templates']] as const;

function Artwork({card}:{card:Card}) {
    const source=card.source;
    return <div aria-hidden="true" className={'relative grid h-28 place-items-center overflow-hidden '+card.color}>
        <div className="absolute inset-0 opacity-20" style={{backgroundImage:'radial-gradient(currentColor 0.8px, transparent 0.9px)',backgroundSize:'14px 14px'}} />
        <svg className="relative h-28 w-52 drop-shadow-sm" viewBox="0 0 208 112" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="104" cy="56" r="50" fill="currentColor" opacity=".08"/>
            <rect x="48" y="21" width="112" height="72" rx="9" fill="currentColor" opacity=".14" transform="rotate(-7 104 56)"/>
            <rect x="48" y="19" width="112" height="72" rx="9" fill="white" stroke="currentColor" strokeOpacity=".3"/>
            <path d="M48 33H160" stroke="currentColor" opacity=".2"/>
            {[57,63,69].map(cx=><circle key={cx} cx={cx} cy="26" r="1.7" fill="currentColor" opacity=".55"/>)}
            {source==='template' ? <>
                <rect x="56" y="39" width="96" height="25" rx="3" fill="currentColor" opacity=".15"/>
                <path d="M99 64l17-16 8 7 9-11 19 20" fill="currentColor" opacity=".75"/>
                <circle cx="108" cy="45" r="4" fill="#ffac52"/>
                <path d="M63 47h29M63 53h18" stroke="currentColor" strokeWidth="3"/>
                {[56,89,122].map(x=><rect key={x} x={x} y="69" width="30" height="14" rx="2" fill="currentColor" opacity=".25"/>)}
            </> : source==='offline' ? [44,61,78].map((y,i)=><g key={y}>
                <path d={`M60 ${y}l3 3 6-7`} stroke="currentColor" strokeWidth="2.6"/>
                <rect x="76" y={y-3} width={[57,40,66][i]} height="6" rx="3" fill="currentColor" opacity=".35"/>
            </g>) : source==='worker' ? <Cloud x="81" y="38" width="46" height="46" strokeWidth="1.5"/> :
            source==='search' ? <>
                <rect x="57" y="40" width="94" height="16" rx="8" stroke="currentColor" opacity=".6"/>
                <Search x="62" y="42" width="12" height="12"/>
                <path d="M80 48h42M60 65h60M60 73h80M60 81h48" stroke="currentColor" opacity=".45" strokeWidth="3"/>
                <path d="M130 57l6 28 6-10 11-3z" fill="currentColor" stroke="white" strokeWidth="2"/>
            </> : <>
                {[18,28,21,33,41].map((height,i)=><rect key={i} x={61+i*18} y={82-height} width="12" height={height} rx="2" fill="currentColor" opacity={.18+i*.12}/>)}
                <path d="M61 56l23-12 18 7 22-10 16-4" stroke="currentColor" strokeWidth="2.5"/>
                {source==='google' && <g stroke="currentColor" strokeWidth="5"><circle cx="138" cy="65" r="16" fill="white" fillOpacity=".8"/><path d="M150 77l14 14"/></g>}
            </>}
        </svg>
    </div>;
}

export function Marketplace() {
    const scope=useMcpScope();
    return <Catalog key={JSON.stringify(scope)} scope={scope}/>;
}

function Catalog({scope}:{scope:readonly unknown[]}) {
    const navigate=useNavigate();
    const [params,setParams]=useSearchParams();
    const type=filters.find(([key])=>key===params.get('type'))?.[0]??'all';
    const [query,setQuery]=useState('');
    const [selected,select]=useState<Card>();
    const [install,setInstall]=useState<Builtin>();
    const [template,setTemplate]=useState(false);
    const [provider,setProvider]=useState('');
    const admin=canShowTemplateInstaller(useAuthStore(s=>s.user?.role));
    const cache=useQueryClient();
    const refresh=()=>{
        for(const key of ['mcp-servers','mcp-server-tools','workspace-frontagent-profile'])
            void cache.invalidateQueries({queryKey:[key,...scope]});
    };
    const servers=useQuery({
        queryKey:['mcp-marketplace'], retry:false,
        queryFn:async()=>{
            const response=await fetch('/api/mcp-marketplace');
            if(!response.ok)throw Error();
            const data=await response.json();
            if(data.version!==1 || !Array.isArray(data.packages))throw Error();
            return (data.packages as Builtin[]).filter(p=>Object.prototype.hasOwnProperty.call(builtins,p.id) && p.version==='0.1.0');
        },
    });
    const edge=useQuery({
        queryKey:['edge-mcp-packages',...scope], enabled:admin,retry:false,
        queryFn:async()=>{
            const response=await fetch(edgeRoute,{cache:'no-store'});
            if(!response.ok)throw Error();
            const data=await response.json();
            if(!Array.isArray(data.packages)||!Array.isArray(data.providers))throw Error();
            return data as EdgeCatalog;
        },
    });
    const templates=useQuery({
        queryKey:['marketplace-templates',...scope],enabled:admin,retry:false,
        queryFn:async()=>{
            const {data}=await client.instance.get('/api/project/templates/catalog/');
            if(!Array.isArray(data.templates))throw Error();
            return data.templates as Template[];
        },
    });
    const create=useMutation({
        mutationFn:(data:McpServerCreate)=>agentIntegrationsApi.createMcpServer(data),
        onSuccess:()=>{refresh();setInstall(undefined);toast.success('Server added. Grant tools in Agent Tools.');},
        onError:()=>toast.error('Could not install this server. Check the settings and try again.'),
    });
    const deploy=useMutation({
        mutationFn:(item:Worker)=>edgeAction({action:'deploy',provider,id:item.id,sha256:item.sha256}),
        onSuccess:data=>{refresh();select(undefined);toast.success('Worker ready at '+data.url);},
        onError:(e:Error)=>toast.error(e.message),
    });
    const cards:Card[]=[
        ...(servers.data??[]).map(item=>({kind:'builtin' as const,item,key:item.id,title:item.title,...builtins[item.id],
            meta:item.tools.length+(item.tools.length===1?' tool':' tools')})),
        ...(edge.data?.packages??[]).map(item=>({kind:'worker' as const,item,key:item.id+item.sha256,title:item.title,
            summary:'Deploy this server independently on your Cloudflare account.',source:'worker',color:'bg-orange-50 text-orange-700',meta:'Cloudflare Worker'})),
        ...(templates.data??[]).map(item=>({kind:'template' as const,item,key:'template-'+item.id,title:item.name,
            summary:item.description,source:'template',color:'bg-indigo-50 text-indigo-700',meta:item.roles.length+' drafts'})),
    ];
    const needle=query.trim().toLowerCase();
    const matches=cards.filter(c=>[c.title,c.summary,c.meta,c.kind==='template'?'template':'mcp server',
        ...(c.kind==='builtin'?c.item.tools.map(t=>t.name.replace(/_/g,' ')):[])].join(' ').toLowerCase().includes(needle.replace(/_/g,' ')));
    const byType=(key:string)=>matches.filter(c=>key==='all'||(key==='templates')===(c.kind==='template'));
    const visible=byType(type);
    const sources=[{label:'Built-in servers',result:servers},{label:'Cloudflare packages',result:edge},{label:'Templates',result:templates}]
        .filter(s=>type==='all'||(type==='templates')===(s.result===templates));
    const loading=sources.some(s=>s.result.isLoading);
    function open(card:Card) {
        select(undefined);
        if(card.kind==='builtin')setInstall(card.item);
        if(card.kind==='template')setTemplate(true);
        if(card.kind==='worker'){setProvider('');select(card);}
    }
    function filter(key:string){
        const next=new URLSearchParams(params);
        next.delete('view');
        if(key==='all')next.delete('type');else next.set('type',key);
        setParams(next,{replace:true});
    }
    if(admin && params.get('view')==='installed')return <section className="space-y-5">
        <Button variant="ghost" onClick={()=>filter(type)}><ArrowLeft className="mr-2 size-4"/>Marketplace</Button>
        <McpServersManager hideMarketplaceLink/>
    </section>;
    return <section aria-labelledby="marketplace-title" className="mx-auto max-w-[1440px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
                <h1 id="marketplace-title" className="text-2xl font-bold tracking-tight">Marketplace</h1>
                <p className="mt-1 text-sm text-muted-foreground">Connect tools to your agents or start a project from a template.</p>
            </div>
            {admin && <Button variant="outline" onClick={()=>setParams({type,view:'installed'})}>
                <SlidersHorizontal className="mr-2 size-4"/>Manage MCP servers
            </Button>}
        </header>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
            <div role="group" aria-label="Item type" className="flex flex-wrap gap-1">
                {filters.map(([key,label])=><button key={key} type="button" aria-pressed={type===key} onClick={()=>filter(key)}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground">
                    {label}<span aria-hidden className="text-xs tabular-nums opacity-80">{byType(key).length}</span>
                </button>)}
            </div>
            <div className="relative w-full sm:w-72">
                <Search aria-hidden className="absolute left-3 top-3 size-4 text-muted-foreground"/>
                <Input type="search" aria-label="Search marketplace" placeholder="Search marketplace" value={query}
                    onChange={e=>setQuery(e.target.value)} className="h-10 pl-9"/>
            </div>
        </div>
        <p className="sr-only" role="status">{loading?'Loading marketplace':visible.length+' results'}</p>
        {sources.map(({label,result})=>result.isError && <p key={label} role="alert" className="text-sm">
            {label} unavailable. <button className="underline" onClick={()=>void result.refetch()}>Retry</button></p>)}
        {!admin && <p className="text-sm text-muted-foreground">Workspace administrators can view templates and install items.</p>}
        <div className="grid gap-5" style={{gridTemplateColumns:'repeat(auto-fill,minmax(min(100%, 280px),1fr))'}}>
            {visible.map(card=>{
                const isTemplate=card.kind==='template';
                const Icon=isTemplate?LayoutTemplate:card.kind==='worker'?Cloud:Server;
                const action=card.kind==='worker'?'Deploy':'Install';
                return <article key={card.key} className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm transition-shadow hover:shadow-md">
                    <Artwork card={card}/>
                    <div className="flex flex-1 flex-col p-5">
                        <div className="flex items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5"><Icon className="size-3.5"/>{isTemplate?'Template':'MCP Server'}</span>
                            <span>{card.meta}</span>
                        </div>
                        <h2 className="mt-3 break-words text-lg font-semibold tracking-tight">{card.title}</h2>
                        <p className="mb-5 mt-1 flex-1 text-sm leading-relaxed text-muted-foreground">{card.summary}</p>
                        <footer className="flex items-center justify-between gap-2">
                            <Button variant="ghost" size="sm" className="-ml-3" aria-label={'Details for '+card.title}
                                onClick={()=>{setProvider('');select(card);}}>Details <ArrowUpRight className="ml-1 size-4"/></Button>
                            {admin && (!isTemplate || card.item.id==='booking-for-x') &&
                                <Button size="sm" aria-label={action+' '+card.title} onClick={()=>open(card)}>{action}</Button>}
                        </footer>
                    </div>
                </article>;
            })}
        </div>
        {loading && <p role="status" className="text-sm text-muted-foreground">Loading items…</p>}
        {!loading && !visible.length && !sources.some(s=>s.result.isError) && <div className="py-12 text-center">
            <h2 className="font-semibold">No matching items</h2>
            <Button className="mt-3" variant="outline" onClick={()=>{setQuery('');filter('all');}}>Clear filters</Button>
        </div>}
        <Dialog open={!!selected} onOpenChange={v=>{if(!v&&!deploy.isPending)select(undefined);}}>
            <DialogContent className="max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{selected?.title}</DialogTitle>
                    <DialogDescription>{selected?.summary} · v{selected?.item.version}</DialogDescription>
                </DialogHeader>
                {selected?.kind==='builtin' && <ul className="divide-y">
                    {selected.item.tools.map(t=><li key={t.name} className="space-y-1 py-3 text-sm">
                        <code className="break-all">{t.name}</code>
                        <p className="text-muted-foreground">{t.effect==='write'?'Proposal only':'Read'} · {t.description}</p>
                    </li>)}
                </ul>}
                {selected?.kind==='template' && <p className="text-sm">Includes {selected.item.roles.join(', ')}. Review the drafts before installing. Nothing is published automatically.</p>}
                {selected?.kind==='worker' && <>
                    <p className="break-all text-xs">SHA-256 {selected.item.sha256}</p>
                    {!edge.data?.providers.length && <p>Connect a Cloudflare account in Connected Accounts first.</p>}
                    <select aria-label="Cloudflare account" value={provider} onChange={e=>setProvider(e.target.value)}
                        className="w-full rounded border bg-background p-2" disabled={deploy.isPending}>
                        <option value="">Choose Cloudflare account</option>
                        {edge.data?.providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <Button disabled={deploy.isPending||!provider} onClick={()=>{
                        const account=edge.data?.providers.find(a=>a.id===provider);
                        if(account && confirm('Deploy '+selected.title+' '+selected.item.version+' to '+account.name+'? This runs third-party code and may incur Cloudflare charges.'))deploy.mutate(selected.item);
                    }}>{deploy.isPending?'Deploying…':'Deploy Worker'}</Button>
                </>}
                {admin && selected && (selected.kind==='builtin'||(selected.kind==='template'&&selected.item.id==='booking-for-x')) &&
                    <Button onClick={()=>open(selected)}>Install {selected.title}</Button>}
            </DialogContent>
        </Dialog>
        {admin && install && <Dialog open onOpenChange={v=>{if(!v&&!create.isPending)setInstall(undefined);}}>
            <DialogContent className="max-h-[90vh] overflow-y-auto">
                <DialogHeader><DialogTitle>Install {install.title}</DialogTitle>
                    <DialogDescription>Configure this server, then grant access in Agent Tools.</DialogDescription></DialogHeader>
                <McpServerForm preset={{source:builtins[install.id].source,title:install.title}} saving={create.isPending}
                    onCancel={()=>setInstall(undefined)} onSave={data=>create.mutate(data)}/>
            </DialogContent>
        </Dialog>}
        {admin && <InstallTemplateDialog open={template} onOpenChange={setTemplate}
            onOpenPages={()=>navigate('/pages')} onInstalled={()=>{void cache.invalidateQueries({queryKey:['pages']});}}/>}
    </section>;
}
