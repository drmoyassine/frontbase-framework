import {ScreenProvider} from './ScreenCheckControl';
import {MemoryLoop,MemorySettings} from './MemorySettings';
import {validMemoryPreset} from '@frontbase/agent/control-plane';
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bot, History, PanelsTopLeft, Play, Settings2, Workflow, X } from 'lucide-react';
import { AgentRevisionControls, type AgentRevisionState } from './AgentRevisionControls';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { WorkspacePromptOrder } from './WorkspacePromptOrder';
import { PromptSectionsEditor } from './PromptSectionsEditor';
import { WorkspaceCapabilities } from './WorkspaceCapabilities';
import { ContextAllocationSettings } from './ContextAllocationSettings';
import { workspaceLimits, workspaceGrants, generationError, defaultGeneration, validContextAllocation } from '@frontbase/agent/control-plane';
import { WorkspaceLoopEditor, workspaceLoopError } from './WorkspaceLoopEditor';
import { assemblePrompt, defaultWorkspaceDraft, editProfile, runtimeProfile } from './promptSections';
import { useAuthStore } from '@/stores/auth';
import { deviceId, deviceModel, modelRequest, sourceLabel, useModelCatalog } from './workspaceModels';
import { profileApi, useWorkspaceAgentProfile, type WorkspaceAgentDraft, type WorkspaceAgentProfile } from './workspaceAgentProfile';
import type { FlowReplay, LoopStep } from './workspaceTestTrace';

const TestPanel = lazy(() => import('./WorkspaceTestPanel').then(module => ({ default: module.WorkspaceTestPanel })));
const tabs = [['Prompt', PanelsTopLeft], ['Loop', Workflow], ['Settings', Settings2]] as const;
type Tab = typeof tabs[number][0];

function PublishedRuntime({ readiness }: { readiness?: string }) {
    const { catalog, preferred, sources } = useModelCatalog(true);
    const source = sources.find(item => item.id === (preferred?.source ?? deviceId));
    const model = preferred?.model ?? deviceModel;
    if (catalog.isLoading) return <>Checking runtime…</>;
    if (!source || catalog.error) return <>Runtime unavailable</>;
    return <>{source.id === deviceId ? ['Browser', sourceLabel(source, model), readiness].filter(Boolean).join(' · ')
        : source.hosted ? 'Docker · ' + model : sourceLabel(source) + ' · ' + model}</>;
}

export function WorkspacePromptEditor({ settings, accountSettings, readiness, studio }: {
    settings?: ReactNode; accountSettings?: ReactNode; readiness?: string; studio?: Tab;
}) {
    const role = useAuthStore(s => s.user?.role);
    const allowed = !!role && ['master', 'master_admin', 'owner', 'tenant_admin', 'admin'].includes(role);
    const [open, setOpen] = useState(!!studio);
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
    useEffect(() => { if (open && !studio) title.current?.focus(); }, [open, studio]);
    const defaults = accountSettings && <details className="rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">Account defaults for other agents</summary>
        <p className="my-2 text-sm text-muted-foreground">Workspace Agent uses its own published prompt, response settings and tool grants.</p>
        {accountSettings}
    </details>;
    if (!allowed || !open) return <>{studio && allowed && <Button onClick={() => setOpen(true)}>Open editor</Button>}{settings}{defaults}</>;
    return <section className="min-w-0 rounded-xl border bg-card text-card-foreground" aria-label="FrontAgent editor">
        <h2 tabIndex={-1} ref={title} className="sr-only">Workspace Agent Prompt Editor</h2>
        {registry.data?.revisions ? <Editor key={JSON.stringify(registry.queryKey)} registry={registry.data}
            queryKey={registry.queryKey} settings={<>{settings}{defaults}</>} studio={studio} readiness={readiness} /> :
            registry.isError || registry.data ? <div className="space-y-4 p-4">
                <p role="alert">Workspace editor unavailable. Check your connection and administrator access.</p>
                {settings}{defaults}
            </div> : <p className="p-4" role="status">Loading your workspace prompt…</p>}
    </section>;
}

