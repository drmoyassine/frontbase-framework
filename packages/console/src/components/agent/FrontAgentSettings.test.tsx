import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { browserModels, miniModel, nanoModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { WORKSPACE_DEFAULT_PROMPT } from '@frontbase/agent/control-plane';
import { FrontAgentSettings } from './FrontAgentSettings';
import { WorkspacePromptEditor } from './WorkspacePromptEditor';
import { useAuthStore } from '@/stores/auth';
import { deviceId } from './workspaceModels';

vi.mock('@/lib/edition', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/edition')>(),
    isCloud: () => false,
}));
vi.mock('./BrowserModelInstall', () => ({
    BrowserModelInstall: ({profile, semantic}) => <p data-semantic={String(semantic)}>Browser model download · {profile.id}</p>,
}));
vi.mock('@/services/agentSettingsApi', () => ({
    agentSettingsApi: { get: async () => ({
        settings: {
            general: { temperature: 0.5, max_tokens: null, top_p: 1, timeout_seconds: 60 },
            system: { disabled_mcp_servers: [], disabled_skills: [], disabled_tools: [] },
        },
        inherited_from: 'default',
        can_modify_tenant: true,
    }) },
}));
vi.mock('@/services/agentCatalogueApi', () => ({
    agentCatalogueApi: { get: async () => ({ mcpServers: [], skills: [], coreTools: [] }) },
}));

// Every test here mounts the real prompt editor, which creates several
// ProseMirror editors. Measured on a slow Windows host (23 December 2026):
// 4.4–5.7 s for each of the three tests that open the sections editor, against
// the 5 s default, with no file under test changed on that branch. The timed
// profile is recorded in docs/evidence/frontagent-release-progress.md.
vi.setConfig({ testTimeout: 15_000 });

// These tests mount the real prompt editor. Its lazily loaded modules (the
// rich-text sections, the preview and the test panel) are large, and loading
// them inside a test took about two seconds of its five-second budget on a
// slow host. Load them once here; the per-test timeout is unchanged.
let editorModules: unknown;
beforeAll(async () => {
    [editorModules] = await Promise.all([
        import('./PromptSectionsEditor'), import('./PromptRichText'), import('./WorkspaceTestPanel'),
    ]);
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useAuthStore.setState({ user: null });
});

