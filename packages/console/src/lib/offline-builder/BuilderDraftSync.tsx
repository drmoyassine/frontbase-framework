import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useBuilderStore } from '@/stores/builder';
import { lockSession, recoveryIdentity } from '@/lib/sessionRecovery';
import { ensureWorkspaceOffline, hasWorkspaceOffline, openWorkspaceOffline, workspaceDenied } from '../../../../frontagent/src/offline/client';
import { probeBuilderSession, changedEvent, resolveDraft, reviewableDrafts, syncBuilderDrafts, type Draft } from './drafts';

function DraftRow({draft, busy, review}: {draft:Draft; busy:boolean;
    review:(draft:Draft,action:'copy'|'discard',slug:string)=>void}) {
    const [slug, setSlug] = useState(draft.state === 'new' ? draft.page.slug : draft.page.slug + '-copy');
    const [confirming, setConfirming] = useState(false);
    return <section className="space-y-2 border-t py-4">
        <h3 className="font-medium">{draft.page.name}</h3>
        <p className="text-sm text-muted-foreground">{draft.reason ?? 'This new page exists only on this device.'}</p>
        <label className="block text-sm">New page URL
            <Input value={slug} onChange={e => setSlug(e.target.value)} placeholder="page-name" disabled={busy}/>
        </label>
        <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !slug} onClick={() => review(draft,'copy',slug)}>Create server draft</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(new Blob([JSON.stringify(draft.page,null,2)],{type:'application/json'}));
                link.download = 'page-draft.json';
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href),1000);
            }}>Download JSON</Button>
            {confirming ? <>
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => review(draft,'discard',slug)}>Confirm discard</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            </> : <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>Discard local copy</Button>}
        </div>
    </section>;
}

// Mounted only after the normal online authentication + enrollment gates.
export function BuilderDraftSync({userId,tenant,role}:{userId:string;tenant:string;role:string}) {
    const [pending, setPending] = useState<Draft[]>([]);
    const [open, setOpen] = useState(false);
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        let active = true;
        let running = false;
        // A local save refreshes the review UI only. Reconnect, initial
        // preparation and explicit retries own conditional server sync.
        const changed = async () => {
            if (!active || !hasWorkspaceOffline()) return;
            try {
                const store = await openWorkspaceOffline();
                if (!store || !active) return;
                const {remaining,waiting} = await reviewableDrafts(store);
                if (!active) return;
                setPending(remaining);
                setProblem(waiting ? 'Saved on this device. Reconnect to check the server draft.' : '');
            } catch {
                if (active) setProblem('Could not read the saved drafts.');
            }
        };
        const expected = {id:userId,tenant,role};
        const verify = async () => {
            const result = await probeBuilderSession(expected);
            if (!active) return false;
            if (result === 'denied') lockSession(expected);
            return typeof result === 'object';
        };
        const recheck = () => {
            if (navigator.onLine && location.pathname.includes('/builder/'))
                void verify().catch(() => setProblem('Could not check your session. Retry when connected.'));
        };
        const storage = (event:StorageEvent) => {
            if (event.key === 'frontbase-auth' && event.newValue && location.pathname.includes('/builder/')) {
                // Cross-tab storage can only lock the editor. Unlock always
                // requires a server check, even after a second storage event.
                try {
                    const state = JSON.parse(event.newValue)?.state;
                    const incoming = recoveryIdentity(state?.user,state?.tenant);
                    if (incoming && (incoming.id !== userId || incoming.tenant !== tenant ||
                        incoming.role !== role || state.isImpersonating)) {
                        lockSession(expected);
                        return;
                    }
                } catch { /* A malformed notification cannot establish identity. */ }
            }
            if (!event.key || event.key === 'frontbase-auth' || event.key === 'fb.offline.v1.workspace') recheck();
        };
        const sync = async (retry = false) => {
            if (running || (!retry && !hasWorkspaceOffline())) return;
            if (navigator.onLine === false) {
                setProblem('Offline. Saved changes will sync after reconnecting.');
                return;
            }
            running = true;
            setBusy(true);
            try {
                if (!await verify()) throw Error('Verify the original session.');
                // A denied sync removes the device pointer. Re-enroll only
                // after checking this tab's identity, never on a local edit.
                const store = retry ? await ensureWorkspaceOffline() : await openWorkspaceOffline();
                if (!active) return;
                if (!store) throw Error('Reconnect to the original workspace.');
                if (!store.verified) await store.sync();
                if (!active) return;
                const { remaining, synced } = await syncBuilderDrafts(store,expected);
                if (!active) return;
                setPending(remaining);
                setProblem('');
                if (synced && !useBuilderStore.getState().hasUnsavedChanges)
                    await useBuilderStore.getState().loadPagesFromDatabase(false,true);
            } catch {
                if (active) setProblem('Could not sync saved drafts. Reconnect with the original account to try again.');
            } finally {
                running = false;
                if (active) setBusy(false);
            }
        };
        const reconnect = () => {
            if (hasWorkspaceOffline()) void sync();
            else recheck();
        };
        void sync(refresh > 0);
        window.addEventListener('focus',recheck);
        window.addEventListener('storage',storage);
        window.addEventListener(workspaceDenied,recheck);
        document.addEventListener('visibilitychange',recheck);
        window.addEventListener('frontbase:workspace-prepared',reconnect);
        window.addEventListener('online',reconnect);
        window.addEventListener('offline',reconnect);
        window.addEventListener('frontbase:session-recovered',reconnect);
        window.addEventListener(changedEvent,changed);
        return () => {
            active=false;
            window.removeEventListener('focus',recheck);
            window.removeEventListener('storage',storage);
            window.removeEventListener(workspaceDenied,recheck);
            document.removeEventListener('visibilitychange',recheck);
            window.removeEventListener('frontbase:workspace-prepared',reconnect);
            window.removeEventListener('online',reconnect);
            window.removeEventListener('offline',reconnect);
            window.removeEventListener('frontbase:session-recovered',reconnect);
            window.removeEventListener(changedEvent,changed);
        };
    }, [refresh,userId,tenant,role]);
    async function review(draft:Draft, action:'discard'|'copy', slug:string) {
        setBusy(true);
        try {
            const store = await openWorkspaceOffline();
            if (!store) throw Error('Sign in with the original account to review drafts.');
            await resolveDraft(store,draft,action,slug);
            setPending(items => items.filter(item => item.revision !== draft.revision));
            setProblem('');
            if (!useBuilderStore.getState().hasUnsavedChanges) await useBuilderStore.getState().loadPagesFromDatabase(false,true);
        } catch (err) {
            setProblem(err instanceof Error ? err.message : 'Review the server pages before retrying.');
        } finally { setBusy(false); }
    }
    if (!pending.length && !problem) return null;
    return <>
        <Button size="sm" variant="outline" className="fixed bottom-14 left-4 lg:left-[17.5rem] z-50 bg-background shadow" onClick={() => setOpen(true)}>
            {pending.length ? 'Review offline drafts (' + pending.length + ')' : 'Offline drafts · Sync paused'}
        </Button>
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="max-h-[80dvh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Offline drafts</DialogTitle>
                    <DialogDescription>Server edits are preserved. New pages and copies start as private drafts. Review access before publishing.</DialogDescription>
                </DialogHeader>
                {problem && <div><p role="alert" className="mb-2 text-sm">{problem}</p>
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setRefresh(x => x + 1)}>Retry sync</Button></div>}
                {pending.map(draft => <DraftRow key={draft.revision} draft={draft} busy={busy} review={review} />)}
            </DialogContent>
        </Dialog>
    </>;
}
