import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';

const packages = {
    'frontbase.keyword-seeds': 'offline',
    'frontbase.google-ads': 'google',
    'frontbase.google-ads-search': 'search',
} as const;
type Listing = { id: keyof typeof packages; title: string; version: string;
    tools: { name: string; effect: string; description: string }[] };

export function McpCatalog({ install }: { install: (source: string, title: string) => void }) {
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

type Plan = { id: string; customer: string; action: string; expires: number; currency: string;
    operations: Record<string, unknown>[] };

export function SearchReview({ serverId }: { serverId: string }) {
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
                toast.success(action === 'discard' ? 'Proposal discarded' : 'Changes saved in Google Ads. Check the paused campaign.');
            }
        } catch {
            setPlan(undefined);
            toast.error(action === 'apply' ? 'Could not verify the result. Check Google Ads before retrying.' :
                'No current proposal available. Ask the agent to prepare a new one.');
        } finally { setBusy(false); }
    }
    return <>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => act('review')}>Review proposal</Button>
        <Dialog open={!!plan} onOpenChange={open => { if (!open && !busy) setPlan(undefined); }}>
            <DialogContent className="max-h-[90vh] max-w-2xl overflow-auto">
                <DialogHeader>
                    <DialogTitle>{plan?.action}</DialogTitle>
                    <DialogDescription>Google Ads customer {plan?.customer} · {plan?.currency}. One currency unit equals 1,000,000 micros. This applies a real change. No activation is requested.</DialogDescription>
                </DialogHeader>
                {plan && <>
                    <p className="text-sm">Review all targeting, ad copy, destinations and amounts. Replacing ad copy removes previous pins. Expires {new Date(plan.expires).toLocaleString()}.</p>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">{JSON.stringify(plan.operations, null, 2)}</pre>
                    <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
                        I reviewed this exact change and confirm any political advertising declaration shown.</label>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" disabled={busy} onClick={() => act('discard')}>Discard</Button>
                        <Button type="button" disabled={busy || !confirmed || plan.expires <= Date.now()} onClick={() => act('apply')}>Apply to Google Ads</Button>
                    </div>
                </>}
            </DialogContent>
        </Dialog>
    </>;
}
