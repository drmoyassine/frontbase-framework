import { useRef, useState } from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { API_BASE } from './edgeConstants';

type Run = { id: string; model: string; status: string; retryEndpoint?:boolean; studio?:boolean };
const finished = (status: string) => status === 'stopped' || status === 'rejected' || status === 'endpoint blocked';

async function request<T>(account: string, suffix: string, body?: object, provider='lightning'): Promise<T> {
    const response = await fetch(
        API_BASE + '/api/edge-'+provider+'/' + encodeURIComponent(account) + '/deployments' + suffix,
        {
            method: body ? 'POST' : 'GET',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body),
        },
    );
    const data = await response.json();
    if (!response.ok) throw Error(data.detail || 'Lightning request failed');
    return data;
}

export function lightningDeploymentQuery(account: string, provider='lightning') {
    return queryOptions({
        queryKey: [provider+'-deployments', account],
        queryFn: () => request<Run[]>(account, '', undefined, provider),
        refetchInterval: (query) => (query.state.data?.some((run) => !finished(run.status)) ? 10000 : false),
    });
}

export function LightningDeploy({ account, close, provider='lightning' }: { account: string; close: () => void; provider?:string }) {
    const [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const [mode,setMode]=useState('studio'),[cloud,setCloud]=useState('');
    const clouds=useQuery({queryKey:['lightning-studio-clouds',account],enabled:provider==='lightning' && mode==='studio',queryFn:async()=>{
        const response=await fetch(API_BASE+'/api/edge-lightning/'+encodeURIComponent(account)+'/studio-clouds',{cache:'no-store'});
        if(!response.ok) throw Error('Could not load Studio cloud accounts.');
        return await response.json() as {id:string;name:string}[];
    }});
    const selected=cloud || clouds.data?.[0]?.id;
    const id = useRef(crypto.randomUUID());
    const cache = useQueryClient();
    async function deploy() {
        setBusy(true);
        setError('');
        try {
            await request(account, '', { id: id.current, ...(provider==='lightning' && mode==='studio'&&{studioCloud:selected}) },provider);
            await cache.cancelQueries({ queryKey: [provider+'-deployments', account] });
            await Promise.all([
                cache.invalidateQueries({ queryKey: [provider+'-deployments', account] }),
                cache.invalidateQueries({ queryKey: ['workspace-model-sources'] }),
            ]);
            close();
        } catch (e) {
            setError(String(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className="space-y-3">
            {provider==='huggingface' ? <p>Deploy Qwen3-1.7B as a private Gradio Space on ZeroGPU. GPU time is allocated per request. Pause the Space in Edge Compute when finished.</p> : <>
            <label className="block">Run Qwen on <select disabled={busy} value={mode} onChange={e=>{setMode(e.target.value);id.current=crypto.randomUUID();setError('')}}>
                <option value="studio">Lightning Studio</option><option value="deployment">Managed deployment</option>
            </select></label>
            {mode==='studio' && <label className="block">Studio cloud account <select disabled={busy || !clouds.data?.length} value={selected ?? ''} onChange={e=>{setCloud(e.target.value);id.current=crypto.randomUUID();setError('')}}>
                {!clouds.data?.length && <option>{clouds.isPending?'Loading cloud accounts…':'No AWS or GCP account available'}</option>}
                {clouds.data?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>}
            {mode==='studio' && clouds.isError && <p role="alert">{String(clouds.error)}</p>}
            <p>Qwen3-1.7B · NVIDIA L4 · 4,096-token context</p>
            <p className="text-sm text-muted-foreground">
                {mode==='studio'?'The GPU stops after 30 minutes. Restart this Studio to reuse its API connection.':'One GPU replica runs until you stop the deployment.'} Lightning bills GPU time to the selected cloud account.
            </p>
            </>}
            <Button disabled={busy || (provider==='lightning' && mode==='studio' && !selected)} onClick={() => void deploy()}>
                {busy ? 'Submitting…' : 'Deploy Qwen'}
            </Button>
            {error && <p role="alert">{error}</p>}
        </div>
    );
}

export function LightningStop({ account, run, provider='lightning' }: { account: string; run: Run; provider?:string }) {
    const [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const cache = useQueryClient();
    const restarting=run.retryEndpoint || (run.studio && run.status==='stopped');
    async function stop() {
        setBusy(true);
        setError('');
        try {
            await request(account, '/' + encodeURIComponent(run.id) + (restarting?'/start':'/stop'), {},provider);
            await cache.cancelQueries({ queryKey: [provider+'-deployments', account] });
            await Promise.all([
                cache.invalidateQueries({ queryKey: [provider+'-deployments', account] }),
                cache.invalidateQueries({ queryKey: ['workspace-model-sources'] }),
            ]);
        } catch (e) {
            setError(String(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <>
            {(restarting || !finished(run.status)) && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void stop()}>
                    {busy ? 'Updating...' : run.retryEndpoint ? 'Retry endpoint setup' : restarting ? 'Restart GPU' : 'Stop GPU'}
                </Button>
            )}
            {run.studio && ['stopped','ready'].includes(run.status) && <Button size="sm" variant="outline" onClick={async()=>{
                try { const connection=await request(account,'/'+encodeURIComponent(run.id)+'/connection'); await navigator.clipboard.writeText(JSON.stringify(connection));setError('API connection copied.'); }
                catch {setError('Could not copy the API connection.');}
            }}>Copy API connection</Button>}
            {error && <span role="alert">{error}</span>}
        </>
    );
}
