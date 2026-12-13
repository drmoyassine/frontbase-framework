import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { browserModels, miniModel, nanoModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FrontAgentSettings } from './FrontAgentSettings';
import { WorkspacePromptEditor } from './WorkspacePromptEditor';
import { useAuthStore } from '@/stores/auth';
import { deviceId } from './workspaceModels';

vi.mock('@/lib/edition', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/edition')>(),
    isCloud: () => false,
}));
vi.mock('./BrowserModelInstall', () => ({ BrowserModelInstall: ({profile}) => <p>Browser model download · {profile.id}</p> }));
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
    const prompt = await screen.findByLabelText('System prompt');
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
    expect(screen.getByLabelText(/Use MiniLM/)).not.toBeChecked();
    expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
    expect(screen.queryByLabelText('Reason before answering')).toBeNull();
    fireEvent.change(selector, {target:{value:qwenModel.model}});
    expect(screen.getByLabelText('Browser CPU runtime')).toBeVisible();
    expect(screen.getByText('Browser model download · qwen')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Run the workspace agent on'), { target: { value: docker.id } });
    expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
    expect(screen.queryByLabelText('Browser model')).toBeNull();
    expect(screen.queryByText(/Browser model download/)).toBeNull();
    expect(await screen.findByRole('tab', { name: 'Tools and integrations' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
});

it('honors a saved Qwen profile and saves only compatible controls when switching to Liquid', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const local = { runtime:'zig', inventory:true, thinking:true, context:8192 };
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
    expect(await screen.findByLabelText('Browser CPU runtime')).toHaveValue('zig');
    expect(screen.getByLabelText('Reason before answering')).toBeChecked();
    expect(screen.queryByLabelText(/Use MiniLM/)).toBeNull();
    for (const profile of [miniModel, visionModel, nanoModel]) {
        fireEvent.change(screen.getByLabelText('Browser model'), {target:{value:profile.model}});
        if (profile.id==='mini') fireEvent.click(screen.getByLabelText(/Use MiniLM/));
        expect(screen.getByLabelText(/Use MiniLM/)).toBeChecked();
        expect(screen.queryByLabelText('Reason before answering')).toBeNull();
        expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
        expect(screen.getByText('Browser model download · '+profile.id)).toBeVisible();
        fireEvent.click(screen.getByRole('button',{name:'Save model settings'}));
        await screen.findByText('Workspace settings saved.');
        expect(requests.at(-1)).toEqual({source:deviceId, model:profile.model,local:{...local,runtime:'wllama',thinking:false,semantic:true}});
    }
    expect(fetcher.mock.calls.some(([url])=>url.endsWith('/models'))).toBe(false);
});
