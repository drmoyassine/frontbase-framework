import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalAgentChat } from './GlobalAgentChat';
import { MemoryRouter } from 'react-router-dom';
import { defaults, deviceId, deviceModel } from './workspaceModels';

const inference = vi.hoisted(() => ({
    create: vi.fn(async () => ({ close: vi.fn() })),
}));

vi.mock('@/lib/edition', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/edition')>(), isCloud: () => false,
}));
vi.mock('./deviceInference', () => ({
    createWorkspaceDeviceSession: inference.create,
    generateOnDevice: async (...args: Parameters<typeof import('./deviceInference')['generateOnDevice']>) => {
        args[6]('Hello');
        args[5]('Context 25/4096');
    },
}));

const workspaceProfile = { profile: null, defaultPrompt: 'Answer briefly.', tools: [], skills: [] };

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('opens the dashboard bubble and displays context usage after a local reply', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.endsWith('/profile') ? workspaceProfile : { sources: [], selection: null })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    expect(await screen.findByText('FrontAgent · Browser Hosted · Qwen3.5-0.8B')).toBeVisible();
    expect(screen.getByRole('link', {name:'Agent settings'})).toHaveAttribute('href','/settings?tab=frontagent');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/tokens on last turn/)).toBeNull();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, {target: {value: 'Say hello'}});
    await vi.waitFor(()=>expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeEnabled());
    fireEvent.submit(input.closest('form')!);
    expect(await screen.findByText('Context 25/4096 tokens on last turn')).toBeVisible();
    expect(screen.getByText('Hello')).toBeVisible();
    // A different tab saves a hosted default while this conversation is open.
    const remote={id:'notebook:b',provider:'kaggle',name:'Hosted Qwen',kind:'GPU',model:'model',status:'ready'};
    const updated={sources:[remote],selection:{source:remote.id,model:remote.model}};
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json(updated)));
    act(()=>{client.setQueriesData({queryKey:['workspace-model-sources']},()=>updated);});
    expect(screen.getByText('FrontAgent · Browser Hosted · Qwen3.5-0.8B')).toBeVisible();
    fireEvent.click(screen.getByRole('button', {name: 'Close workspace chat'}));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    expect(await screen.findByText('Kaggle · Hosted Qwen · ready')).toBeVisible();
    expect(screen.queryByText('Hello')).toBeNull();
});

it('keeps a draft through model discovery and clears it on a real provider switch', async () => {
    const remote = { id: 'account:test', provider: 'openai', name: 'Test', kind: 'LLM Provider' };
    const selection = { source: remote.id, model: 'qwen' };
    let finishDiscovery!: (response: Response) => void;
    const discovery = new Promise<Response>(resolve => { finishDiscovery = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url.endsWith('/models')) return discovery;
        if (url.endsWith('/profile')) return Response.json(workspaceProfile);
        return Response.json({ sources: [remote], selection });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    const input = await screen.findByPlaceholderText('Ask the agent...');
    fireEvent.change(input, { target: { value: 'Draft in progress' } });
    expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeDisabled();
    finishDiscovery(Response.json({models: ['qwen']}));
    expect(await screen.findByPlaceholderText('Ask qwen...')).toHaveValue('Draft in progress');
    act(() => { client.setQueriesData({queryKey: ['workspace-model-sources']}, () => ({sources: [], selection: null})); });
    expect(await screen.findByPlaceholderText(`Ask ${deviceModel}...`)).toHaveValue('');
});

it.each([
    ['wllama', { id:'notebook:b', provider:'kaggle', name:'Hosted Qwen', kind:'GPU', model:'model', status:'ready' }],
    ['zig', { id:'account:b', provider:'openai', name:'My account', kind:'LLM Provider' }],
] as const)('resumes %s before expiry and reloads it after leaving for a remote model', async (runtime, remote) => {
    const local = { source:deviceId, model:deviceModel, local:{...defaults, runtime} };
    let selection = { ...local };
    const requests: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
        if (url.endsWith('/chat')) {
            requests.push(JSON.parse(String(options?.body)).messages);
            return new Response('data: {"type":"text-delta","delta":"Hosted answer"}\n\n');
        }
        if (url.endsWith('/profile')) return Response.json(workspaceProfile);
        if (url.endsWith('/models')) return Response.json({models:['model']});
        return Response.json({ sources:[remote], selection });
    }));
    const client = new QueryClient({ defaultOptions:{ queries:{retry:false, staleTime:Infinity} } });
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    const toggle = () => fireEvent.click(screen.getByRole('button', {name:'Toggle Agent Chat'}));
    const saveSelection = (source: string, model: string) => {
        selection = {...local, source, model};
        act(() => { client.setQueriesData({queryKey:['workspace-model-sources']},()=>({sources:[remote],selection})); });
    };
    async function submit(text: string) {
        const input = selection.source === deviceId
            ? await screen.findByPlaceholderText('Ask '+deviceModel+'...')
            : await screen.findByPlaceholderText('Ask model...');
        await vi.waitFor(()=>expect(input).toBeEnabled());
        fireEvent.change(input,{target:{value:text}});
        await vi.waitFor(()=>expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeEnabled());
        fireEvent.submit(input.closest('form')!);
    }

    toggle();
    await submit('Local-only context');
    await screen.findByText('Hello');
    const session = await inference.create.mock.results[0].value;
    const start = Date.now();
    vi.useFakeTimers({ toFake:['Date'] });
    vi.setSystemTime(start);
    fireEvent.click(screen.getByRole('link',{name:'Agent settings'}));
    saveSelection(remote.id,'model');
    toggle();
    expect(screen.queryByText('Local-only context')).toBeNull();
    await submit('Hosted question');
    await screen.findByText('Hosted answer');
    expect(requests).toEqual([[{role:'user',content:'Hosted question'}]]);
    vi.setSystemTime(start + 14 * 60 * 1000);
    fireEvent.click(screen.getByRole('link',{name:'Agent settings'}));
    saveSelection(local.source,local.model);
    toggle();
    expect(await screen.findByText('Local-only context')).toBeVisible();
    await submit('Warm follow-up');
    await screen.findByText('Warm follow-up');
    expect(inference.create).toHaveBeenCalledTimes(1);
    expect(session.close).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('link',{name:'Agent settings'}));
    saveSelection(remote.id,'model');
    toggle();
    await screen.findByPlaceholderText('Ask model...');
    expect(screen.queryByText('Local-only context')).toBeNull();
    vi.setSystemTime(start + 30 * 60 * 1000);
    fireEvent.click(screen.getByRole('link',{name:'Agent settings'}));
    saveSelection(local.source,local.model);
    toggle();
    await submit('Cold follow-up');
    await vi.waitFor(()=>expect(inference.create).toHaveBeenCalledTimes(2));
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Local-only context')).toBeVisible();
});
