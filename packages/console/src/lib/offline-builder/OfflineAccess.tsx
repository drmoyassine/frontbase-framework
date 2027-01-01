import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lockSession, recoveryIdentity } from '@/lib/sessionRecovery';
import { BASE_PATH } from '@/lib/edition';
import { useBuilderStore } from '@/stores/builder';
import { useAuthStore } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/toaster';
import { Toaster as Sonner } from '@/components/ui/sonner';
import { CopilotButton } from '@/components/agent/CopilotButton';
import { GlobalAgentChat } from '@/components/agent/GlobalAgentChat';
import BuilderPage from '@/pages/BuilderPage';
import { clearWorkspaceOffline, hasWorkspaceOffline, hasOfflinePassphrase, unlockWorkspaceOffline } from '../../../../frontagent/src/offline/client';
import { preparedPages, probeBuilderSession, type BuilderStore } from './drafts';
import { mustLockWorkspace, offlineAuthChanged, setOfflineBuilderActive } from './mode';

function OfflinePages() {
    const pages = useBuilderStore(s => s.pages);
    const create = useBuilderStore(s => s.createPageInDatabase);
    const navigate = useNavigate();
    const [adding, setAdding] = useState(false);
    async function add(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const name = String(fields.get('name') ?? '').trim();
        if (!name) return;
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
        const id = await create({name,slug,isHomepage:false,isPublic:false,layoutData:{content:[],root:{}}});
        if (id) navigate('/builder/' + encodeURIComponent(id));
    }
    return <main className="mx-auto max-w-3xl p-6">
        <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold">Offline pages</h1>
            <CopilotButton />
            <Button onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'New page'}</Button>
        </div>
        <p className="mt-2 mb-5 text-sm text-muted-foreground">
            Edit and save layouts here. Live data and publishing require a connection.
            Review new pages online before adding them to the server.
        </p>
        {adding && <form onSubmit={add} className="mb-4 flex gap-2">
            <Input name="name" aria-label="Page name" placeholder="Page name" required maxLength={160} />
            <Button type="submit">Create local draft</Button>
        </form>}
        {pages.map(page => <Link className="flex items-center justify-between rounded border px-4 py-3 mb-2 hover:bg-muted"
            key={page.id} to={'/builder/' + encodeURIComponent(page.id)}>
            <span>{page.name}</span><span className="text-xs text-muted-foreground">
                {page.id.startsWith('local-') ? 'Local draft' : '/' + page.slug}
            </span>
        </Link>)}
    </main>;
}

function OfflineWorkspace({store}: {store:BuilderStore}) {
    const [client] = useState(() => new QueryClient({ defaultOptions:{ queries:{ retry:false } } }));
    const [message, setMessage] = useState('');
    const unsaved = useBuilderStore(s => s.hasUnsavedChanges);
    useEffect(() => {
        // A cold offline unlock authorizes only the encrypted local editor. Never
        // enable dashboard routes or restore a cookie, token or admin session.
        const lock = () => location.reload();
        const changed = (e: StorageEvent) => {
            if (!e.key || e.key === 'fb.offline.v1.workspace' || e.key === 'frontbase:cookie-signout') lock();
        };
        const reconnect = () => {
            if (useBuilderStore.getState().hasUnsavedChanges) {
                setMessage('Save your edits before reconnecting.');
            } else location.replace(BASE_PATH + '/pages');
        };
        window.addEventListener('storage', changed);
        window.addEventListener('online', reconnect);
        return () => {
            window.removeEventListener('storage', changed);
            window.removeEventListener('online', reconnect);
            client.clear();
            setOfflineBuilderActive(false);
        };
    }, [client]);
    return <QueryClientProvider client={client}>
        <TooltipProvider>
            <Toaster/><Sonner/>
            <BrowserRouter basename={BASE_PATH}>
                <aside className="flex h-11 items-center justify-between gap-2 border-b bg-muted px-4 text-sm" aria-label="Offline workspace">
                    <span role="status">{unsaved ? message || 'Offline · Unsaved changes' : 'Offline · Saved on this device'}</span>
                    <div className="flex gap-1">
                        <Button size="sm" variant="outline" disabled={unsaved} onClick={() => location.reload()}>Lock</Button>
                        <Button size="sm" disabled={unsaved} onClick={() => location.replace(BASE_PATH + '/pages')}>Reconnect</Button>
                    </div>
                </aside>
                <div className="[&_.builder-shell]:h-[calc(100dvh-2.75rem)]">
                    <GlobalAgentChat deviceScope={store.scope} offline>
                    <Routes>
                        <Route path="/builder/:pageId" element={<BuilderPage />} />
                        <Route path="*" element={<OfflinePages />} />
                    </Routes>
                    </GlobalAgentChat>
                </div>
            </BrowserRouter>
        </TooltipProvider>
    </QueryClientProvider>;
}

