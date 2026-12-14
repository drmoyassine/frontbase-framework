import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';

export const edgeRoute = '/api/mcp-servers/marketplace/edge';
export async function edgeAction(body: Record<string, string>) {
    const response = await fetch(edgeRoute, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw Error(result.detail || 'Cloudflare request failed');
    return result;
}

type Plan = { manager?:string; id: string; customer: string; action: string; expires: number; currency: string;
    operations: Record<string, unknown>[] };

export function SearchReview({ serverId }: { serverId: string }) {
    const [receipt,setReceipt]=useState('');
    const [plan,setPlan]=useState<Plan>();
    const [confirmed,setConfirmed]=useState(false);
    const [busy,setBusy]=useState(false);
    async function act(action:'review'|'apply'|'discard'){
        setBusy(true);
        try {
            const response=await fetch('/api/mcp-servers/'+encodeURIComponent(serverId)+'/proposal',{
                method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({action,id:plan?.id,customer:plan?.customer}),
            });
            if(!response.ok)throw Error();
            const data=await response.json();
            setPlan(data.plan);
            setConfirmed(false);
            setReceipt(action==='apply'?JSON.stringify(data,null,2).slice(0,4000):'');
            if(action!=='review')toast.success(action==='apply'?'Simulation complete':'Proposal discarded');
        }catch{toast.error('No current proposal available. Refresh and check the installation.');}
        finally{setBusy(false);}
    }
    return <>
        <Button variant="outline" size="sm" disabled={busy} onClick={()=>act('review')}>Review proposal</Button>
        {receipt && <details><summary>Simulation result</summary><pre className="max-w-sm overflow-auto">{receipt}</pre></details>}
        <Dialog open={!!plan} onOpenChange={open=>{if(!busy&&!open)setPlan(undefined)}}>
            <DialogContent className="max-h-[85vh] overflow-auto">
                <DialogHeader><DialogTitle>Review simulation</DialogTitle>
                    <DialogDescription>{plan?.action} · {plan?.customer} · {plan?.currency}</DialogDescription></DialogHeader>
                <pre className="overflow-auto text-xs">{JSON.stringify(plan?.operations,null,2)}</pre>
                <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed this exact change.</label>
                <Button variant="outline" disabled={busy} onClick={()=>act('discard')}>Discard</Button>
                <Button disabled={busy||!confirmed||!plan||plan.expires<=Date.now()} onClick={()=>act('apply')}>Run simulation</Button>
            </DialogContent>
        </Dialog>
    </>;
}
