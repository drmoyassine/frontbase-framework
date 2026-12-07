import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FrontAgentSettings } from './FrontAgentSettings';
import { WorkspacePromptEditor } from './WorkspacePromptEditor';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/lib/edition', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/edition')>(),
    isCloud: () => false,
}));
vi.mock('./BrowserModelInstall', () => ({ BrowserModelInstall: () => <p>Browser model download</p> }));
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

it('reveals the prompt editor for the self-hosted first administrator and saves the selected write grant', async () => {
    useAuthStore.setState({ user: {
        id: 'admin', role: 'master', email: 'admin@example.test', created_at: '', updated_at: '',
    } });
    const fetcher = vi.fn(async (_url: string, options?: RequestInit) => options?.method === 'PUT'
        ? new Response(null, { status: 204 })
        : Response.json({ profile: null, defaultPrompt: 'Be brief.', skills: [],
            tools: [{ name: 'pages_update', label: 'Edit page', write: true }] }));
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WorkspacePromptEditor /></QueryClientProvider>);
    expect(screen.queryByLabelText('System prompt')).toBeNull();
    fireEvent.keyDown(window, { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: '_', code: 'Minus', ctrlKey: true, shiftKey: true });
    const prompt = await screen.findByLabelText('System prompt');
    fireEvent.change(prompt, { target: { value: 'Begin with TURN.' } });
    fireEvent.click(screen.getByLabelText('Edit page (write)'));
    fireEvent.click(screen.getByRole('button', { name: 'Save my profile' }));
    await screen.findByText('Saved for your Workspace Agent chats.');
    const [, options] = fetcher.mock.calls.find(([, options]) => options?.method === 'PUT')!;
    expect(JSON.parse(String(options?.body))).toMatchObject({ systemPrompt: 'Begin with TURN.', tools: ['local_date', 'pages_update'] });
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
    expect(screen.getByRole('option', { name: 'FrontAgent · Browser Hosted · Qwen3.5-0.8B' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Browser inference settings'));
    expect(screen.getByLabelText('Browser CPU runtime')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Run the workspace agent on'), { target: { value: docker.id } });
    expect(screen.queryByLabelText('Browser CPU runtime')).toBeNull();
    expect(screen.queryByText('Browser model download')).toBeNull();
    expect(await screen.findByRole('tab', { name: 'Tools and integrations' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
});
