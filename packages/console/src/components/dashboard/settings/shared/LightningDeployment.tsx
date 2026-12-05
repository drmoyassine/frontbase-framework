import { useRef, useState } from 'react';
import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { API_BASE } from './edgeConstants';

type Run = { id: string; model: string; status: string };
const finished = (status: string) => status === 'stopped' || status === 'rejected';

async function request<T>(account: string, suffix: string, body?: object): Promise<T> {
    const response = await fetch(
        API_BASE + '/api/edge-lightning/' + encodeURIComponent(account) + '/deployments' + suffix,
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

export function lightningDeploymentQuery(account: string) {
    return queryOptions({
        queryKey: ['lightning-deployments', account],
        queryFn: () => request<Run[]>(account, ''),
        refetchInterval: (query) => (query.state.data?.some((run) => !finished(run.status)) ? 10000 : false),
    });
}

export function LightningDeploy({ account, close }: { account: string; close: () => void }) {
    const [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const id = useRef(crypto.randomUUID());
    const cache = useQueryClient();
    async function deploy() {
        setBusy(true);
        setError('');
        try {
            await request(account, '', { id: id.current });
            await cache.cancelQueries({ queryKey: ['lightning-deployments', account] });
            await Promise.all([
                cache.invalidateQueries({ queryKey: ['lightning-deployments', account] }),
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
            <p>Qwen3-1.7B · NVIDIA L4 · 4,096-token context</p>
            <p className="text-sm text-muted-foreground">
                One GPU replica runs until you stop the deployment. Lightning bills usage to the connected cloud
                account.
            </p>
            <Button disabled={busy} onClick={() => void deploy()}>
                {busy ? 'Submitting…' : 'Deploy Qwen'}
            </Button>
            {error && <p role="alert">{error}</p>}
        </div>
    );
}

export function LightningStop({ account, run }: { account: string; run: Run }) {
    const [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const cache = useQueryClient();
    async function stop() {
        setBusy(true);
        setError('');
        try {
            await request(account, '/' + encodeURIComponent(run.id) + '/stop', {});
            await cache.cancelQueries({ queryKey: ['lightning-deployments', account] });
            await Promise.all([
                cache.invalidateQueries({ queryKey: ['lightning-deployments', account] }),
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
            {!finished(run.status) && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void stop()}>
                    {busy ? 'Stopping…' : 'Stop GPU'}
                </Button>
            )}
            {error && <span role="alert">{error}</span>}
        </>
    );
}
