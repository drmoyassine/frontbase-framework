import React, { useRef, useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { API_BASE } from './edgeConstants';

async function request<T>(path: string, body?: object): Promise<T> {
    const response = await fetch(API_BASE + '/api/edge-kaggle/' + path, body ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store',
    } : { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'Request failed (' + response.status + ')');
    return data;
}

type Page = { items: string[]; next: string | null };
type Run = { id: string; base_url?: string; model: string; file?: string; status: string; notebook: string; generation: string; expired?: boolean };
type Credentials = { base_url: string; api_key: string; model: string };

export function kaggleDeploymentQuery(account: string) {
    return queryOptions({
        queryKey: ['kaggle-deployments', account],
        queryFn: () => request<Run[]>(account + '/deployments'),
        refetchInterval: query => query.state.data?.some(run =>
            !run.expired && !['stopped', 'failed'].includes(run.status)) ? 10000 : false,
    });
}

export function KaggleSession({ account, run, refresh }: { account: string; run: Run; refresh: () => void }) {
    const path = account + '/deployments/' + run.id;
    const [credentials, setCredentials] = useState<Credentials>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [check, setCheck] = useState(false);
    const remote = useQuery({ queryKey: ['kaggle-session', account, run.id, run.generation], queryFn: () => request<{status: string}>(path + '/status'), enabled: check, retry: false });
    const remoteEnded = ['COMPLETE', 'ERROR', 'CANCEL_ACKNOWLEDGED'].includes(remote.data?.status ?? '');
    const terminal = remoteEnded || ['stopped', 'failed'].includes(run.status);
    const rotation = useRef<HTMLDialogElement>(null);
    async function action(operation: 'stop' | 'restart' | 'rotate' | 'credentials') {
        setBusy(true); setError('');
        try {
            if (operation === 'stop' || operation === 'restart') {
                await request(path + '/' + operation, {});
                setCheck(false);
                refresh();
                if (check) void remote.refetch();
            } else {
                if (operation === 'rotate') {
                    setCredentials(undefined);
                    await request(path + '/rotate', {});
                }
                setCredentials(await request<Credentials>(path + '/credentials', {}));
            }
        } catch (e) { setError(String(e)); }
        finally { setBusy(false); }
    }
    return <section className="space-y-2 border-t pt-3">
        <p className="break-all text-sm font-medium">{run.model}</p>
        <p className="text-xs">{run.id.slice(0, 8)} · {remoteEnded ? remote.data?.status : run.status}</p>
        <a className="text-sm underline" href={run.notebook} target="_blank" rel="noreferrer">Open notebook and logs on Kaggle</a>
        <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => { if (check) void remote.refetch(); else setCheck(true); }}>Check Kaggle status</Button>
            <Button size="sm" disabled={busy} onClick={() => credentials ? setCredentials(undefined) : void action('credentials')}>{credentials ? 'Hide credentials' : 'Show endpoint and API key'}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => rotation.current?.showModal()}>Rotate inference key</Button>
            {terminal || run.expired ? <Button size="sm" disabled={busy} onClick={() => void action('restart')}>Start notebook again</Button>
                : run.status !== 'stop requested' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void action('stop')}>Stop session</Button>}
        </div>
        {remote.data && <p className="text-xs">Kaggle reports {remote.data.status}</p>}
        <dialog ref={rotation} aria-label="Rotate inference key" className="m-auto rounded border bg-background p-4 text-foreground">
            <form method="dialog" className="space-y-3">
                <p>Rotate the inference key? Clients using the current key will need the new one.</p>
                <div className="flex gap-2"><Button autoFocus variant="outline">Cancel</Button>
                    <Button onClick={() => void action('rotate')}>Rotate key</Button></div>
            </form>
        </dialog>
        {credentials && <div className="space-y-2">
            <label className="block">Base URL<Input readOnly value={credentials.base_url} /></label>
            <label className="block">API key<Input readOnly value={credentials.api_key} /></label>
            <p>Model ID <code>{credentials.model}</code></p>
        </div>}
        {(error || remote.error) && <p role="alert">{error || String(remote.error)}</p>}
    </section>;
}

