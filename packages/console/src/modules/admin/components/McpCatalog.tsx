import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';

export const edgeRoute = '/api/mcp-servers/marketplace/edge';
function serverActionRoute(serverId: string, action: 'search-review' | 'ads-video' | 'ads-upload') {
    return `/api/mcp-servers/${encodeURIComponent(serverId)}/${action}`;
}
export async function edgeAction(body: Record<string, string>) {
    const response = await fetch(edgeRoute, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw Error(result.detail || 'Cloudflare request failed');
    return result;
}

type Plan = { manager?:string; id: string; customer: string; action: string; expires: number; currency: string;
    operations: Record<string, unknown>[] };

export function SearchReview({ serverId, rest, assets = rest, simulated }: { serverId: string; rest?: boolean; assets?: boolean; simulated?: boolean }) {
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
            const response = await fetch(serverActionRoute(serverId, 'search-review'), {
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
            const response=await fetch(serverActionRoute(serverId, 'ads-video'),{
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
            const response=await fetch(serverActionRoute(serverId, 'ads-upload'),{
                method:'POST',headers:{'Content-Type':json?'application/json':file.type},body:file,
            });
            if(!response.ok)throw Error(response.status===409?'Review the pending proposal or connect the account first.':'Could not stage this file.');
            toast.success('File staged. Open Review proposal to continue.');
        }catch(e){toast.error(e instanceof Error?e.message:'Upload failed');}
        finally{setBusy(false);}
    }
    return <>
        {assets && <details className="text-xs">
            <summary className="cursor-pointer">Stage image or batch</summary>
            <p>PNG, JPEG or GIF up to 5 MiB, or a JSON array of independent operations up to 240 KB.</p>
            <input type="file" aria-label="Stage Google Ads file" disabled={busy} accept="image/png,image/jpeg,image/gif,.json"
                onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value='';}} />
        </details>}
        {assets && <details className="text-xs">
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