it('saves a workspace draft without changing chat, then publishes it', async () => {
    useAuthStore.setState({ user: {
        id: 'admin', role: 'master', email: 'admin@example.test', created_at: '', updated_at: '',
    } });
    const initial = { activeRevision: 1, version: 0, active: null, hasDraft: false, draft: null,
        revisions: [{ revision: 1, name: null, publishedAt: null }] };
    let saved: unknown;
    const fetcher = vi.fn(async (_url: string, options?: RequestInit) => {
        if (options?.method === 'PUT') {
            saved = JSON.parse(String(options.body)).profile;
            return Response.json({ ...initial, version: 1, hasDraft: true, draft: saved });
        }
        if (options?.method === 'POST') {
            return Response.json({ ...initial, version: 2, activeRevision: 2, active: saved,
                revisions: [...initial.revisions, { revision: 2, name: 'Workspace Agent', publishedAt: null }] });
        }
        return Response.json({ profile: saved ?? null, revisions: initial, defaultPrompt: 'Be brief.', skills: [],
            tools: [{ name: 'pages_update', label: 'Edit page', write: true }] });
    });
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WorkspacePromptEditor /></QueryClientProvider>);
    expect(screen.queryByLabelText('System prompt')).toBeNull();
    fireEvent.keyDown(window, { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: '_', code: 'Minus', ctrlKey: true, shiftKey: true });
    fireEvent.click(await screen.findByRole('button', {name:'Edit source'}));
    const prompt = screen.getByLabelText('System prompt source');
    fireEvent.change(prompt, { target: { value: 'Begin with TURN.' } });
    fireEvent.click(screen.getByLabelText('Edit page (write)'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText('Draft saved.');
    const [, options] = fetcher.mock.calls.find(([, options]) => options?.method === 'PUT')!;
    expect(JSON.parse(String(options?.body))).toMatchObject({ version: 0,
        profile: { systemPrompt: 'Begin with TURN.', tools: ['local_date', 'pages_update'] } });
    expect(client.getQueryData(['workspace-frontagent-profile', undefined, 'admin', false])).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Publish draft' }));
    await screen.findByText('Published for Workspace Agent chats.');
    expect(client.getQueryData(['workspace-frontagent-profile', undefined, 'admin', false])).toMatchObject({
        profile: { systemPrompt: 'Begin with TURN.', tools: ['local_date', 'pages_update'] },
    });
});

it('edits and reorders a legacy prompt with preview headings excluded from model input', async () => {
    useAuthStore.setState({ user: { id: 'editor', role: 'owner', email: 'editor@example.test', created_at: '', updated_at: '' } });
    const active = { name: 'Editor', systemPrompt: 'First.\n\nSecond.\n\nThird.', tools: [], skills: [] };
    const revisions = { activeRevision: 1, version: 1, active, hasDraft: false, draft: null, revisions: [] };
    let saved;
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
        if (options?.method === 'PUT') {
            saved = JSON.parse(options.body).profile;
            return Response.json({ ...revisions, version: 2, draft: saved, hasDraft: true });
        }
        if (options?.method === 'POST') return Response.json({ ...revisions, version: 3, active: saved });
        return Response.json({ profile: active, revisions, defaultPrompt: 'Default.', tools: [], skills: [] });
    }));
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><WorkspacePromptEditor /></QueryClientProvider>);
    fireEvent.keyDown(window, { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: '_', code: 'Minus', ctrlKey: true, shiftKey: true });
    const field = (name: string) => screen.getByLabelText(name);
    const sections = within(await screen.findByRole('region', { name: 'Prompt sections' }));
    const button = (name: string) => sections.getByRole('button', { name });
    const save = screen.getByRole('button', { name: 'Save draft' });
    fireEvent.click(button('Edit source'));
    expect(field('System prompt source')).toHaveValue(active.systemPrompt);
    fireEvent.change(field('System prompt source'), {target:{value:'First.'}});
    fireEvent.click(button('Add block'));
    fireEvent.click(button('Custom Instructions'));
    fireEvent.change(field('System prompt source'), {target:{value:'Second.\n\nThird.'}});
    fireEvent.change(field('Section title'), { target: { value: 'Rules' } });
    fireEvent.click(button('Move section up'));
    expect(field('Section title')).toHaveValue('Rules');
    fireEvent.click(button('Add block'));
    fireEvent.click(button('Custom Instructions'));
    expect(save).toBeDisabled();
    fireEvent.change(field('System prompt source'), { target: { value: 'A'.repeat(4000) } });
    expect(save).toBeDisabled();
    fireEvent.change(field('System prompt source'), { target: { value: 'Last.' } });
    fireEvent.click(button('Preview prompt'));
    const systemPrompt = 'Second.\n\nThird.\n\nFirst.\n\nLast.';
    expect(await screen.findByRole('heading',{level:2,name:'Rules'})).toBeVisible();
    expect(field('Assembled system prompt')).toHaveValue(systemPrompt);
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await screen.findByText('Draft saved.');
    expect(saved).toMatchObject({ systemPrompt, promptSections: [
        { title: 'Rules', length: 15 }, { title: 'Instructions', length: 6 }, { title: 'Custom Instructions', length: 5 },
    ] });
    expect(field('Section title')).toHaveValue('Rules');
    fireEvent.click(screen.getByRole('button', { name: 'Instructions' }));
    expect(await screen.findByLabelText('System prompt')).toHaveTextContent('First.');
    fireEvent.click(screen.getByRole('button', { name: 'Publish draft' }));
    await screen.findByText('Published for Workspace Agent chats.');
    const runtime = client.getQueryData(['workspace-frontagent-profile', undefined, 'editor', false]);
    expect(runtime).toMatchObject({ profile: { ...active, systemPrompt } });
    expect(runtime).not.toHaveProperty('profile.promptSections');
});

it('reopens a saved reset as the default prompt even when an older profile is still live', async () => {
    useAuthStore.setState({ user: { id: 'editor', role: 'owner', email: 'editor@example.test', created_at: '', updated_at: '' } });
    const profile = { name: 'Live', systemPrompt: 'Old.', tools: [], skills: [] };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ profile, defaultPrompt: 'Default.', tools: [], skills: [],
        revisions: { activeRevision: 1, version: 2, active: profile, hasDraft: true, draft: null, revisions: [] } })));
    render(<QueryClientProvider client={new QueryClient()}><WorkspacePromptEditor /></QueryClientProvider>);
    fireEvent.keyDown(window, { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: '_', code: 'Minus', ctrlKey: true, shiftKey: true });
    expect(await screen.findByLabelText('System prompt')).toHaveTextContent('Default.');
    expect(screen.getByRole('button', { name: 'Publish draft' })).toBeEnabled();
});

