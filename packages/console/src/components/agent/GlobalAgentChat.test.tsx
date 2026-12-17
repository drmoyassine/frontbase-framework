import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalAgentChat } from './GlobalAgentChat';
import { MemoryRouter } from 'react-router-dom';
import { defaults, deviceId, deviceModel } from './workspaceModels';
import { nanoModel, miniModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';

const inference = vi.hoisted(() => ({
    create: vi.fn(async () => ({ close: vi.fn() })),
    generate: vi.fn(),
    dispose: vi.fn(),
    attachments: vi.fn(async (_files:File[], _vision:boolean) => []),
}));

vi.mock('@/lib/edition', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/edition')>(), isCloud: () => false,
}));
vi.mock('./workspaceAttachments', () => ({ readWorkspaceAttachments:inference.attachments }));
vi.mock('./miniLM', () => ({ disposeMiniLM:inference.dispose }));
vi.mock('./deviceInference', () => ({
    createWorkspaceDeviceSession: inference.create,
    generateOnDevice: async (...args: Parameters<typeof import('./deviceInference')['generateOnDevice']>) => {
        inference.generate(...args);
        args[6]('Hello');
        args[5]('Context 25/4096');
    },
}));

const workspaceProfile = { profile: null, defaultPrompt: 'Answer briefly.', tools: [], skills: [] };

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('sends an explicit personal lookup without older turns or the inventory',async()=>{
    vi.stubGlobal('fetch',vi.fn(async (url:string)=>Response.json(url.endsWith('/profile')?workspaceProfile:{sources:[],selection:null})));
    const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button',{name:'Toggle Agent Chat'}));
    await screen.findByText(nanoModel.label);
    for(const [i,value] of ['A separate conversation','/notes What is the code?'].entries()){
        const input=screen.getByRole('textbox');
        fireEvent.change(input,{target:{value}});
        await waitFor(()=>expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeEnabled());
        fireEvent.submit(input.closest('form')!);
        await waitFor(()=>expect(inference.generate).toHaveBeenCalledTimes(i+1));
    }
    expect(inference.generate.mock.calls[0][12]).toBeUndefined();
    const call=inference.generate.mock.calls[1];
    expect(call[1]).toEqual([{role:'user',content:'What is the code?'}]);
    expect(call[3]).toBe(false);
    expect(call[12]).toBe('notes-only');
});

it('opens the dashboard bubble and displays context usage after a local reply', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.endsWith('/profile') ? workspaceProfile : { sources: [], selection: null })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    expect(await screen.findByText(nanoModel.label)).toBeVisible();
    expect(screen.getByRole('link', {name:'Agent settings'})).toHaveAttribute('href','/ai-agents?panel=settings');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/tokens on last turn/)).toBeNull();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, {target: {value: 'Say hello'}});
    await vi.waitFor(()=>expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeEnabled());
    fireEvent.submit(input.closest('form')!);
    expect(await screen.findByText('Context 25/4096 tokens on last turn')).toBeVisible();
    expect(screen.getByText('Hello')).toBeVisible();
    expect(inference.generate.mock.calls.at(-1)?.[11]).toBe(true);
    // A different tab saves a hosted default while this conversation is open.
    const remote={id:'notebook:b',provider:'kaggle',name:'Hosted Qwen',kind:'GPU',model:'model',status:'ready'};
    const updated={sources:[remote],selection:{source:remote.id,model:remote.model}};
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json(updated)));
    act(()=>{client.setQueriesData({queryKey:['workspace-model-sources']},()=>updated);});
    expect(screen.getByText(nanoModel.label)).toBeVisible();
    fireEvent.click(screen.getByRole('button', {name: 'Close workspace chat'}));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    expect(await screen.findByText('Kaggle · Hosted Qwen · ready')).toBeVisible();
    expect(screen.queryByText('Hello')).toBeNull();
});

