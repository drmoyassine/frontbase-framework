import { AgentRevisionControls, type AgentRevisionAction, type AgentRevisionState } from '@/components/agent/AgentRevisionControls';
import { useAuthStore } from '@/stores/auth';
import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, Plus, Trash2, Loader2, Database, Zap, LayoutDashboard, ChevronDown, ChevronRight, Globe, Check, X } from 'lucide-react';
import { AgentStudioHeader, type StudioTab } from '@/components/agent/AgentStudioHeader';
import { PromptSectionsEditor } from '@/components/agent/PromptSectionsEditor';
import { assemblePrompt, type PromptSection } from '@/components/agent/promptSections';
import { AgentResponseSettings } from '@/components/agent/AgentResponseSettings';
import { VisitorCapabilities } from '@/components/agent/VisitorCapabilities';
import { WorkspaceLoopEditor } from '@/components/agent/WorkspaceLoopEditor';
import { ContextAllocationSettings } from '@/components/agent/ContextAllocationSettings';
import { readPromptSections, defaultVisitorPolicy, visitorPolicyError, type VisitorPolicy } from '@frontbase/agent/control-plane';
import { McpServersManager } from '@/modules/admin/components/McpServersManager';
import { SkillsManager } from '@/modules/admin/components/SkillsManager';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { API_BASE } from './types';
import { modelRequest, useModelCatalog } from '@/components/agent/workspaceModels';
import { browserModels, isBrowserModelId, type BrowserModel } from '@frontbase/agent/browser-models';

export interface AgentProfile {
    revisionState?: AgentRevisionState<AgentProfile>;
    id?: string;
    engine_id?: string;
    name: string;
    slug: string;
    system_prompt: string;
    visitor_instructions?: string;
    visitor_prompt_sections?: { title: string; length: number }[];
    visitor_policy?: VisitorPolicy;
    visitor_clock?: boolean;
    visitor_views?: boolean;
    visitor_runtime?: 'browser' | 'docker';
    visitor_model?: BrowserModel['id'];
    permissions: Record<string, string[]>;
    excluded_endpoints?: string[];
    // Feature-parity generation parameters (NULL = provider default)
    temperature?: number | null;
    max_tokens?: number | null;
    top_p?: number | null;
    created_at?: string;
}

function VisitorStatus({ state, docker }: { state: AgentRevisionState<AgentProfile>; docker: boolean }) {
    const active = state.active;
    if (!active) return <span className="block text-xs">Draft only</span>;
    const runtime = active.visitor_runtime === 'docker'
        ? (docker ? 'Docker' : 'Docker unavailable')
        : 'Browser · ' + (browserModels.find(m => m.id === (active.visitor_model ?? 'qwen'))?.label ?? 'Model unavailable');
    return <span className="block text-xs text-muted-foreground">
        Revision {state.activeRevision}{state.hasDraft && ' · Draft saved'}<br />{runtime}
        {!active.visitor_instructions?.trim() && ' · Needs instructions'}
    </span>;
}

interface ParsedEndpoint {
    operationId: string;
    method: string;
    path: string;
    summary: string;
    tag: string;
}


const visitorBlocks = [
    { title: 'Persona', text: 'You are a helpful assistant for visitors to this site.' },
    { title: 'Objectives', text: 'Answer questions about the site and help visitors find what they need.' },
    { title: 'Guardrails', text: 'Ask for clarification when needed. If information is missing, say so. Never ask for passwords.' },
];
const visitorPresets = [...visitorBlocks, { title: 'Business Knowledge', text: '' },
    { title: 'Example', text: '' }, { title: 'Custom Instructions', text: '' }];

function newProfile(front = false): AgentProfile {
    const { systemPrompt, promptSections } = assemblePrompt(visitorBlocks.map((b, id) => ({ ...b, id })));
    return { name: front ? 'Front Agent' : '', slug: front ? 'front-agent' : '', system_prompt: '',
        ...(front && { visitor_instructions: systemPrompt, visitor_prompt_sections: promptSections }),
        visitor_model: 'nano', permissions: {}, excluded_endpoints: [], temperature: null, max_tokens: null, top_p: null };
}

function publicSections(profile: Partial<AgentProfile>): PromptSection[] {
    const text = profile.visitor_instructions ?? '';
    const blocks = readPromptSections(text, profile.visitor_prompt_sections);
    return (blocks?.length ? blocks : [{ title: 'Instructions', text }]).map((b, i) => ({ ...b, id: i + 1 }));
}

