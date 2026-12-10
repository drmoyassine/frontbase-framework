import { WORKSPACE_DEFAULT_TOOL_CALLS, WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS, type LoopSettings } from '@frontbase/agent/control-plane';
import { AgentRevisionControls, type AgentRevisionState } from './AgentRevisionControls';
import { useEffect, useId, useRef, useState } from 'react';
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
    const loopHelp = useId();
    const defaultDraft = { name: 'Workspace Agent', systemPrompt: registry.defaultPrompt, tools: ['local_date'], skills: [] };
    const [revisions, setRevisions] = useState(registry.revisions);
    const [draft, setDraft] = useState<WorkspaceAgentDraft>(registry.revisions?.draft ?? registry.profile ?? defaultDraft);
    const [status, setStatus] = useState('');
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    if (!revisions) return <p role="alert">Revision controls could not load. Reload the editor to try again.</p>;

    const revision = revisions;
    const dirty = JSON.stringify(draft) !== JSON.stringify(revision.hasDraft ? revision.draft ?? defaultDraft : revision.active ?? defaultDraft);
    function updateLoop(change: LoopSettings) {
        setDraft(current => ({ ...current, loop: { ...current.loop, ...change } }));
    }
    function toggle(group: 'tools' | 'skills', id: string) {
        setDraft(current => ({ ...current, [group]: current[group].includes(id) ?
            current[group].filter(item => item !== id) : [...current[group], id] }));
    }
    async function update(method: 'PUT' | 'POST', body: object, message: string) {
        setBusy(true);
        setFailed(false);
        try {
            const next = await modelRequest<AgentRevisionState<WorkspaceAgentDraft>>(profileApi + '/revisions', {
                method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, version: revision.version }),
            });
            setRevisions(next);
            setDraft(next.hasDraft ? next.draft ?? defaultDraft : next.active ?? defaultDraft);
            client.setQueryData([...queryKey, true], { ...registry, profile: next.active, revisions: next });
            if (method === 'POST') {
                client.setQueryData([...queryKey, false], { ...registry, profile: next.active, revisions: undefined });
                void client.invalidateQueries({ queryKey: [...queryKey, false] });
            }
            setStatus(message);
        } catch (error) {
            setFailed(true);
            setStatus(error instanceof Error ? error.message : 'Could not update the profile.');
        } finally { setBusy(false); }
    }
    function preview() {
        const candidate = revision.draft ?? defaultDraft;
        const allowed = revision.active?.tools ?? defaultDraft.tools;
        window.dispatchEvent(new CustomEvent(openWorkspaceAgentTest, { detail: {
            ...registry, profile: { ...candidate, tools: candidate.tools.filter(name => allowed.includes(name)) },
        } }));
    }
    return <div className="space-y-4">
        <form aria-label="Workspace agent draft" onSubmit={event => {
            event.preventDefault();
            void update('PUT', { profile: draft }, 'Draft saved.');
        }}>
            <fieldset disabled={busy} className="space-y-4"><legend className="sr-only">Workspace profile</legend>
                <label className="block">Profile name<Input name="name" required value={draft.name} maxLength={100} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
                <label className="block">System prompt<Textarea name="systemPrompt" required value={draft.systemPrompt} maxLength={4000} rows={7} onChange={event => setDraft({ ...draft, systemPrompt: event.target.value })} /></label>
                <fieldset className="grid gap-2 rounded-md border p-3" aria-describedby={loopHelp}>
                    <legend>Turn limits and tool calling</legend>
                    <fieldset className="flex flex-wrap gap-3">
                        <legend className="text-sm">Preferred tool mode</legend>
                        {(["auto", "native", "text"] as const).map(mode => <label key={mode} className="flex items-center gap-2">
                            <input type="radio" name="toolCalling" value={mode} checked={(draft.loop?.toolCalling ?? "auto") === mode}
                                onChange={() => updateLoop({ toolCalling: mode })} />
                            {mode === "auto" ? "Automatic" : mode === "native" ? "Native" : "Text"}
                        </label>)}
                    </fieldset>
                    <label className="block">Tool calls per turn
                        <Input type="number" name="maxToolSteps" min={1} max={WORKSPACE_MAX_TOOL_CALLS} step={1}
                            value={draft.loop?.maxToolSteps ?? ""} placeholder={String(WORKSPACE_DEFAULT_TOOL_CALLS)}
                            onChange={event => updateLoop({ maxToolSteps: event.target.value ? event.target.valueAsNumber : null })} />
                    </label>
                    <label className="block">Turn deadline (ms)
                        <Input type="number" name="turnBudgetMs" min={1} max={WORKSPACE_MAX_TURN_MS} step={1}
                            value={draft.loop?.turnBudgetMs ?? ""}
                            onChange={event => updateLoop({ turnBudgetMs: event.target.value ? event.target.valueAsNumber : null })} />
                    </label>
                    <p className="text-sm text-muted-foreground" id={loopHelp}>
                        Blank limits use runtime defaults. Hosted runtimes may shorten the deadline. Text mode is available in Zig
                        and for wllama turns without images. Hosted models and wllama image turns use native calls when supported.
                    </p>
                </fieldset>
                <fieldset className="grid gap-2 rounded-md border p-3"><legend>Tools</legend>
                    {registry.tools.map(tool => <label key={tool.name} className="flex items-baseline gap-2">
                        <input name="tools" value={tool.name} type="checkbox" checked={draft.tools.includes(tool.name)} onChange={() => toggle('tools', tool.name)} />
                        <span>{tool.label}{tool.write && ' (write)'}</span>
                    </label>)}
                </fieldset>
                <fieldset className="grid gap-2 rounded-md border p-3"><legend>Skills</legend>
                    {registry.skills.map(skill => <label key={skill.id}>
                        <input name="skills" value={skill.id} type="checkbox" checked={draft.skills.includes(skill.id)} onChange={() => toggle('skills', skill.id)} /> {skill.name}
                    </label>)}
                    {registry.skills.length === 0 && <p className="text-sm text-muted-foreground">No configured workspace skills.</p>}
                </fieldset>
                <div className="flex flex-wrap gap-2">
                    <Button type="submit">Save draft</Button>
                    <Button type="button" variant="outline" disabled={dirty || !revision.hasDraft} onClick={preview}>
                        Test saved draft
                    </Button>
                    <Button type="button" variant="outline" onClick={() => void update('PUT', { profile: null }, 'Default settings saved as a draft.')}>Draft default settings</Button>
                </div>
                {revision.hasDraft && <p className="text-sm text-muted-foreground">Test chats use the draft prompt with tools already allowed by the published profile.</p>}
            </fieldset>
        </form>
        <AgentRevisionControls state={revision} disabled={busy} dirty={dirty}
            onApply={action => void update('POST', action, action.action === 'publish' ? 'Published for Workspace Agent chats.' : 'Previous settings published as a new revision.')} />
        <p role={failed ? 'alert' : 'status'}>{status}</p>
    </div>;
}
