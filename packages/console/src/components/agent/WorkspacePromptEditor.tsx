import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuthStore } from '@/stores/auth';
import { modelRequest } from './workspaceModels';
import { openWorkspaceAgentTest, profileApi, useWorkspaceAgentProfile, type WorkspaceAgentDraft, type WorkspaceAgentProfile } from './workspaceAgentProfile';

export function WorkspacePromptEditor() {
    const role = useAuthStore(s => s.user?.role);
    const allowed = !!role && ['master', 'master_admin', 'owner', 'tenant_admin', 'admin'].includes(role);
    const [open, setOpen] = useState(false);
    const title = useRef<HTMLHeadingElement>(null);
    const registry = useWorkspaceAgentProfile(allowed && open, true);
    useEffect(() => {
        if (!allowed) return;
        let firstKeyAt = -Infinity;
        function keydown(event: KeyboardEvent) {
            if (!event.ctrlKey || !event.shiftKey || event.repeat || event.isComposing || event.altKey || event.metaKey) return;
            if (event.key === '+' || event.code === 'Equal' || event.code === 'Period' || event.code === 'NumpadAdd') {
                firstKeyAt = performance.now();
                event.preventDefault();
            } else if ((event.code === 'Minus' || event.code === 'NumpadSubtract') && performance.now() - firstKeyAt < 1500) {
                firstKeyAt = -Infinity;
                event.preventDefault();
                setOpen(value => !value);
            }
        }
        window.addEventListener('keydown', keydown);
        return () => window.removeEventListener('keydown', keydown);
    }, [allowed]);
    useEffect(() => { if (open) title.current?.focus(); }, [open]);
    if (!allowed || !open) return null;
    return <Card>
        <CardHeader><CardTitle tabIndex={-1} ref={title}>Workspace Agent Prompt Editor</CardTitle></CardHeader>
        <CardContent>
            {registry.data ? <Editor registry={registry.data} queryKey={registry.queryKey} /> :
                <p role="status">{registry.isError ? 'Could not load your prompt editor.' : 'Loading your workspace prompt…'}</p>}
        </CardContent>
    </Card>;
}

function Editor({ registry, queryKey }: { registry: WorkspaceAgentProfile; queryKey: unknown[] }) {
    const client = useQueryClient();
    const defaultDraft = { name: 'Workspace Agent', systemPrompt: registry.defaultPrompt, tools: ['local_date'], skills: [] };
    const [draft, setDraft] = useState<WorkspaceAgentDraft>(registry.profile ?? defaultDraft);
    const [status, setStatus] = useState('');
    const [busy, setBusy] = useState(false);
    function toggle(group: 'tools' | 'skills', id: string) {
        setDraft(current => ({ ...current, [group]: current[group].includes(id) ?
            current[group].filter(item => item !== id) : [...current[group], id] }));
    }
    async function save(value: WorkspaceAgentDraft | null, test = false) {
        setBusy(true);
        try {
            await modelRequest(profileApi, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
            await client.invalidateQueries({ queryKey });
            client.setQueryData([...queryKey, false], { ...registry, profile: value });
            if (!value) setDraft(defaultDraft);
            setStatus(value ? 'Saved for your Workspace Agent chats.' : 'Restored the default Workspace Agent profile.');
            if (test) window.dispatchEvent(new Event(openWorkspaceAgentTest));
        } catch (error) {
            setStatus(error instanceof Error ? error.message : 'Could not save profile.');
        } finally { setBusy(false); }
    }
    return <fieldset disabled={busy} className="space-y-4">
        <label className="block">Profile name<Input value={draft.name} maxLength={100} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label className="block">System prompt<Textarea value={draft.systemPrompt} maxLength={4000} rows={7} onChange={event => setDraft({ ...draft, systemPrompt: event.target.value })} /></label>
        <fieldset className="grid gap-2 rounded-md border p-3"><legend>Tools</legend>
            {registry.tools.map(tool => <label key={tool.name} className="flex items-baseline gap-2">
                <input type="checkbox" checked={draft.tools.includes(tool.name)} onChange={() => toggle('tools', tool.name)} />
                <span>{tool.label}{tool.write && ' (write)'}</span>
            </label>)}
        </fieldset>
        <fieldset className="grid gap-2 rounded-md border p-3"><legend>Skills</legend>
            {registry.skills.map(skill => <label key={skill.id}>
                <input type="checkbox" checked={draft.skills.includes(skill.id)} onChange={() => toggle('skills', skill.id)} /> {skill.name}
            </label>)}
            {registry.skills.length === 0 && <p className="text-sm text-muted-foreground">No configured workspace skills.</p>}
        </fieldset>
        <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save(draft)} disabled={!draft.name.trim() || !draft.systemPrompt.trim()}>Save my profile</Button>
            <Button variant="outline" onClick={() => void save(draft, true)} disabled={!draft.name.trim() || !draft.systemPrompt.trim()}>
                Save and test in new chat
            </Button>
            <Button variant="outline" onClick={() => void save(null)}>Use default profile</Button>
        </div>
        <p role="status">{status}</p>
    </fieldset>;
}