type ProfileList = { profiles: AgentProfile[]; embedTenant?: string };
export function useVisitorProfiles(engineId: string, readOnly?: boolean, enabled = true) {
    const tenant = useAuthStore(s => s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug);
    const actor = useAuthStore(s => s.user?.id);
    const queryKey = ['edge-agent-profiles', tenant, engineId, readOnly, actor];
    const profilesUrl = API_BASE + '/api/edge-engines/' + encodeURIComponent(engineId) + '/agent-profiles';
    const query = useQuery<ProfileList>({
        queryKey, enabled: enabled && !!engineId, retry: false,
        queryFn: ({ signal }) => modelRequest(profilesUrl + (readOnly ? '' : '?editor=1'), { signal }),
    });
    return { ...query, profilesUrl, queryKey };
}

type Studio = {
    profile?: AgentProfile; starter: boolean;
    onSaved: (id: string) => void; onDeleted: () => void;
};
type AgentProfilesPanelProps = { engineId: string; engineName: string; openApiSpec?: any; readOnly?: boolean; studio?: Studio };

export function AgentProfilesPanel(props: AgentProfilesPanelProps) {
    const tenant = useAuthStore(s => s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug);
    const actor = useAuthStore(s => s.user?.id);
    return <AgentProfileEditor key={JSON.stringify([tenant, actor, props.engineId, props.readOnly])} {...props} tenant={tenant} />;
}

