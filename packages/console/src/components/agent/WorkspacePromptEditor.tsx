import {isCloud} from '@/lib/edition';
import { AgentResponseSettings } from './AgentResponseSettings';
import {ScreenProvider} from './ScreenCheckControl';
import {MemoryLoop,MemorySettings} from './MemorySettings';
import {validMemoryPreset} from '@frontbase/agent/control-plane';
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Play, X } from 'lucide-react';
import { AgentStudioHeader, PromptSources, type StudioTab as Tab } from './AgentStudioHeader';
import { AgentRevisionControls, type AgentRevisionState } from './AgentRevisionControls';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { WorkspacePromptOrder } from './WorkspacePromptOrder';
import { PromptSectionsEditor } from './PromptSectionsEditor';
import { WorkspaceCapabilities, WorkspaceKnowledge, WorkspaceHistory, ReferencePlacement } from './WorkspaceCapabilities';
import { ContextAllocationSettings } from './ContextAllocationSettings';
import { workspaceLimits, workspaceGrants, generationError, defaultGeneration, validContextAllocation } from '@frontbase/agent/control-plane';
import { WorkspaceLoopEditor, workspaceLoopError } from './WorkspaceLoopEditor';
import { assemblePrompt, defaultWorkspaceDraft, editProfile, runtimeProfile } from './promptSections';
import { useAuthStore } from '@/stores/auth';
import { deviceId, deviceModel, modelRequest, sourceLabel, useModelCatalog } from './workspaceModels';
import { profileApi, useWorkspaceAgentProfile, type WorkspaceAgentDraft, type WorkspaceAgentProfile } from './workspaceAgentProfile';
import type { FlowReplay, LoopStep } from './workspaceTestTrace';