function Editor({ registry, queryKey, settings, studio, readiness }: { studio: Tab | undefined; readiness?: string; registry: WorkspaceAgentProfile; queryKey: unknown[]; settings?: ReactNode }) {
    const client = useQueryClient();
    const [tab, setTab] = useState<Tab>(studio ?? 'Prompt');
    useEffect(() => { if (studio) setTab(studio); }, [studio]);
    const [history, setHistory] = useState(false);
    const [test, setTest] = useState(false);
    const [replay,setReplay]=useState<FlowReplay>();
    const [activeStep, setActiveStep] = useState<LoopStep>();
    const toolsRef = useRef<HTMLDetailsElement>(null);
    const id = useId();
    const defaultDraft = defaultWorkspaceDraft(registry.defaultPrompt);
    const [revisions, setRevisions] = useState(registry.revisions);
    function savedForm(state?: AgentRevisionState<WorkspaceAgentDraft>) {
        return editProfile((state?.hasDraft ? state.draft : state?.active) ?? defaultDraft);
    }
    const [draft, setDraft] = useState(() => savedForm(revisions));
    const [status, setStatus] = useState('');
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    if (!revisions) return <p role="alert" className="p-4">Revision controls could not load. Reload the editor to try again.</p>;

    const revision = revisions;
    const dirty = JSON.stringify(draft) !== JSON.stringify(savedForm(revision));
    const { sections, ...fields } = draft;
    const { systemPrompt, promptSections, error: promptError } = assemblePrompt(sections);
    const error = promptError || (draft.context?.memory&&!validMemoryPreset(draft.context.memory)?'Complete the memory identifiers in Settings.':'') || workspaceLoopError(draft.loop) ||
        (draft.context?.allocation && !validContextAllocation(draft.context.allocation) ? 'Check section minimums, maximums and reserves in Settings.' : '') || generationError(draft.generation ?? defaultGeneration) || (!draft.name.trim() ? 'Enter a profile name in Settings.' : '');
    const grants = revision.active?.tools ?? defaultDraft.tools;
    const publicFields = { defaultPrompt: registry.defaultPrompt, skills: registry.skills, tools: registry.tools };
    const published = { ...publicFields, profile: runtimeProfile(revision.active) };
    // A draft can narrow current permissions, never expand them. The API rechecks each call.
    const candidate = { ...publicFields, profile: { ...fields, systemPrompt, tools: workspaceGrants(revision.active?.loop, grants, registry.tools).filter(t => fields.tools.includes(t.name)).map(t => t.name) } };
    const limits=workspaceLimits(draft.loop);
    const previous = revision.revisions.filter(item => item.revision !== revision.activeRevision).length;
    function showTools() {
        setTab('Prompt');
        requestAnimationFrame(() => {
            if (!toolsRef.current) return;
            toolsRef.current.open = true;
            toolsRef.current.querySelector('summary')?.focus();
        });
    }
    async function update(method: 'PUT' | 'POST', body: object, message: string) {
        setBusy(true);
        setFailed(false);
        try {
            const next = await modelRequest<AgentRevisionState<WorkspaceAgentDraft>>(profileApi + '/revisions', {
                method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, version: revision.version }),
            });
            setRevisions(next);
            setActiveStep(undefined);
            setDraft(savedForm(next));
            const profile = runtimeProfile(next.active);
            client.setQueryData([...queryKey, true], { ...registry, profile, revisions: next });
            if (method === 'POST') {
                client.setQueryData([...queryKey, false], { ...registry, profile, revisions: undefined });
                void client.invalidateQueries({ queryKey: [...queryKey, false] });
            }
            setStatus(message);
            setHistory(false);
        } catch (error) {
            setFailed(true);
            setStatus(error instanceof Error ? error.message : 'Could not update the profile.');
        } finally { setBusy(false); }
    }

    const save = () => {
        if (!error && !busy) void update('PUT', { profile: { ...fields, systemPrompt, promptSections } }, 'Draft saved.');
    };
    const publish = () => void update('POST', { action: 'publish' }, 'Published for Workspace Agent chats.');
    const closeTest = () => { setTest(false); setActiveStep(undefined); };
    return <ScreenProvider>
        <header className="flex flex-wrap items-center justify-between gap-2 p-3 pb-1 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
                <span className="rounded-lg bg-primary p-2 text-primary-foreground"><Bot className="size-5" /></span>
                <div className="min-w-0">
                    <h3 className="break-words text-base font-semibold">{draft.name || 'Workspace Agent'}</h3>
                    <p className="text-xs text-muted-foreground">
                        {revision.activeRevision == null ? 'Unpublished' : 'Published revision ' + revision.activeRevision}
                        {studio && <> · <PublishedRuntime readiness={readiness} /></>}
                        {dirty ? ' · Unsaved edits' : revision.hasDraft ? ' · Saved draft' : ''}
                    </p>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" size="sm" variant="ghost" aria-label="Revision history" aria-expanded={history}
                    title="Revision history" onClick={() => setHistory(v => !v)}><History />{previous > 0 && previous}</Button>
                <Button type="button" size="sm" variant="outline" disabled={busy || !!error} onClick={save}>Save draft</Button>
                <Button type="button" size="sm" disabled={busy || dirty || !revision.hasDraft || !!error} onClick={publish}>Publish draft</Button>
            </div>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-1 border-b px-3 sm:px-4">
            <div role="group" aria-label="Editor tabs" className="flex gap-3 sm:gap-5">
                {tabs.map(([label, Icon]) => <button key={label} type="button" aria-pressed={tab === label}
                    aria-controls={id + label} onClick={() => setTab(label)}
                    className={cn('inline-flex items-center gap-1.5 border-b-2 py-3 text-sm font-medium hover:text-foreground',
                        tab === label ? 'border-primary' : 'border-transparent text-muted-foreground')}>
                    <Icon className="hidden size-4 sm:block" />{label}
                </button>)}
            </div>
            <Button type="button" size="sm" variant={test ? 'secondary' : 'outline'} aria-expanded={test}
                onClick={() => test ? closeTest() : setTest(true)} className="my-1 px-2">
                {test ? <X /> : <Play />}Test
            </Button>
        </div>
        {history && <div className="p-3 pb-0">
            <AgentRevisionControls state={revision} historyOnly disabled={busy} dirty={dirty}
                onApply={action => void update('POST', action, 'Previous settings published as a new revision.')} />
        </div>}
        <p role={failed ? 'alert' : 'status'} className={cn('px-4 pt-2 text-sm empty:hidden', failed && 'text-destructive')}>
            {dirty && !failed ? '' : status}
        </p>
        {error && !(promptError && tab === 'Prompt') && <p role="alert" className="px-4 pt-2 text-sm text-destructive">{error}</p>}
        <div className={cn('grid min-w-0 gap-4 p-3 sm:p-4', test && 'xl:grid-cols-[minmax(0,1fr)_minmax(20rem,37%)]')}>
            <div className="min-w-0">
                <form aria-label="Workspace agent draft" onSubmit={e => { e.preventDefault(); save(); }}>
                    <fieldset className="min-w-0" disabled={busy}>
                        <legend className="sr-only">Workspace profile</legend>
                        <div id={id + 'Prompt'} hidden={tab !== 'Prompt'}>
                            <PromptSectionsEditor key={revision.version} sections={sections} prompt={systemPrompt} error={promptError}
                                onChange={next => setDraft(current => ({ ...current, sections: next }))}
                                capabilities={<><WorkspaceCapabilities visible={tab==='Prompt'} registry={registry} tools={draft.tools} skills={draft.skills}
                                    context={draft.context} onContext={context => setDraft(current => ({ ...current, context }))}
                                    published={grants} toolsRef={toolsRef} openLoop={() => setTab('Loop')}
                                    onTools={tools => setDraft(current => ({ ...current, tools }))}
                                    onSkills={skills => setDraft(current => ({ ...current, skills }))} />
                                    <WorkspacePromptOrder profile={{...fields, systemPrompt}} registry={registry}
                                        updateLoop={loop => setDraft(current => ({...current, loop}))} />
                                </>} />
                        </div>
                        <div id={id + 'Loop'} hidden={tab !== 'Loop'} className="space-y-3">
                            <MemoryLoop context={draft.context} onChange={context=>setDraft(current=>({...current,context}))}/>
                            <WorkspaceLoopEditor loop={draft.loop} toolCount={draft.tools.length} activeStep={activeStep} replay={replay}
                                updateLoop={patch => setDraft(current => ({ ...current, loop: { ...current.loop, ...patch } }))}
                                openTools={showTools} openSettings={() => setTab('Settings')} />
                        </div>
                        <div id={id + 'Settings'} hidden={tab !== 'Settings'} className="space-y-3">
                            <label className="grid gap-1 text-sm">Profile name
                                <Input name="name" required value={draft.name} maxLength={100}
                                    onChange={e => setDraft({ ...draft, name: e.target.value })} />
                            </label>
                            <details className="rounded-lg border p-3 text-sm">
                                <summary className="cursor-pointer font-medium">Which settings apply?</summary>
                                <dl className="mt-2 space-y-2 text-xs text-muted-foreground">
                                    <div><dt className="font-medium text-foreground">All runtimes</dt>
                                        <dd>Instructions, history, access rules and turn limits follow the revision. Choose the model and context window in Workspace Agent settings.</dd></div>
                                    <div><dt className="font-medium text-foreground">Browser</dt>
                                        <dd>CPU threads, Top K, Min P, repetition penalty and session reuse apply on this device. Qwen supports thinking. Text tool calling is available on text turns.</dd></div>
                                    <div><dt className="font-medium text-foreground">Docker and connected providers</dt>
                                        <dd>Use native tools where supported. Providers can further restrict sampling, stop phrases, context and deadlines. Device-only references stay in the browser.</dd></div>
                                    <div><dt className="font-medium text-foreground">Hugging Face Spaces</dt>
                                        <dd>The Gradio preset accepts messages only. It uses greedy decoding and a 512-token reply limit. Tool calls, sampling overrides and stop phrases are unavailable.</dd></div>
                                </dl>
                            </details>
                            <section aria-label="Turn budget" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
                                <div className="min-w-0 space-y-1">
                                    <h4 className="text-sm font-medium">Turn budget</h4>
                                    <p className="text-xs text-muted-foreground">
                                        {limits.passes} model {limits.passes===1?'pass':'passes'} max · {draft.loop?.turnBudgetMs ? draft.loop.turnBudgetMs.toLocaleString()+' ms' : 'Runtime deadline'}
                                        {' · '}{draft.generation?.maxOutputTokens ? draft.generation.maxOutputTokens+' reply tokens' : 'Model reply limit'}
                                    </p>
                                    <p className="text-xs text-muted-foreground">Check Test → Stats for the limits applied to one turn.</p>
                                </div>
                                <Button type="button" size="sm" variant="outline" onClick={()=>{
                                    setTab('Loop');
                                    requestAnimationFrame(()=>document.getElementById(id+'Loop')?.querySelector<HTMLInputElement>('input[name=turnBudgetMs]')?.focus());
                                }}>Edit loop limits</Button>
                            </section>
                            <MemorySettings published={dirty || revision.hasDraft ? null : revision.activeRevision} context={draft.context} onChange={context=>setDraft(current=>({...current,context}))}/>
                            <ContextAllocationSettings context={draft.context} onChange={context=>setDraft(current=>({...current,context}))}/>
                            <details className="rounded-lg border p-3 text-sm">
                                <summary className="cursor-pointer font-medium">Response settings</summary>
                                <label className="my-3 flex items-center gap-2">
                                    <input type="checkbox" checked={!!draft.loop?.views}
                                        onChange={e=>setDraft({...draft,loop:{...draft.loop,views:e.target.checked}})} />Allow cards, metrics, tables and bar charts in replies
                                </label>
                                <p className="my-2 text-xs text-muted-foreground">Leave blank for model defaults. These settings travel with the published revision. Provider limits still apply.</p>
                                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
                                    {([['maxOutputTokens','Reply limit (tokens)',1,1024,1], ['temperature','Temperature',0,2,0.01],
                                       ['topP','Top P',0.01,1,0.01]] as const).map(([key,label,min,max,step]) =>
                                        <label key={key} className="grid gap-1">{label}
                                            <Input type="number" name={key} min={min} max={max} step={step} placeholder="Model default"
                                                value={draft.generation?.[key] ?? ''} onChange={e=>{
                                                    const value=e.target.value ? e.target.valueAsNumber : null;
                                                    setDraft(current=>({...current,generation:{...defaultGeneration,...current.generation,[key]:value}}));
                                                }} />
                                        </label>)}
                                </div>
                                <label className="mt-3 grid gap-1">Stop phrases
                                    <textarea rows={2} className="rounded-md border bg-background p-2"
                                        placeholder="One phrase per line, up to four" defaultValue={draft.loop?.stopSequences?.join('\n') ?? ''}
                                        key={revision.version}
                                        onChange={event=>{
                                            const next = {...draft.loop};
                                            const stops = event.target.value.split('\n').filter(line=>line.trim());
                                            if (stops.length) next.stopSequences=stops;
                                            else delete next.stopSequences;
                                            setDraft({...draft,loop:next});
                                        }}/>
                                </label>
                                <p className="mt-1 text-xs text-muted-foreground">Stop generation before a matching phrase. Use only with models that support custom stops.</p>
                            </details>
                            <details className="rounded-lg border p-3 text-sm">
                                <summary className="cursor-pointer font-medium">Browser performance</summary>
                                <p className="my-2 text-xs text-muted-foreground">These settings apply only to wllama. Available cores and browser isolation can reduce the thread count. Sampling filters need a temperature above zero.</p>
                                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
                                    {([['browserThreads','CPU threads',1,12,1,6],['browserTopK','Top K',1,200,1,null],
                                       ['browserMinP','Min P',0,1,0.01,null],
                                       ['browserRepetitionPenalty','Repetition penalty',1,2,0.01,null],
                                       ['browserRetentionMinutes','Keep session (minutes)',0,15,1,15]] as const).map(([key,label,min,max,step,hint])=>
                                        <label key={key} className="grid gap-1">{label}
                                            <Input type="number" name={key} min={min} max={max} step={step}
                                                placeholder={hint ? String(hint) : 'Runtime default'} value={draft.loop?.[key] ?? ''}
                                                onChange={e=>{
                                                    const next={...draft.loop};
                                                    if(e.target.value)next[key]=e.target.valueAsNumber;else delete next[key];
                                                    setDraft({...draft,loop:next});
                                                }}/>
                                        </label>)}
                                </div>
                                <label className="mt-3 flex items-center gap-2">
                                    <input type="checkbox" checked={draft.loop?.reusePrefix!==false}
                                        onChange={e=>setDraft({...draft,loop:{...draft.loop,reusePrefix:e.target.checked}})}/>
                                    Reuse matching prompt tokens
                                </label>
                                <p className="mt-1 text-xs text-muted-foreground">After switching to a hosted model, keep this chat’s session in RAM for up to 15 minutes. Set 0 to release it immediately. Downloaded weights stay on this device.</p>
                            </details>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs text-muted-foreground">Reset creates a draft. Publish to apply it.</span>
                                <Button type="button" size="sm" variant="outline" disabled={dirty}
                                    onClick={() => void update('PUT', { profile: null }, 'Default settings saved as a draft.')}>
                                    Draft default settings
                                </Button>
                            </div>
                        </div>
                    </fieldset>
                </form>
                <div hidden={tab !== 'Settings'} className="mt-4 space-y-4">
                    <p className="text-xs text-muted-foreground">Model settings save separately from prompt revisions.</p>
                    {settings}
                </div>
            </div>
            {test && <div className="min-w-0 self-start max-xl:row-start-1 xl:sticky xl:top-4">
                {error ? <p role="alert" className="rounded-lg border p-3 text-sm">Resolve the draft errors to test this version.</p> :
                    <Suspense fallback={<p role="status">Opening test chat…</p>}>
                        <TestPanel key={revision.activeRevision} draft={candidate} published={published} onClose={closeTest} onStep={setActiveStep} onReplay={setReplay} />
                    </Suspense>}
            </div>}
        </div>
    </ScreenProvider>;
}
