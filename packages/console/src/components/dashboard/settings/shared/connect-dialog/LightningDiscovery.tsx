import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { API_BASE } from '../edgeConstants';

type Option = { id: string; name: string };
type Props = {
    apiKey: string;
    account?: string;
    project: string;
    cluster: string;
    disabled: boolean;
    select: (project: string, cluster: string) => void;
};

export function LightningDiscovery({ apiKey, account, project, cluster, disabled, select }: Props) {
    const [teams, setTeams] = useState<Option[]>([]),
        [clouds, setClouds] = useState<Option[]>([]);
    const [message, setMessage] = useState(''),
        [busy, setBusy] = useState(false);
    const pending = useRef<AbortController | null>(null);
    const id = useId();
    useEffect(() => () => pending.current?.abort(), []);
    async function discover(team?: string) {
        pending.current?.abort();
        const controller = new AbortController();
        pending.current = controller;
        setBusy(true);
        setMessage('');
        setClouds([]);
        if (!team) setTeams([]);
        select(team || '', '');
        try {
            const load = async (project_id?: string): Promise<Option[]> => {
                const saved = account && !apiKey;
                const response = await fetch(
                    API_BASE +
                        '/api/edge-providers/' +
                        (saved ? 'discover-by-account/' + encodeURIComponent(account!) : 'discover'),
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        cache: 'no-store',
                        signal: controller.signal,
                        body: JSON.stringify(
                            saved
                                ? { project_id }
                                : { provider: 'lightning', credentials: { api_key: apiKey, project_id } },
                        ),
                    },
                );
                const data = await response.json();
                if (!response.ok || !data.success) throw Error(data.detail || 'Lightning discovery failed.');
                return data.resources;
            };
            if (!team) {
                const items = await load();
                if (controller.signal.aborted) return;
                setTeams(items);
                if (!items.length) setMessage('This key has no visible teamspaces.');
                if (items.length !== 1) return;
                team = items[0].id;
                select(team, '');
            }
            const items = await load(team);
            if (controller.signal.aborted) return;
            setClouds(items);
            if (items.length === 1) select(team, items[0].id);
            if (!items.length) setMessage('No cloud accounts are visible in this teamspace.');
        } catch (e) {
            if (!controller.signal.aborted) setMessage(e instanceof Error ? e.message : 'Lightning discovery failed.');
        } finally {
            if (!controller.signal.aborted) setBusy(false);
        }
    }
    const style = 'w-full rounded-md border bg-background px-3 py-2 text-sm';
    return (
        <div className="space-y-2">
            <Button
                type="button"
                variant="outline"
                disabled={disabled || busy || (!apiKey && !account)}
                onClick={() => void discover()}
            >
                Find teamspaces
            </Button>
            {!!teams.length && (
                <>
                    <Label htmlFor={id + '-team'}>Teamspace</Label>
                    <select
                        className={style}
                        id={id + '-team'}
                        value={project}
                        disabled={disabled}
                        onChange={(e) => void discover(e.target.value)}
                    >
                        <option value="" disabled>
                            Choose a teamspace
                        </option>
                        {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                                {t.name}
                            </option>
                        ))}
                    </select>
                </>
            )}
            {!!project && (
                <>
                    <Label htmlFor={id + '-cloud'}>Cloud account</Label>
                    <select
                        className={style}
                        id={id + '-cloud'}
                        value={cluster}
                        disabled={busy || disabled || !clouds.length}
                        onChange={(e) => select(project, e.target.value)}
                    >
                        <option value="" disabled>
                            Choose a cloud account
                        </option>
                        {clouds.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name}
                            </option>
                        ))}
                    </select>
                </>
            )}
            {(busy || message) && (
                <p role="status" className="text-sm">
                    {busy ? 'Looking up Lightning resources…' : message}
                </p>
            )}
        </div>
    );
}