const TestPanel = lazy(() => import('./WorkspaceTestPanel').then(module => ({ default: module.WorkspaceTestPanel })));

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
    if(isCloud()){
        defaultDraft.tools=defaultDraft.tools.filter(name=>registry.tools.some(t=>t.name===name));
        defaultDraft.generation={...defaultGeneration,temperature:0,maxOutputTokens:128};
    }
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
    const error = (isCloud()&&draft.loop?.handoff==='ask'?'Handoff is unavailable for Cloud projects.':'') || promptError || (draft.context?.memory&&!validMemoryPreset(draft.context.memory)?'Complete the memory identifiers in Memory.':'') || workspaceLoopError(draft.loop) ||
        (draft.context?.allocation && !validContextAllocation(draft.context.allocation) ? 'Check section minimums, maximums and reserves in Loop.' : '') || generationError(draft.generation ?? defaultGeneration) || (!draft.name.trim() ? 'Enter a profile name in Settings.' : '');
    const grants = revision.active?.tools ?? defaultDraft.tools;
    const publicFields = { defaultPrompt: registry.defaultPrompt, skills: registry.skills, tools: registry.tools };
    const published = { ...publicFields, profile: runtimeProfile(revision.active) };
    // A draft can narrow current permissions, never expand them. The API rechecks each call.
    const candidate = { ...publicFields, profile: { ...fields, systemPrompt, tools: workspaceGrants(revision.active?.loop, grants, registry.tools).filter(t => fields.tools.includes(t.name)).map(t => t.name) } };
    const limits=workspaceLimits(draft.loop);
    const previous = revision.revisions.filter(item => item.revision !== revision.activeRevision).length;
    const contextProps = {
        context: draft.context,
        onContext: (context: NonNullable<WorkspaceAgentDraft['context']>)=>setDraft(current=>({...current,context})),
    };
    function showTools() {
        setTab('Capabilities');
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
                if(!isCloud())client.setQueryData([...queryKey, false], { ...registry, profile, revisions: undefined });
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
        <AgentStudioHeader id={id} tab={tab} setTab={setTab} name={draft.name || 'Workspace Agent'}
            activeRevision={revision.activeRevision} hasDraft={revision.hasDraft} dirty={dirty}
            runtime={studio && <PublishedRuntime readiness={readiness} />}
            history={history} previous={previous} onHistory={() => setHistory(v => !v)}
            onSave={busy || error ? undefined : save}
            onPublish={busy || dirty || !revision.hasDraft || error ? undefined : publish}
            testControl={
            <Button type="button" size="sm" variant={test ? 'secondary' : 'outline'} aria-expanded={test}
                onClick={() => test ? closeTest() : setTest(true)} className="my-1 px-2">
                {test ? <X /> : <Play />}Test
            </Button>
            } />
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
                                capabilities={<><PromptSources navigate={setTab}
                                        tools={draft.tools.map(name=>registry.tools.find(t=>t.name===name)?.label??name)}
                                        skills={draft.skills.map(id=>registry.skills.find(s=>s.id===id)?.name??id)}
                                        knowledge={[draft.context?.pages&&'Pages',draft.context?.savedViews&&'Views',draft.context?.components&&'Components'].filter(Boolean).join(' · ')}
                                        context={draft.context?.historyTurns===undefined?'Available chat history':draft.context.historyTurns+' previous turns'}/>
                                    <ReferencePlacement {...contextProps}/>
                                    <WorkspacePromptOrder profile={{...fields, systemPrompt}} registry={registry}
                                        updateLoop={loop => setDraft(current => ({...current, loop}))} />
                                </>} />
                        </div>
                        <div id={id + 'Capabilities'} hidden={tab !== 'Capabilities'} className="space-y-3">
                            <WorkspaceCapabilities visible={tab==='Capabilities'} registry={registry} tools={draft.tools} skills={draft.skills}
                                    {...contextProps}
                                    published={grants} toolsRef={toolsRef} openLoop={() => setTab('Loop')}
                                    onTools={tools => setDraft(current => ({ ...current, tools }))}
                                    onSkills={skills => setDraft(current => ({ ...current, skills }))} />
                        </div>
                        <div id={id + 'Knowledge'} hidden={tab !== 'Knowledge'}>
                            {isCloud()?<p className="p-4 text-sm">Only page names and metadata granted in Capabilities are available here. Device libraries and private records are disconnected.</p>:<WorkspaceKnowledge {...contextProps}/>}
                        </div>
                        <div id={id + 'Memory'} hidden={tab !== 'Memory'} className="space-y-3 text-sm">
                            {isCloud()?<p>Conversation context is local to this tab. Shared records and offline memory sync are disabled.</p>:<MemorySettings published={dirty || revision.hasDraft ? null : revision.activeRevision}
                                context={draft.context} onChange={contextProps.onContext}/>}
                            <MemoryLoop context={draft.context} onChange={contextProps.onContext}/>
                            <WorkspaceHistory {...contextProps}/>
                        </div>
                        <div id={id + 'Channels'} hidden={tab !== 'Channels'} className="space-y-3 text-sm">
                            <section className="space-y-2 rounded-lg border p-4">
                                <h4 className="font-semibold">Workspace chat</h4>
                                <p className="text-muted-foreground">Available inside the signed-in dashboard. The chat uses your published profile and checks your permissions on every request.</p>
                                <Button type="button" variant="outline" size="sm" onClick={()=>window.dispatchEvent(new Event('frontbase:open-workspace-chat'))}>Open workspace chat</Button>
                                <p className="text-xs text-muted-foreground">Use Test for unpublished edits. Only visitor agents can be embedded on public pages.</p>
                            </section>
                        </div>
                        <div data-studio-loop id={id + 'Loop'} hidden={tab !== 'Loop'} className="space-y-3">
                            <ContextAllocationSettings context={draft.context} onChange={contextProps.onContext}/>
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
                            <AgentResponseSettings draft={draft} setDraft={next => setDraft(next)} version={revision.version} />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs text-muted-foreground">{isCloud()?'Publish this empty draft to disable workspace chat for this project.':'Reset creates a draft. Publish to apply it.'}</span>
                                <Button type="button" size="sm" variant="outline" disabled={dirty}
                                    onClick={() => void update('PUT', { profile: null }, isCloud()?'Disablement drafted. Publish to apply it.':'Default settings saved as a draft.')}>
                                    {isCloud()?'Draft agent disablement':'Draft default settings'}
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