export function KaggleDeploymentForm({ account }: {account: string}) {
    const [search, setSearch] = useState(''), [query, setQuery] = useState('');
    const [mine, setMine] = useState(true), [page, setPage] = useState(''), [filePage, setFilePage] = useState('');
    const [ref, setRef] = useState(''), [file, setFile] = useState('');
    const [minutes, setMinutes] = useState(60), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const submission = useRef({ selection: '', id: '' });
    const catalog = useQuery({ queryKey: ['kaggle-models', account, query, mine, page], queryFn: () =>
        request<Page>(account + '/models?' + new URLSearchParams({ q: query, mine: mine ? '1' : '0', page })) });
    const files = useQuery({ queryKey: ['kaggle-model-files', account, ref, filePage], enabled: !!ref, queryFn: () =>
        request<Page>(account + '/files?' + new URLSearchParams({ ref, page: filePage })) });
    const runs = useQuery(kaggleDeploymentQuery(account));
    function select(value: string) { setRef(value); setFile(''); setFilePage(''); }
    async function deploy() {
        setBusy(true); setError('');
        const selection = JSON.stringify([ref, file, minutes]);
        if (submission.current.selection !== selection) submission.current = { selection, id: crypto.randomUUID() };
        try {
            await request(account + '/deployments', { id: submission.current.id, ref, file, minutes });
            submission.current.selection = '';
        }
        catch (e) { setError(String(e)); }
        finally { await runs.refetch(); setBusy(false); }
    }
    return <div className="space-y-4">
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); setQuery(search); setPage(''); select(''); }}>
            <Input aria-label="Search Kaggle models" placeholder="Search Kaggle models" value={search} onChange={e => setSearch(e.target.value)} />
            <Button variant="outline">Search</Button>
        </form>
        <label className="flex gap-2"><input type="checkbox" checked={mine} onChange={e => { setMine(e.target.checked); setPage(''); select(''); }} /> Only models owned by this account</label>
        <label className="block">GGUF model version<select className="block w-full border bg-background p-2" value={ref} onChange={e => select(e.target.value)}>
            <option value="">{catalog.isLoading ? 'Loading models…' : catalog.data?.items.length ? 'Choose a model' : 'No compatible models on this page'}</option>
            {catalog.data?.items.map(s => <option key={s}>{s}</option>)}</select></label>
        {catalog.data?.next && <Button variant="outline" onClick={() => { setPage(catalog.data!.next!); select(''); }}>Next models</Button>}
        {ref && <label className="block">Model file<select className="block w-full border bg-background p-2" value={file} onChange={e => setFile(e.target.value)}>
            <option value="">{files.isLoading ? 'Loading files…' : files.data?.items.length ? 'Choose a GGUF file' : 'No supported files on this page'}</option>
            {files.data?.items.map(s => <option key={s}>{s}</option>)}</select></label>}
        {files.data?.next && <Button variant="outline" onClick={() => { setFilePage(files.data!.next!); setFile(''); }}>Next files</Button>}
        <label className="block">GPU session limit (minutes)<Input type="number" min={15} max={180} value={minutes} onChange={e => setMinutes(Number(e.target.value))} /></label>
        <Button disabled={busy || !ref || !file || minutes < 15 || minutes > 180} onClick={() => void deploy()}>{busy ? 'Submitting…' : 'Deploy on Kaggle'}</Button>
        {(error || catalog.error || files.error || runs.error) && <p role="alert">{error || String(catalog.error || files.error || runs.error)}</p>}
        {runs.data?.map(run => <KaggleSession key={run.id + run.generation} account={account} run={run} refresh={() => void runs.refetch()} />)}
    </div>;
}

export function KaggleDeployments({ account }: {account: string}) {
    const [open, setOpen] = useState(false);
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button size="sm" variant="outline">Model deployments</Button></DialogTrigger>
        <DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader>
            <DialogTitle>Kaggle model deployments</DialogTitle>
            <DialogDescription>Each notebook has a persistent inference URL and API key. Start its GPU session to serve chat completions, including streaming requests.</DialogDescription>
        </DialogHeader>{open && <KaggleDeploymentForm account={account} />}</DialogContent>
    </Dialog>;
}