function AgentProfileEditor({ engineId, engineName, openApiSpec, readOnly, studio, tenant }: AgentProfilesPanelProps & { tenant?: string | null }) {
    const queryClient = useQueryClient();
    const { data, isLoading, error, profilesUrl, queryKey } = useVisitorProfiles(engineId, readOnly);
    const { revisionState: initialRevision, ...initial } = studio?.profile ?? newProfile(studio?.starter);
    const [selectedProfileId, setSelectedProfileId] = useState<string | null>(studio ? initial.id ?? 'new' : null);
    const [editForm, setEditForm] = useState<Partial<AgentProfile>>(initial);
    const [revisionState, setRevisionState] = useState(initialRevision);
    const [tab, setTab] = useState<StudioTab>('Prompt');
    const [history, setHistory] = useState(false);
    const id = React.useId();
    const [sections, setSections] = useState(() => publicSections(initial));
    const prompt = assemblePrompt(sections);
    const promptError = prompt.systemPrompt.length > 2000
        ? 'Shorten the public prompt by ' + (prompt.systemPrompt.length - 2000) + ' characters.'
        : sections.length === 1 && !prompt.systemPrompt ? '' : prompt.error;
    function changeSections(next: PromptSection[]) {
        setSections(next);
        const { systemPrompt, promptSections } = assemblePrompt(next);
        setEditForm(f => ({ ...f, visitor_instructions: systemPrompt, visitor_prompt_sections: promptSections }));
    }
    const { sources } = useModelCatalog(true);
    const dockerAvailable = sources.some(source => source.hosted);
    const profiles = data?.profiles ?? [];
    const published = revisionState?.active ?? (readOnly ? profiles.find(profile => profile.id === selectedProfileId) : undefined);
    const revisions = revisionState;
    const dirty = !!revisions && JSON.stringify(editForm) !== JSON.stringify(revisions.draft ?? revisions.active);
    const embedSettings = published && new URLSearchParams(data?.embedTenant
        ? { profile: published.id ?? '', tenant: data.embedTenant }
        : published.visitor_runtime === 'docker'
            ? { name: published.name, docker: published.id ?? '' }
            : { name: published.name, instructions: published.visitor_instructions ?? '', clock: published.visitor_clock ? '1' : '0',
                model: published.visitor_model ?? 'qwen' });

    function acceptRevision(saved: { profile: AgentProfile; revisionState: AgentRevisionState<AgentProfile> }) {
        void queryClient.invalidateQueries({ queryKey: ['edge-agent-profiles', tenant] });
        setHistory(false);
        setSections(publicSections(saved.profile));
        setEditForm(saved.profile);
        const profile = { ...saved.profile, revisionState: saved.revisionState };
        queryClient.setQueryData<ProfileList>(queryKey, current => current && ({
            ...current, profiles: [...current.profiles.filter(p => p.id !== profile.id), profile],
        }));
        if (selectedProfileId === 'new' && profile.id) studio?.onSaved(profile.id);
        setSelectedProfileId(saved.profile.id ?? null);
        setRevisionState(saved.revisionState);
    }
    const saveMutation = useMutation({
        mutationFn: async (profile: Partial<AgentProfile>) => {
            const isNew = selectedProfileId === 'new';
            const url = isNew ? profilesUrl + '?draft=1' : profilesUrl + '/' + encodeURIComponent(profile.id!) + '/revisions';
            return modelRequest<{ profile: AgentProfile; revisionState: AgentRevisionState<AgentProfile> }>(url, {
                method: isNew ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(isNew ? profile : { version: revisions?.version, profile }),
            });
        },
        onSuccess: acceptRevision,
    });
    const revisionMutation = useMutation({
        mutationFn: (action: AgentRevisionAction) => modelRequest<{ profile: AgentProfile; revisionState: AgentRevisionState<AgentProfile> }>(
            profilesUrl + '/' + encodeURIComponent(selectedProfileId!) + '/revisions', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...action, version: revisions?.version }),
            }),
        onSuccess: acceptRevision,
    });

    const deleteMutation = useMutation({
        mutationFn: (id: string) => modelRequest(profilesUrl + '/' + encodeURIComponent(id) +
            (revisions ? '?version=' + revisions.version : ''), { method: 'DELETE' }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['edge-agent-profiles', tenant] });
            studio?.onDeleted();
            setSelectedProfileId(null);
            setRevisionState(undefined);
        }
    });
    const busy = saveMutation.isPending || revisionMutation.isPending || deleteMutation.isPending;
    const mutationError = saveMutation.error ?? revisionMutation.error ?? deleteMutation.error;

    function resetMutationFeedback() {
        saveMutation.reset();
        revisionMutation.reset();
        deleteMutation.reset();
    }

    const handleSelect = (profile: AgentProfile) => {
        resetMutationFeedback();
        setSelectedProfileId(profile.id!);
        const { revisionState: currentRevisions, ...editable } = profile;
        setHistory(false);
        setTab('Prompt');
        setSections(publicSections(editable));
        setEditForm(editable);
        setRevisionState(currentRevisions);
    };

    const handleNew = () => {
        resetMutationFeedback();
        setSelectedProfileId('new');
        setRevisionState(undefined);
        setTab('Prompt');
        setHistory(false);
        setSections(publicSections({}));
        setEditForm(newProfile());
    };

    const togglePermission = (resource: string, perm: string) => {
        const currentPerms = editForm.permissions || {};
        const resourcePerms = currentPerms[resource] || [];
        
        let newPerms;
        if (resourcePerms.includes(perm)) {
            newPerms = resourcePerms.filter(p => p !== perm);
        } else {
            newPerms = [...resourcePerms, perm];
        }

        setEditForm({ ...editForm, permissions: { ...currentPerms, [resource]: newPerms } });
    };

    const toggleEndpointExclusion = (operationId: string) => {
        const current = editForm.excluded_endpoints || [];
        const next = current.includes(operationId)
            ? current.filter(e => e !== operationId)
            : [...current, operationId];
        setEditForm({ ...editForm, excluded_endpoints: next });
    };



    // Collapsible permission group state
    const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set(['data', 'automation', 'endpoints']));
    const toggleGroup = (group: string) => {
        setExpandedGroups(prev => {
            const next = new Set(prev);
            if (next.has(group)) next.delete(group); else next.add(group);
            return next;
        });
    };

    // Permission groups
    const dataAccessResources = [
        { id: 'datasources.all', label: 'All Datasources', icon: Database, available: ['read'] },
        { id: 'stateDb', label: 'State Database (Platform)', icon: LayoutDashboard, available: ['read'] },
    ];
    const automationResources = [
        { id: 'workflows.all', label: 'All Action Workflows', icon: Zap, available: ['trigger'] }
    ];

    // Parse OpenAPI spec into endpoint list grouped by tag
    const endpointsByTag = useMemo<Record<string, ParsedEndpoint[]>>(() => {
        if (!openApiSpec?.paths) return {};
        const groups: Record<string, ParsedEndpoint[]> = {};
        for (const [path, methods] of Object.entries(openApiSpec.paths || {})) {
            for (const [method, op] of Object.entries(methods as any)) {
                if (['get', 'post', 'put', 'patch', 'delete'].indexOf(method) === -1) continue;
                const operation = op as any;
                const operationId = operation.operationId || `${method}_${path.replace(/[^a-zA-Z0-9_]/g, '_')}`;
                const tag = operation.tags?.[0] || 'Other';
                const summary = operation.summary || `${method.toUpperCase()} ${path}`;
                if (!groups[tag]) groups[tag] = [];
                groups[tag].push({ operationId, method, path, summary, tag });
            }
        }
        return groups;
    }, [openApiSpec]);

    const locked = !!readOnly || busy;
    const [testing, setTesting] = useState(false);
    const policy = editForm.visitor_policy ?? defaultVisitorPolicy();
    const changePolicy = (visitor_policy: VisitorPolicy) => setEditForm(f=>({...f,visitor_policy}));
    const policyError = visitorPolicyError(policy);
    const canSave = !policyError && !locked && !!editForm.name?.trim() && !promptError && (selectedProfileId === 'new' || !!revisions);
    const canPublish = canSave && !dirty && revisions?.hasDraft && !!editForm.visitor_instructions?.trim();
    const apply = (action: AgentRevisionAction) => { resetMutationFeedback(); revisionMutation.mutate(action); };
    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl bg-card text-card-foreground md:flex-row">
            {!studio && (
            <div className="flex min-h-0 flex-col border-b bg-muted/20 md:w-60 md:shrink-0 md:border-b-0 md:border-r">
                <div className="p-3 border-b border-border flex items-center justify-between">
                    <span className="text-sm font-semibold flex items-center gap-2">
                        <Bot className="h-4 w-4" /> Agent Profiles
                    </span>
                    <Button variant="ghost" size="icon" className="h-6 w-6" disabled={readOnly || busy} aria-label="Create agent profile" onClick={handleNew}>
                        <Plus className="h-4 w-4" />
                    </Button>
                </div>
                <ScrollArea className="max-md:max-h-48 max-md:overflow-y-auto md:flex-1">
                    <div className="p-2 space-y-1">
                        {isLoading ? (
                            <div className="text-center py-4"><Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" /></div>
                        ) : error ? <p role="alert">Could not load profiles.</p> : !profiles.length ? <p className="text-xs text-muted-foreground">No saved profiles.</p> : profiles.map(p => (
                            <button
                                key={p.id}
                                onClick={() => handleSelect(p)} disabled={busy}
                                className={`w-full text-left px-3 py-2 rounded-md text-sm transition-colors flex items-center justify-between group ${
                                    selectedProfileId === p.id ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-accent text-foreground'
                                }`}
                            >
                                <span className="min-w-0">
                                    <span className="block truncate">{p.name}</span>
                                    <span className="block text-xs text-muted-foreground">{p.slug}</span>
                                    {p.revisionState && <VisitorStatus state={p.revisionState} docker={dockerAvailable} />}
                                </span>
                            </button>
                        ))}
                    </div>
                </ScrollArea>
            </div>
            )}
            {/* Main Content (Profile Editor) */}
            <div className="flex-1 flex flex-col min-h-0 min-w-0 md:overflow-y-auto">
                {selectedProfileId ? (
                    <section key={selectedProfileId} aria-label="Visitor agent editor" className="min-w-0">
                        <AgentStudioHeader id={id} tab={tab} setTab={setTab} name={editForm.name || 'New agent'}
                            activeRevision={revisions?.activeRevision} hasDraft={revisions?.hasDraft} dirty={dirty}
                            runtime="Site visitors" history={history}
                            testControl={!readOnly && <Button type="button" size="sm" variant="outline"
                                disabled={!!policyError || !!promptError} aria-expanded={testing} onClick={()=>setTesting(!testing)}>Test</Button>}
                            previous={revisions?.revisions.filter(r => r.revision !== revisions.activeRevision).length ?? 0}
                            onHistory={!readOnly && revisions ? () => setHistory(h => !h) : undefined}
                            onSave={canSave ? () => { resetMutationFeedback(); saveMutation.mutate({...editForm,visitor_policy:policy}); } : undefined}
                            onPublish={canPublish ? () => apply({ action: 'publish' }) : undefined} />
                        <div className="min-w-0 space-y-4 p-3 sm:p-4">
                            {policyError && <p role="alert" className="text-sm text-destructive">{policyError}</p>}
                            {testing && !readOnly && !policyError && !promptError && <React.Suspense fallback="Preparing test…">
                                <VisitorTestPanel key={JSON.stringify(editForm)} policy={policy} instructions={prompt.systemPrompt}
                                    clock={!!editForm.visitor_clock} views={!!editForm.visitor_views} model={editForm.visitor_model??'qwen'}
                                    docker={editForm.visitor_runtime==='docker'}/>
                            </React.Suspense>}
                            {mutationError && <p role="alert" className="text-sm text-destructive">{mutationError.message}</p>}
                            {history && revisions && <AgentRevisionControls historyOnly state={revisions}
                                disabled={locked} dirty={dirty} onApply={apply} />}
                            {promptError && tab !== 'Prompt' && <p role="alert">{promptError}</p>}
                            <fieldset disabled={locked} className="min-w-0">
                                <div id={id + 'Prompt'} hidden={tab !== 'Prompt'} className="space-y-4">
                                    <div className="grid sm:grid-cols-2 gap-4">
                                        <div className="space-y-1.5">
                                            <label htmlFor={id + 'name'} className="text-xs font-semibold text-muted-foreground">Profile Name</label>
                                            <Input id={id + 'name'}
                                                value={editForm.name || ''}
                                                onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                                                placeholder="e.g. Sales Assistant"
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <label htmlFor={id + 'slug'} className="text-xs font-semibold text-muted-foreground">URL Slug</label>
                                            <Input id={id + 'slug'}
                                                value={editForm.slug || ''}
                                                onChange={e => setEditForm(f => ({ ...f, slug: e.target.value }))}
                                                placeholder="e.g. sales-bot"
                                            />
                                        </div>
                                    </div>
                                    <p className="text-sm text-muted-foreground">These instructions are public when published. Keep secrets and private information out.</p>
                                    {readOnly ? <p className="whitespace-pre-wrap">{editForm.visitor_instructions}</p> :
                                        <PromptSectionsEditor key={revisions?.version ?? 'new'} sections={sections}
                                            presets={visitorPresets} maxLength={2000} prompt={prompt.systemPrompt}
                                            error={promptError} onChange={changeSections}
                                            capabilities={<VisitorCapabilities policy={policy} instructions={prompt.systemPrompt}
                                                change={changePolicy} clock={!!editForm.visitor_clock} views={!!editForm.visitor_views}
                                                flags={patch=>setEditForm(f=>({...f,...patch}))}/>}/>}
                                    {!editForm.visitor_instructions?.trim() && <p className="text-sm text-muted-foreground">Add public instructions before publishing.</p>}
                                </div>
                                <div id={id + 'Loop'} hidden={tab !== 'Loop'} className="space-y-4 text-sm">
                                    <WorkspaceLoopEditor visitor loop={policy.loop}
                                        toolCount={Number(!!editForm.visitor_clock)+Number(policy.calculator)+Number(!!policy.answers.length)}
                                        updateLoop={patch=>changePolicy({...policy,loop:{...policy.loop,...patch}})}
                                        openTools={()=>setTab('Prompt')} openSettings={()=>setTab('Settings')}/>
                                    <details className="rounded-lg border p-3">
                                        <summary className="cursor-pointer font-medium">Edge tools and skills</summary>
                                        <p className="my-2 text-xs text-muted-foreground">Edge integrations are separate from public visitor chat. Linking a definition does not install an executable tool or grant visitor access.</p>
                                        {selectedProfileId === 'new' ? <p>Save a draft to connect tools and skills.</p> :
                                            !readOnly && tab === 'Loop' && <>
                                                <McpServersManager profileId={selectedProfileId} />
                                                <SkillsManager profileId={selectedProfileId} />
                                            </>}
                                    </details>
                                </div>
                                <div id={id + 'Settings'} hidden={tab !== 'Settings'}>{tab === 'Settings' && <div className="space-y-4 text-sm">
                                    <fieldset className="space-y-2"><legend>Model and runtime</legend>
                                          <label>Visitor runtime<select className="ml-2 rounded-md border bg-background p-1" value={editForm.visitor_runtime ?? 'browser'}
                                              onChange={e => setEditForm(f => ({ ...f, visitor_runtime: e.target.value === 'docker' ? 'docker' : 'browser' }))}>
                                              <option value="browser">Browser Hosted</option>
                                              <option value="docker" disabled={!dockerAvailable}>Docker Hosted</option>
                                          </select></label>
                                          {editForm.visitor_runtime !== 'docker' && <label className="block">Visitor browser model
                                              <select className="mt-1 block w-full rounded-md border bg-background p-1" value={editForm.visitor_model ?? 'qwen'}
                                                  onChange={e => {
                                                      const value = e.target.value;
                                                      if (isBrowserModelId(value)) setEditForm(f => ({ ...f, visitor_model: value }));
                                                  }}>
                                                  {browserModels.map(entry => <option key={entry.id} value={entry.id}>{entry.label} · {Math.round(entry.bytes / 1048576)} MiB</option>)}
                                              </select>
                                              <span className="text-xs text-muted-foreground">Visitor chat accepts text. The visitor downloads the model on first use.</span>
                                          </label>}
                                    </fieldset>
                                    <div className="space-y-2 rounded-lg border p-3">
                                        <h3 className="font-semibold">Visitor embed</h3>
                                        <p className="text-xs">{embedSettings
                                            ? 'Paste this iframe into your page. Visitors receive the published profile.'
                                            : 'Publish the profile to enable a visitor embed.'}</p>
                                        {embedSettings && <Textarea aria-label="Visitor agent embed" readOnly value={'<iframe title="FrontAgent" allow="cross-origin-isolated" style="width:100%;height:500px;border:0" src="' + location.origin +
                                            '/frontbase-admin/frontagent/visitor.html#' + embedSettings.toString().replace(/&/g,'&amp;') + '"></iframe>'}/>}
                                    </div>
                                    <AgentResponseSettings visitor draft={policy} setDraft={changePolicy} version={revisions?.version}/>
                                    <ContextAllocationSettings context={policy.context} onChange={context=>changePolicy({...policy,context})}/>
                                    <details><summary className="cursor-pointer text-sm">Edge API generation settings</summary>
                                    <div className="space-y-4 rounded-md border border-border p-4 bg-muted/10">
                                        <div className="flex items-center justify-between">
                                            <label className="text-xs font-semibold text-muted-foreground">Generation Parameters</label>
                                            <button
                                                type="button"
                                                className="text-[11px] text-muted-foreground hover:text-foreground"
                                                onClick={() => setEditForm(f => ({ ...f, temperature: null, max_tokens: null, top_p: null }))}
                                            >
                                                Use provider defaults
                                            </button>
                                        </div>

                                        <div className="space-y-1.5">
                                            <div className="flex justify-between text-[11px]">
                                                <span className="text-muted-foreground">Temperature</span>
                                                <span className="font-mono">{(editForm.temperature ?? 0.7).toFixed(2)}</span>
                                            </div>
                                            <Slider
                                                value={[editForm.temperature ?? 0.7]}
                                                min={0} max={2} step={0.05}
                                                onValueChange={(v) => setEditForm(f => ({ ...f, temperature: v[0] }))}
                                            />
                                        </div>

                                        <div className="space-y-1.5">
                                            <div className="flex justify-between text-[11px]">
                                                <span className="text-muted-foreground">Top P</span>
                                                <span className="font-mono">{(editForm.top_p ?? 0.9).toFixed(2)}</span>
                                            </div>
                                            <Slider
                                                value={[editForm.top_p ?? 0.9]}
                                                min={0} max={1} step={0.05}
                                                onValueChange={(v) => setEditForm(f => ({ ...f, top_p: v[0] }))}
                                            />
                                        </div>

                                        <div className="space-y-1.5">
                                            <label className="text-[11px] text-muted-foreground">Max Tokens</label>
                                            <Input
                                                type="number" min={1} max={128000}
                                                value={editForm.max_tokens ?? 4096}
                                                onChange={e => setEditForm(f => ({ ...f, max_tokens: Math.max(1, Math.min(128000, Number(e.target.value) || 1)) }))}
                                            />
                                        </div>
                                    </div>
                                    </details>
                                    <details className="space-y-4 rounded-lg border p-3">
                                        <summary className="cursor-pointer font-medium">Edge system prompt and channels</summary>
                                        <div className="space-y-1.5">
                                            <label className="text-xs font-semibold text-muted-foreground">Edge system prompt (separate from visitor instructions)</label>
                                            <Textarea aria-label="Edge system prompt"
                                                value={editForm.system_prompt || ''}
                                                onChange={e => setEditForm(f => ({ ...f, system_prompt: e.target.value }))}
                                                placeholder="You are a helpful assistant..."
                                                className="min-h-[150px] font-mono text-[13px]"
                                            />
                                        </div>
                                        {engineId !== 'local-edge' && <>
                                            <div className="space-y-1.5">
                                                <h3 className="text-sm font-semibold flex items-center gap-2">
                                                    <Database className="h-4 w-4" /> API Endpoint (n8n, Make, Flowise)
                                                </h3>
                                                <p className="text-xs text-muted-foreground">
                                                    Use your Frontbase Edge Engine as a drop-in replacement for any OpenAI node to directly talk to this specifically configured agent.
                                                </p>

                                                <div className="mt-4 p-3 bg-muted/30 border border-border rounded-md space-y-3">
                                                    <div className="space-y-1">
                                                        <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">OpenAI-Compatible Base URL</label>
                                                        <code className="block p-2 bg-background border border-border rounded text-xs select-all">
                                                            https://{engineName}.frontbase.dev/api/agents/{editForm.slug || 'agent-slug'}/v1
                                                        </code>
                                                    </div>
                                                    <div className="space-y-1">
                                                        <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Authentication Header</label>
                                                        <code className="block p-2 bg-background border border-border rounded text-xs">
                                                            Bearer [YOUR_EDGE_API_KEY]
                                                        </code>
                                                    </div>
                                                    <p className="text-xs text-muted-foreground bg-primary/10 text-primary p-2 rounded border border-primary/20">
                                                        <Zap className="inline-block w-3.5 h-3.5 mr-1" />
                                                        <strong>Streaming Native:</strong> This endpoint fully supports Server-Sent Events (SSE).
                                                        You can directly enable "Stream Response" on your connection!
                                                    </p>
                                                </div>
                                            </div>
            </>}
                                        <div className="space-y-3 pt-2 border-t border-border">
                                            <h3 className="text-sm font-semibold">Consumer Messengers</h3>
                                            <p className="text-xs text-muted-foreground">
                                                Bind this agent profile directly to external messaging platforms using webhooks.
                                            </p>

                                            <div className="grid grid-cols-2 gap-3">
                                                <div className="border border-border rounded-md p-3 flex items-center justify-between bg-muted/10 opacity-60 cursor-not-allowed">
                                                    <div className="flex items-center gap-3">
                                                        <div className="h-8 w-8 rounded bg-[#2AABEE]/10 flex items-center justify-center">
                                                            <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#2AABEE]" fill="currentColor">
                                                                <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.894 8.221l-1.97 9.28c-.145.658-.537.818-1.084.508l-3-2.21-1.446 1.394c-.14.18-.357.223-.548.223l.188-2.85 5.18-4.686c.223-.195-.054-.304-.346-.108l-6.4 4.024-2.76-.86c-.6-.188-.61-.6.125-.892l10.774-4.15c.5-.188.94.116.787.827z" />
                                                            </svg>
                                                        </div>
                                                        <div className="font-medium text-sm">Telegram Bot</div>
                                                    </div>
                                                    <Badge variant="secondary" className="text-[10px]">Coming Soon</Badge>
                                                </div>

                                                <div className="border border-border rounded-md p-3 flex items-center justify-between bg-muted/10 opacity-60 cursor-not-allowed">
                                                    <div className="flex items-center gap-3">
                                                        <div className="h-8 w-8 rounded bg-[#4A154B]/10 flex items-center justify-center">
                                                            <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#4A154B]" fill="currentColor">
                                                                <path d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.523-2.522v-2.522h2.523zM15.165 17.688a2.527 2.527 0 0 1-2.523-2.523 2.526 2.526 0 0 1 2.523-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z"/>
                                                            </svg>
                                                        </div>
                                                        <div className="font-medium text-sm">Slack App</div>
                                                    </div>
                                                    <Badge variant="secondary" className="text-[10px]">Coming Soon</Badge>
                                                </div>
                                            </div>
                                        </div>
                                    </details>
                                    <details className="space-y-4 rounded-lg border p-3">
                                        <summary className="cursor-pointer font-medium">Edge permissions</summary>
                                        <p className="text-xs text-muted-foreground">Controls what internal engine resources this agent is allowed to access and which API endpoints it can invoke as tools.</p>

                                        {/* ── Group: Data Access ── */}
                                        <div className="border border-border rounded-lg overflow-hidden">
                                            <button onClick={() => toggleGroup('data')} className="w-full flex items-center justify-between p-3 bg-muted/30 hover:bg-muted/50 transition-colors">
                                                <span className="text-sm font-semibold flex items-center gap-2">
                                                    <Database className="h-4 w-4 text-muted-foreground" /> Data Access
                                                </span>
                                                {expandedGroups.has('data') ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                                            </button>
                                            {expandedGroups.has('data') && (
                                                <div className="divide-y divide-border">
                                                    {dataAccessResources.map(rt => {
                                                        const currentPerms = editForm.permissions?.[rt.id] || [];
                                                        const Icon = rt.icon;
                                                        return (
                                                            <div key={rt.id} className="flex justify-between items-center p-3 bg-background">
                                                                <div className="flex items-center gap-3">
                                                                    <div className="bg-muted/30 border border-border p-1.5 rounded-md">
                                                                        <Icon className="h-4 w-4 text-muted-foreground" />
                                                                    </div>
                                                                    <div>
                                                                        <div className="text-sm font-medium">{rt.label}</div>
                                                                        <div className="text-[10px] text-muted-foreground font-mono">{rt.id}</div>
                                                                    </div>
                                                                </div>
                                                                <div className="flex gap-2">
                                                                    {rt.available.map(perm => {
                                                                        const isEnabled = currentPerms.includes(perm) || currentPerms.includes('all');
                                                                        return (
                                                                            <Button key={perm} size="sm" variant={isEnabled ? 'default' : 'outline'} onClick={() => togglePermission(rt.id, perm)} className={`h-7 px-3 text-xs capitalize ${isEnabled ? 'bg-primary text-primary-foreground' : ''}`}>
                                                                                {perm}
                                                                            </Button>
                                                                        )
                                                                    })}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>

                                        {/* ── Group: Automation ── */}
                                        <div className="border border-border rounded-lg overflow-hidden">
                                            <button onClick={() => toggleGroup('automation')} className="w-full flex items-center justify-between p-3 bg-muted/30 hover:bg-muted/50 transition-colors">
                                                <span className="text-sm font-semibold flex items-center gap-2">
                                                    <Zap className="h-4 w-4 text-muted-foreground" /> Automation
                                                </span>
                                                {expandedGroups.has('automation') ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                                            </button>
                                            {expandedGroups.has('automation') && (
                                                <div className="divide-y divide-border">
                                                    {automationResources.map(rt => {
                                                        const currentPerms = editForm.permissions?.[rt.id] || [];
                                                        const Icon = rt.icon;
                                                        return (
                                                            <div key={rt.id} className="flex justify-between items-center p-3 bg-background">
                                                                <div className="flex items-center gap-3">
                                                                    <div className="bg-muted/30 border border-border p-1.5 rounded-md">
                                                                        <Icon className="h-4 w-4 text-muted-foreground" />
                                                                    </div>
                                                                    <div>
                                                                        <div className="text-sm font-medium">{rt.label}</div>
                                                                        <div className="text-[10px] text-muted-foreground font-mono">{rt.id}</div>
                                                                    </div>
                                                                </div>
                                                                <div className="flex gap-2">
                                                                    {rt.available.map(perm => {
                                                                        const isEnabled = currentPerms.includes(perm) || currentPerms.includes('all');
                                                                        return (
                                                                            <Button key={perm} size="sm" variant={isEnabled ? 'default' : 'outline'} onClick={() => togglePermission(rt.id, perm)} className={`h-7 px-3 text-xs capitalize ${isEnabled ? 'bg-primary text-primary-foreground' : ''}`}>
                                                                                {perm}
                                                                            </Button>
                                                                        )
                                                                    })}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>

                                        {/* ── Group: Internal API Endpoints ── */}
                                        <div className="border border-border rounded-lg overflow-hidden">
                                            <button onClick={() => toggleGroup('endpoints')} className="w-full flex items-center justify-between p-3 bg-muted/30 hover:bg-muted/50 transition-colors">
                                                <div className="flex items-center gap-2">
                                                    <Globe className="h-4 w-4 text-muted-foreground" />
                                                    <span className="text-sm font-semibold">Internal API Endpoints</span>
                                                    {Object.keys(endpointsByTag).length > 0 && (
                                                        <Badge variant="secondary" className="text-[10px] ml-1">
                                                            {Object.values(endpointsByTag).flat().length} endpoints
                                                        </Badge>
                                                    )}
                                                </div>
                                                {expandedGroups.has('endpoints') ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                                            </button>
                                            {expandedGroups.has('endpoints') && (
                                                <div className="bg-background">
                                                    <div className="px-3 py-2 border-b border-border bg-muted/10">
                                                        <p className="text-[11px] text-muted-foreground">All endpoints are <strong>included</strong> by default. Click to exclude specific endpoints from this agent's tool access.</p>
                                                    </div>
                                                    {Object.keys(endpointsByTag).length === 0 ? (
                                                        <div className="p-6 text-center text-sm text-muted-foreground">
                                                            <Globe className="h-6 w-6 mx-auto mb-2 opacity-30" />
                                                            No OpenAPI endpoints detected. Deploy the engine to load its API spec.
                                                        </div>
                                                    ) : (
                                                        Object.entries(endpointsByTag).map(([tag, endpoints]) => (
                                                            <div key={tag}>
                                                                <div className="px-3 py-1.5 bg-muted/20 border-b border-border">
                                                                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{tag}</span>
                                                                </div>
                                                                <div className="divide-y divide-border/50">
                                                                    {endpoints.map(ep => {
                                                                        const isExcluded = (editForm.excluded_endpoints || []).includes(ep.operationId);
                                                                        const methodColors: Record<string, string> = {
                                                                            get: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
                                                                            post: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
                                                                            put: 'bg-amber-500/10 text-amber-600 border-amber-500/20',
                                                                            patch: 'bg-orange-500/10 text-orange-600 border-orange-500/20',
                                                                            delete: 'bg-red-500/10 text-red-600 border-red-500/20',
                                                                        };
                                                                        return (
                                                                            <div
                                                                                key={ep.operationId}
                                                                                className={`flex items-center justify-between px-3 py-2 hover:bg-muted/30 transition-colors cursor-pointer ${isExcluded ? 'opacity-50' : ''}`}
                                                                                onClick={() => toggleEndpointExclusion(ep.operationId)}
                                                                            >
                                                                                <div className="flex items-center gap-3 min-w-0">
                                                                                    <Badge variant="outline" className={`text-[9px] font-mono uppercase w-14 justify-center shrink-0 ${methodColors[ep.method] || ''}`}>
                                                                                        {ep.method}
                                                                                    </Badge>
                                                                                    <div className="min-w-0">
                                                                                        <div className="text-xs font-medium truncate">{ep.summary}</div>
                                                                                        <div className="text-[10px] text-muted-foreground font-mono truncate">{ep.path}</div>
                                                                                    </div>
                                                                                </div>
                                                                                <div className="shrink-0 ml-3">
                                                                                    {isExcluded ? (
                                                                                        <Badge variant="outline" className="text-[10px] gap-1 text-destructive border-destructive/30">
                                                                                            <X className="h-3 w-3" /> Excluded
                                                                                        </Badge>
                                                                                    ) : (
                                                                                        <Badge variant="outline" className="text-[10px] gap-1 text-emerald-600 border-emerald-500/30">
                                                                                            <Check className="h-3 w-3" /> Included
                                                                                        </Badge>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </details>
                                    {!readOnly && selectedProfileId !== 'new' && <Button variant="destructive" size="sm"
                                        onClick={() => { if (window.confirm('Delete this agent and its revisions?')) deleteMutation.mutate(selectedProfileId); }}>
                                        <Trash2 /> Delete agent
                                    </Button>}
                                </div>}</div>
                            </fieldset>
                        </div>
                    </section>
                ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
                        <Bot className="h-8 w-8 mb-2 opacity-30" />
                        <p className="text-sm">{readOnly ? 'Select a profile to inspect.' : 'Select an agent profile or create a new one.'}</p>
                    </div>
                )}
            </div>
        </div>
    );
};

const VisitorTestPanel = React.lazy(()=>import('@/components/agent/VisitorTestPanel'));