export function OfflineAccess({children}: {children: ReactNode}) {
    const [state, setState] = useState<'checking'|'online'|'locked'|BuilderStore>(() =>
        hasWorkspaceOffline() && /^\/(?:$|pages\/?$|dashboard\/?$|builder\/)/.test(location.pathname.slice(BASE_PATH.length) || '/')
            ? 'checking' : 'online');
    const [error,setError] = useState('');
    const [accessChanged, setAccessChanged] = useState(false);
    // Cold unlock has no mounted BuilderDraftSync. Re-lock even if a switch
    // arrives while the device is deriving the key or reading saved pages.
    useEffect(() => {
        if (state === 'online') return;
        const onStorage = (event: StorageEvent) => {
            if (!offlineAuthChanged(event)) return;
            setAccessChanged(true);
            clearWorkspaceOffline();
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, [state]);
    const [busy,setBusy] = useState(false);
    useEffect(() => useAuthStore.subscribe((next, previous) => {
        if (!mustLockWorkspace(next, previous)) return;
        clearWorkspaceOffline();
        // A switch in this tab can arrive before a reconnect probe.
        if (!location.pathname.startsWith(BASE_PATH+'/builder/')) return;
        const expected = recoveryIdentity(previous._realUser ?? previous.user, previous._realTenant ?? previous.tenant);
        if (expected && next.isAuthenticated && useBuilderStore.getState().currentPageId) lockSession(expected);
    }), []);
    useEffect(() => {
        if (state !== 'checking') return;
        let active = true;
        void probeBuilderSession().then(result => {
            if (!active) return;
            if (result === 'denied') clearWorkspaceOffline();
            setState(result === 'offline' && hasWorkspaceOffline() ? 'locked' : 'online');
        }).catch(() => { if (active) setState('online'); });
        return () => { active = false; };
    }, [state]);
    async function unlock(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setBusy(true);
        setError('');
        const input = event.currentTarget;
        const secret = String(new FormData(input).get('passphrase') ?? '');
        input.reset();
        try {
            // Recheck on submission. A server refusal must never be treated as a lost connection.
            const status = await probeBuilderSession();
            if (status !== 'offline') {
                if (status === 'denied') clearWorkspaceOffline();
                setState('online');
                return;
            }
            if (useAuthStore.getState().isImpersonating) {
                setError('Restore the original account and reconnect before reopening offline drafts.');
                return;
            }
            const store = await unlockWorkspaceOffline(secret);
            const pages = await preparedPages(store);
            useBuilderStore.getState().reset();
            useBuilderStore.setState({ pages:pages.map(p=>({...p,containerStyles:p.layoutData?.root?.containerStyles})),
                hasUnsavedChanges:false, isInitialized:true, isPagesLoading:false });
            setOfflineBuilderActive(true);
            setState(store);
        } catch {
            setError('Could not unlock the saved workspace. Check the passphrase or reconnect to prepare this device.');
        } finally { setBusy(false); }
    }
    if (accessChanged) return <main className="mx-auto max-w-md space-y-4 px-5 py-20">
        <h1 className="text-2xl font-semibold">Workspace locked</h1>
        <p>Account or workspace access changed. Reconnect with the original account to recover saved drafts.</p>
        <Button onClick={() => location.reload()}>Retry connection</Button>
    </main>;
    if (state === 'online') return <>{children}</>;
    if (state === 'checking') return <p role="status" className="p-6">Checking workspace…</p>;
    if (state !== 'locked') return <OfflineWorkspace store={state}/>;
    if (!hasOfflinePassphrase()) return <main className="mx-auto max-w-md space-y-4 px-5 py-20">
        <h1 className="text-2xl font-semibold">Reconnect to unlock this workspace</h1>
        <p>Your offline data is encrypted. Sign in online to resume. To reopen without a connection later, set an offline passphrase in AI Agents → Workspace agent → Settings → Offline access.</p>
        <p className="text-sm text-muted-foreground">If your browser cleared this site’s storage, signing in restores synced records only. Unsynced edits can’t be recovered from the server.</p>
        <Button onClick={()=>location.reload()}>Retry connection</Button>
    </main>;
    return <main className="mx-auto max-w-md px-5 py-20">
        <h1 className="text-2xl font-semibold">Unlock offline workspace</h1>
        <p className="my-4 text-sm text-muted-foreground">Use the offline passphrase you chose when preparing this device.</p>
        <form onSubmit={unlock} className="space-y-3">
            <Input type="password" autoComplete="off" aria-label="Offline passphrase" name="passphrase" required />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button disabled={busy} type="submit">{busy ? 'Unlocking…' : 'Unlock'}</Button>
            <Button type="button" variant="ghost" onClick={() => location.reload()}>Retry connection</Button>
        </form>
    </main>;
}
