import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';

const packages = {
    'frontbase.keyword-seeds': 'offline',
    'frontbase.google-ads': 'google',
    'frontbase.google-ads-rest': 'simulation',
    'frontbase.google-ads-search': 'search',
} as const;
type Listing = { id: keyof typeof packages; title: string; version: string;
    tools: { name: string; effect: string; description: string }[] };

export function McpCatalog({ install, scope, refresh }: { scope: readonly unknown[]; refresh: () => void; install: (source: string, title: string) => void }) {
    const [open, setOpen] = useState(false);
    const listing = useQuery({
        queryKey: ['mcp-marketplace'], enabled: open, retry: false,
        queryFn: async () => {
            const response = await fetch('/api/mcp-marketplace');
            if (!response.ok) throw Error();
            const result = await response.json();
            if (result.version !== 1 || !Array.isArray(result.packages)) throw Error();
            return (result.packages as Listing[]).filter(p => Object.hasOwn(packages, p.id) && p.version === '0.1.0');
        },
    });
    return <details onToggle={e => setOpen(e.currentTarget.open)} className="rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">Browse MCP marketplace</summary>
        {open && <div className="mt-3 space-y-3">
            <p className="text-xs text-muted-foreground">Built into this workspace engine. Installation and agent access are separate.</p>
            {listing.isLoading && <p role="status">Loading catalog…</p>}
            {listing.isError && <p role="alert">Catalog unavailable.</p>}
            <EdgePackages scope={scope} refresh={refresh} />
            {listing.data?.map(p => <section key={p.id} className="border-t pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm">{p.title} · {p.version}</strong>
                    <Button type="button" size="sm" variant="outline" onClick={() => install(packages[p.id], p.title)}>Install {p.title}</Button>
                </div>
                {p.tools.map(t => <p key={t.name} className="mt-2 text-xs break-words">
                    <code>{t.name}</code> · {t.effect === 'write' ? 'Proposal only' : 'Read'} — {t.description}
                </p>)}
            </section>)}
        </div>}
    </details>;
}