it('shows the two FrontAgent hosts and keeps browser runtime controls local to the browser selection', async () => {
    vi.stubGlobal('ResizeObserver', class {
        observe() {}
        unobserve() {}
        disconnect() {}
    });
    const docker = {
        id: 'binding:local-edge', provider: 'binding', name: 'FrontAgent · Docker Hosted · Qwen3.5-0.8B',
        kind: 'CPU', model: 'qwen3.5-0.8b',
    };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ sources: [docker], selection: null })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><FrontAgentSettings /></QueryClientProvider>);
    expect(await screen.findByRole('option', { name: docker.name })).toBeInTheDocument();
    const selector = screen.getByLabelText('Browser model');
    expect(selector).toHaveValue(nanoModel.model);
    for (const profile of browserModels) expect(screen.getByRole('option', {name:profile.label})).toHaveValue(profile.model);
    expect(screen.getByText('Browser model download · nano')).toBeVisible();
    fireEvent.click(screen.getByText('Browser inference settings'));
    expect(screen.getByLabelText(/Choose relevant tools automatically/)).toBeChecked();
    expect(screen.getByText('Browser model download · nano')).toHaveAttribute('data-semantic','true');
    expect(screen.getByText(/MiniLM runs on this device/)).toBeVisible();
    expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
    expect(screen.queryByLabelText('Reason before answering')).toBeNull();
    fireEvent.change(selector, {target:{value:qwenModel.model}});
    expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
    expect(screen.getByText('Browser model download · qwen')).toBeVisible();
    expect(screen.getByLabelText(/Choose relevant tools automatically/)).toBeChecked();
    expect(screen.getByText('Browser model download · qwen')).toHaveAttribute('data-semantic','true');
    fireEvent.change(screen.getByLabelText('Run the workspace agent on'), { target: { value: docker.id } });
    expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
    expect(screen.queryByLabelText('Browser model')).toBeNull();
    expect(screen.queryByText(/Browser model download/)).toBeNull();
    fireEvent.click(screen.getByText('Account defaults for other agents'));
    expect(await screen.findByRole('tab', { name: 'Tools and integrations' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('honors a saved Qwen profile and saves only compatible controls when switching to Liquid', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const local = { runtime:'retired', inventory:true, thinking:true, context:8192 };
    const selection = {source:deviceId, model:qwenModel.model, local};
    const requests:unknown[] = [];
    const fetcher=vi.fn(async (url:string, options?:RequestInit) => {
        if (options?.method==='PUT') {
            requests.push(JSON.parse(String(options.body)));
            return new Response(null, {status:204});
        }
        return Response.json({sources:[],selection});
    });
    vi.stubGlobal('fetch',fetcher);
    const client = new QueryClient({ defaultOptions: { queries: { retry:false, staleTime:Infinity } } });
    render(<QueryClientProvider client={client}><FrontAgentSettings /></QueryClientProvider>);
    await screen.findByText('Browser model download · qwen');
    expect(screen.getByLabelText('Context window')).toHaveValue('8192');
    expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
    expect(screen.getByLabelText('Reason before answering')).toBeChecked();
    expect(screen.getByLabelText(/Choose relevant tools automatically/)).toBeChecked();
    expect(screen.getByText('Browser model download · qwen')).toHaveAttribute('data-semantic','true');
    for (const profile of [miniModel, visionModel, nanoModel]) {
        fireEvent.change(screen.getByLabelText('Browser model'), {target:{value:profile.model}});
        expect(screen.getByText('Browser model download · '+profile.id)).toHaveAttribute('data-semantic','true');
        expect(screen.getByLabelText(/Choose relevant tools automatically/)).toBeChecked();
        expect(screen.queryByLabelText('Reason before answering')).toBeNull();
        expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
        expect(screen.getByText('Browser model download · '+profile.id)).toBeVisible();
        fireEvent.click(screen.getByRole('button',{name:'Save model settings'}));
        await screen.findByText('Workspace settings saved.');
        expect(requests.at(-1)).toStrictEqual({source:deviceId, model:profile.model,local:{...local,runtime:'wllama',thinking:false}});
    }
    // Switching profiles keeps the shared default without saving an explicit preference.
    fireEvent.change(screen.getByLabelText('Browser model'), {target:{value:qwenModel.model}});
    expect(screen.getByLabelText(/Choose relevant tools automatically/)).toBeChecked();
    expect(fetcher.mock.calls.some(([url])=>url.endsWith('/models'))).toBe(false);
});

it('keeps a saved MiniLM opt-out for Liquid inference and model preparation after reload', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const local = { runtime:'wllama', inventory:false, thinking:false, context:4096 };
    let selection = { source:deviceId, model:miniModel.model, local };
    vi.stubGlobal('fetch',vi.fn(async (_url:string, init?:RequestInit) => {
        if (init?.method==='PUT') {
            selection = JSON.parse(String(init.body));
            return new Response(null,{status:204});
        }
        return Response.json({sources:[],selection});
    }));
    const mount = () => {
        const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
        return render(<QueryClientProvider client={client}><FrontAgentSettings /></QueryClientProvider>);
    };
    const first = mount();
    const installer = 'Browser model download · mini';
    expect(await screen.findByText(installer)).toHaveAttribute('data-semantic','true');
    fireEvent.click(screen.getByText('Browser inference settings'));
    fireEvent.click(screen.getByLabelText(/Choose relevant tools automatically/));
    expect(screen.getByText(installer)).toHaveAttribute('data-semantic','false');
    fireEvent.click(screen.getByRole('button',{name:'Save model settings'}));
    await screen.findByText('Workspace settings saved.');
    expect(selection.local).toStrictEqual({...local,semantic:false});
    first.unmount();
    mount();
    expect(await screen.findByText(installer)).toHaveAttribute('data-semantic','false');
    expect(screen.getByLabelText(/Choose relevant tools automatically/)).not.toBeChecked();
});

it('opens the editor for admins, carries limits across tabs and publishes only the saved instructions', async () => {
    const open = () => {
        fireEvent.keyDown(window, { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true });
        fireEvent.keyDown(window, { key: '_', code: 'Minus', ctrlKey: true, shiftKey: true });
    };
    const revisions = { activeRevision: 1, version: 0, active: null, hasDraft: false, draft: null, revisions: [] };
    const profile = { profile: null, revisions, defaultPrompt: WORKSPACE_DEFAULT_PROMPT, skills: [],
        tools: [{ name: 'local_date', label: 'Clock', write: false, description: 'Read device time' },
            { name: 'pages_update', label: 'Edit page', description: 'Edit metadata', write: true }] };
    const fetcher = vi.fn(async (_url, init) => {
        if (!init?.body) return Response.json(profile);
        return Response.json({ ...revisions, draft: JSON.parse(init.body).profile, version: 1, hasDraft: true });
    });
    vi.stubGlobal('fetch', fetcher);
    const user = { id: 'member', role: 'viewer', email: 'member@example.test', created_at: '', updated_at: '' };
    useAuthStore.setState({ user });
    const client = new QueryClient();
    const mount = () => render(<QueryClientProvider client={client}><WorkspacePromptEditor /></QueryClientProvider>);
    const viewer = mount();
    open();
    expect(fetcher).not.toHaveBeenCalled();
    viewer.unmount();
    useAuthStore.setState({ user: { ...user, id: 'owner', role: 'owner' } });
    mount();
    open();
    const sections = within(await screen.findByRole('region', { name: 'Prompt sections' }));
    const tabs = within(screen.getByRole('group', { name: 'Editor tabs' }));
    const tab = (name: string) => tabs.getByRole('button', { name });
    const save = screen.getByRole('button', { name: 'Save draft' });
    fireEvent.click(sections.getByRole('button', { name: 'Guardrails' }));
    fireEvent.click(sections.getByRole('button', { name: 'Edit source' }));
    expect((screen.getByLabelText('System prompt source') as HTMLTextAreaElement).value).toContain('greetings');
    expect(screen.queryByRole('button', { name: /greeting/i })).toBeNull();
    fireEvent.change(screen.getByLabelText('System prompt source'), { target: { value: 'Use tools only when needed.' } });
    fireEvent.click(tab('Knowledge'));
    fireEvent.click(screen.getByLabelText('Saved view titles'));
    fireEvent.click(tab('Memory'));
    expect(screen.getByLabelText('Saved view titles')).not.toBeVisible();
    fireEvent.click(screen.getByLabelText('My notes'));
    fireEvent.change(screen.getByLabelText('Conversation history'),{target:{value:'4'}});
    fireEvent.click(tab('Capabilities'));
    expect(screen.getByText('Manage MCP integrations').closest('[hidden]')).toBeNull();
    fireEvent.click(tab('Channels'));
    expect(screen.getByText('Open workspace chat')).toBeVisible();
    expect(screen.queryByLabelText('Visitor agent embed')).toBeNull();
    fireEvent.click(tab('Loop'));
    expect(screen.getByText('Return result to model')).toBeVisible();
    const calls = screen.getByLabelText('Tool calls per turn');
    fireEvent.change(calls, { target: { value: '50' } });
    fireEvent.click(tab('Settings'));
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Profile name'), { target: { value: 'My editor' } });
    fireEvent.click(tab('Loop'));
    fireEvent.change(calls, { target: { value: '3' } });
    fireEvent.click(tab('Prompt'));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await screen.findByText('Draft saved.');
    const body = JSON.parse(fetcher.mock.calls.find(([, init]) => init?.method === 'PUT')![1].body);
    expect(body.profile.context).toMatchObject({notes:true,savedViews:true,historyTurns:4});
    expect(body.profile.name).toBe('My editor');
    expect(body.profile.loop.maxToolSteps).toBe(3);
    expect(body.profile.systemPrompt).toMatch(/Use tools only when needed\.$/);
    expect(body.profile.promptSections.map(row => row.title)).toEqual(['Persona', 'Objectives', 'Guardrails']);
    expect(client.getQueryData(['workspace-frontagent-profile', undefined, 'owner', false])).toBeUndefined();
});