it('waits for the saved browser model before accepting an attachment on cold open',async()=>{
    let loaded!:(response:Response)=>void;
    const catalog=new Promise<Response>(resolve=>{loaded=resolve});
    vi.stubGlobal('fetch',vi.fn(async (url:string)=>url.endsWith('/profile')?Response.json(workspaceProfile):catalog));
    const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button',{name:'Toggle Agent Chat'}));
    const attach=screen.getByRole('button',{name:'Attach files'});
    expect(attach).toBeDisabled();
    expect(screen.getByLabelText('Workspace Agent attachments')).toBeDisabled();
    loaded(Response.json({sources:[],selection:{source:deviceId,model:visionModel.model,local:defaults}}));
    await waitFor(()=>expect(attach).toBeEnabled());
    expect(attach).toHaveAttribute('title','Attach documents, audio or images');
    expect(screen.getByLabelText('Workspace Agent attachments')).toBeEnabled();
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
    [deviceModel, { id:'notebook:b', provider:'kaggle', name:'Hosted Qwen', kind:'GPU', model:'model', status:'ready' }],
    [qwenModel.model, { id:'account:b', provider:'openai', name:'My account', kind:'LLM Provider' }],
] as const)('resumes %s before expiry and reloads it after leaving for a remote model', async (model, remote) => {
    const local = { source:deviceId, model, local:{...defaults} };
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
            ? await screen.findByPlaceholderText('Ask '+local.model+'...')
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

it('isolates browser transcripts and sessions and sends images only to a vision-capable runtime', async () => {
    const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    const catalog = (model:string) => ({sources:[], selection:{source:deviceId,model,local:defaults}});
    vi.stubGlobal('fetch',vi.fn(async (url:string) => Response.json(url.endsWith('/profile') ? workspaceProfile : catalog(nanoModel.model))));
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    for (const profile of [nanoModel,miniModel,visionModel,qwenModel]) {
        const prior = inference.create.mock.results.at(-1);
        if (prior) {
            act(()=>{client.setQueriesData({queryKey:['workspace-model-sources']},()=>catalog(profile.model));});
            const oldSession=await prior.value;
            await waitFor(()=>expect(oldSession.close).toHaveBeenCalledTimes(1));
        }
        fireEvent.click(screen.getByRole('button',{name:'Toggle Agent Chat'}));
        await screen.findByText(profile.label);
        expect(screen.queryByText('Hello')).toBeNull();
        expect(screen.queryByText(/tokens on last turn/)).toBeNull();
        const input=screen.getByRole('textbox');
        fireEvent.change(input,{target:{value:profile.id}});
        fireEvent.change(screen.getByLabelText('Workspace Agent attachments'), {target:{files:[new File(['data'],'a.jpg')]}});
        await vi.waitFor(()=>expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeEnabled());
        fireEvent.submit(input.closest('form')!);
        await screen.findByText('Hello');
        expect(inference.attachments.mock.calls.at(-1)?.[1]).toBe(['vision','qwen'].includes(profile.id));
        const args=inference.generate.mock.calls.at(-1)!;
        expect(args[10]).toBe(profile.model);
        expect(args[11]).toBe(true);
        expect(args[1]).toEqual([{role:'user',content:profile.id}]);
        fireEvent.click(screen.getByRole('button',{name:'Close workspace chat'}));
    }
    await waitFor(()=>expect(inference.dispose).toHaveBeenCalledTimes(4));
});

it.each([
    { model:visionModel.model, semantic:true },
    { model:qwenModel.model, semantic:true },
    { model:miniModel.model, semantic:false },
])('honors saved MiniLM=$semantic for $model and disposes only enabled sessions', async ({model, semantic}) => {
    const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    const selection={source:deviceId, model, local:{...defaults,semantic}};
    const names=['local_date','pages_list','engine_status','triggerWorkflow'];
    const published = { ...workspaceProfile, tools:names.map(name=>({name})),
        profile:{name:'Agent',systemPrompt:'Brief',skills:[],tools:names} };
    vi.stubGlobal('fetch',vi.fn(async (url:string) => Response.json(url.endsWith('/profile') ? published : {sources:[],selection})));
    const {unmount}=render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    for (const pass of [1,2]) {
        fireEvent.click(screen.getByRole('button',{name:'Toggle Agent Chat'}));
        const input=await screen.findByPlaceholderText('Ask '+model+'...');
        fireEvent.change(input,{target:{value:'List my pages'}});
        await waitFor(()=>expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeEnabled());
        fireEvent.submit(input.closest('form')!);
        await waitFor(()=>expect(inference.generate).toHaveBeenCalledTimes(pass));
        expect(inference.generate.mock.calls.at(-1)?.[11]).toBe(semantic);
        if (pass===1) fireEvent.click(screen.getByRole('button',{name:'Close workspace chat'}));
        else unmount();
        await waitFor(()=>expect(inference.dispose).toHaveBeenCalledTimes(semantic ? pass : 0));
    }
});