const edgeRoute = '/api/mcp-servers/marketplace/edge';
export async function edgeAction(body: Record<string, string>) {
    const response = await fetch(edgeRoute, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw Error(result.detail || 'Cloudflare request failed');
    return result;
}

function EdgePackages({ scope, refresh }: { scope: readonly unknown[]; refresh: () => void }) {
    const [provider, select] = useState('');
    const [busy, setBusy] = useState(false);
    const {data,isError} = useQuery({
        queryKey: ['edge-mcp-packages', ...scope], retry:false,
        queryFn: async () => {
            const response = await fetch(edgeRoute,{cache:'no-store'});
            if (!response.ok) throw Error();
            const catalog = await response.json();
            if (!Array.isArray(catalog.providers) || !Array.isArray(catalog.packages)) throw Error();
            return catalog as {providers:{id:string;name:string}[]; packages:{id:string;sha256:string;title:string;version:string}[]};
        },
    });
    return <section className="space-y-2 border-t pt-3 text-sm">
        <strong>Independent Cloudflare Workers</strong>
        {isError && <p role="alert">Edge catalog unavailable.</p>}
        {data && !data.packages?.length && <p>Ask the host operator to add reviewed packages to FRONTBASE_MCP_EDGE_CATALOG.</p>}
        {!!data?.packages?.length && <>
            <p>Each deployment creates a separate Edge Engine. Grant tools to an agent after deployment.</p>
            {!data.providers.length && <p>Connect a Cloudflare account in Connected Accounts first.</p>}
            <select aria-label="Cloudflare account" value={provider} onChange={e=>select(e.target.value)}
                className="w-full rounded border bg-background p-2" disabled={busy}>
                <option value="">Choose Cloudflare account</option>
                {data.providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {data.packages.map(p=><div key={p.id+p.sha256} className="rounded border p-3">
                <p>{p.title} · {p.version}</p>
                <p className="my-2 break-all font-mono text-xs">SHA-256 {p.sha256}</p>
                <Button type="button" size="sm" disabled={busy || !data.providers.some(a=>a.id===provider)} onClick={async()=>{
                    const account = data.providers.find(a=>a.id===provider);
                    if (!account || !confirm('Deploy '+p.title+' '+p.version+' to '+account.name+'? This runs third-party code and may incur Cloudflare charges.')) return;
                    setBusy(true);
                    try {
                        const result = await edgeAction({action:'deploy',provider,id:p.id,sha256:p.sha256});
                        refresh();
                        toast.success('Worker ready at '+result.url);
                    } catch (e) { toast.error(e instanceof Error ? e.message : 'Deployment failed'); }
                    finally { setBusy(false); }
                }}>Deploy Worker</Button>
            </div>)}
        </>}
    </section>;
}

type Plan = { manager?:string; id: string; customer: string; action: string; expires: number; currency: string;
    operations: Record<string, unknown>[] };

export function SearchReview({ serverId, rest, simulated }: { serverId: string; rest?: boolean; simulated?: boolean }) {
    const [videoTitle,setTitle]=useState('');
    const [disclosure,setDisclosure]=useState('');
    const [receipt,setReceipt]=useState('');
    const [plan, setPlan] = useState<Plan>();
    const [busy, setBusy] = useState(false);
    const [confirmed, setConfirmed] = useState(false);
    async function act(action: 'review' | 'apply' | 'discard') {
        if (busy || (action === 'apply' && !confirmed)) return;
        setBusy(true);
        try {
            const response = await fetch('/api/mcp-servers/' + encodeURIComponent(serverId) + '/search-review', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(action === 'review' ? { action } : { action, id: plan?.id, customer: plan?.customer }),
            });
            const data = await response.json();
            if (!response.ok) throw Error();
            if (action === 'review') { setPlan(data.plan); setConfirmed(false); }
            else {
                setPlan(undefined);
                if(action==='apply' && rest) {
                    const summary = data.jobId ? {jobId:data.jobId,operation:data.operation,status:data.status,uploaded:data.uploaded,message:data.message} : data.result;
                    setReceipt(JSON.stringify(summary??{},null,2).slice(0,4000));
                    if(data.status==='CHECK_JOB') {toast.error('Check the job status before retrying.');return;}
                }
                toast.success(action === 'discard' ? 'Proposal discarded' : simulated ? 'Simulation completed. No Google call was made.' : rest ? 'Request completed. Check Google Ads for the result.' : 'Changes saved in Google Ads. Check the paused campaign.');
            }
        } catch {
            setPlan(undefined);
            if (simulated) return void toast.error('Simulation unavailable. Request a new proposal.');
            toast.error(action === 'apply' ? 'Could not verify the result. Check Google Ads before retrying.' :
                'No current proposal available. Ask the agent to prepare a new one.');
        } finally { setBusy(false); }
    }
    async function video(file:File){
        if(busy || !videoTitle.trim() || !disclosure)return;
        if(file.size>512*1024*1024)return void toast.error('Choose a video up to 512 MiB.');
        if(!confirm((simulated?'Simulate uploading ':'Upload to YouTube as unlisted on the Google-managed channel for this installation: ')+
            file.name+' · '+videoTitle+' · '+disclosure+'?'))return;
        setBusy(true);
        try {
            const response=await fetch('/api/mcp-servers/'+encodeURIComponent(serverId)+'/ads-video',{
                method:'POST',headers:{'content-type':'video/mp4','x-video-bytes':String(file.size),
                    'x-video-title':encodeURIComponent(videoTitle),'x-video-disclosure':disclosure,
                    'x-video-confirm':simulated?'simulate':'upload'},body:file,
            });
            if(!response.ok)throw Error();
            setReceipt(JSON.stringify(await response.json(),null,2));
            toast.success(simulated?'Simulated upload complete':'Video submitted. Check processing status.');
        }catch{toast.error(simulated?'Simulation failed':'Check the account before retrying this upload.');}
        finally{setBusy(false);}
    }
    async function upload(file:File){
        if(busy)return;
        setBusy(true);
        try {
            const json=file.name.toLowerCase().endsWith('.json');
            if(file.size>(json?240000:5242880))throw Error('File exceeds the upload limit.');
            const response=await fetch('/api/mcp-servers/'+encodeURIComponent(serverId)+'/ads-upload',{
                method:'POST',headers:{'Content-Type':json?'application/json':file.type},body:file,
            });
            if(!response.ok)throw Error(response.status===409?'Review the pending proposal or connect the account first.':'Could not stage this file.');
            toast.success('File staged. Open Review proposal to continue.');
        }catch(e){toast.error(e instanceof Error?e.message:'Upload failed');}
        finally{setBusy(false);}
    }
    return <>
        {rest && <details className="text-xs">
            <summary className="cursor-pointer">Stage image or batch</summary>
            <p>PNG, JPEG or GIF up to 5 MiB, or a JSON array of independent operations up to 240 KB.</p>
            <input type="file" aria-label="Stage Google Ads file" disabled={busy} accept="image/png,image/jpeg,image/gif,.json"
                onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value='';}} />
        </details>}
        {rest && <details className="text-xs">
            <summary className="cursor-pointer">{simulated?'Simulate video upload':'Upload unlisted video'}</summary>
            <div className="grid gap-2 p-2">
                <input className="rounded border bg-background p-2" aria-label="Video title" placeholder="YouTube title" maxLength={100} value={videoTitle} onChange={e=>setTitle(e.target.value)} />
                <select aria-label="Video content disclosure" className="rounded border bg-background p-2" value={disclosure} onChange={e=>setDisclosure(e.target.value)}>
                    <option value="">Choose disclosure</option><option value="GENERATIVE_CONTENT">AI generated</option>
                    <option value="NON_GENERATIVE_CONTENT">Non-generative content</option>
                </select>
                <p>MP4 up to 512 MiB. {simulated?'No external requests.':'Confirmation starts the upload immediately.'}</p>
                <input type="file" accept="video/mp4" aria-label="MP4 video" disabled={busy||!videoTitle.trim()||!disclosure}
                    onChange={e=>{const file=e.target.files?.[0];if(file)void video(file);e.target.value='';}} />
            </div>
        </details>}
        {receipt && <details open className="max-w-sm text-xs"><summary>Last result {simulated?'(simulation)':''}</summary>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all">{receipt}</pre></details>}
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => act('review')}>Review proposal</Button>
        <Dialog open={!!plan} onOpenChange={open => { if (!open && !busy) setPlan(undefined); }}>
            <DialogContent className="max-h-[90vh] max-w-2xl overflow-auto">
                <DialogHeader>
                    <DialogTitle>{plan?.action}</DialogTitle>
                    <DialogDescription>Google Ads customer {plan?.customer} {plan?.manager && 'via manager '+plan.manager} · {plan?.currency}. {simulated ? 'No Google request will be sent.' : rest ? 'This sends a real API request. It may cause spending, delete data or change access.' : 'One currency unit equals 1,000,000 micros. This applies a real change. No activation is requested.'}</DialogDescription>
                </DialogHeader>
                {plan && <>
                    <p className="text-sm">{plan.action==='Submit asynchronous batch' && 'Individual operations can fail independently. '}Review the complete request including any amounts, access changes and destinations. Expires {new Date(plan.expires).toLocaleString()}.</p>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">{JSON.stringify(plan.operations, null, 2)}</pre>
                    <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
                        I reviewed this exact change and confirm any political advertising declaration shown.</label>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" disabled={busy} onClick={() => act('discard')}>Discard</Button>
                        <Button type="button" disabled={busy || !confirmed || plan.expires <= Date.now()} onClick={() => act('apply')}>{simulated ? 'Run simulation' : 'Apply to Google Ads'}</Button>
                    </div>
                </>}
            </DialogContent>
        </Dialog>
    </>;
}
