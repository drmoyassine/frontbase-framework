import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { workspaceTurnConfig } from './workspaceInferenceTools';
import { WorkspaceTestPanel } from './WorkspaceTestPanel';
import { deviceId, deviceModel } from './workspaceModels';
import { useAuthStore } from '@/stores/auth';

const generate = vi.hoisted(() => vi.fn());
vi.mock('./deviceInference', () => ({
    createWorkspaceDeviceSession: async () => ({
        close: () => {},
        async generate(...args: Parameters<import('./deviceRuntimeSessions').DeviceSession['generate']>) {
            generate(...args);
            args[5]('Context 39/4096');
            args[6]('Browser reply');
        },
    }),
    async generateOnDevice(...args: Parameters<typeof import('./deviceInference')['generateOnDevice']>) {
        const [session, messages, context, , signal, status, write, runtime] = args;
        await session.generate(runtime, [{ role: 'system', content: workspaceTurnConfig(args[9], [], messages.at(-1)?.content).system }, ...messages],
            context, 'local', signal, status, write);
    },
}));
const profile = (prompt: string) => ({
    defaultPrompt: 'Default', tools: [], skills: [], profile: { name: 'Profile', systemPrompt: prompt, tools: [], skills: [] },
});
function mount(context?: import('@frontbase/agent/control-plane').WorkspaceContext, onReplay=vi.fn()) {
    const candidate = profile('Draft prompt');
    if (context) Object.assign(candidate.profile, { context });
    useAuthStore.setState({ user: { id: 'admin', email:'admin@example.org', role:'owner', created_at:'', updated_at:'' } });
    const onStep = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}>
        <WorkspaceTestPanel onReplay={onReplay} onStep={onStep} onClose={() => {}} published={profile('Published prompt')} draft={candidate} />
    </QueryClientProvider>);
    return onStep;
}
function click(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
}
async function send(text: string) {
    const field = screen.getByRole('textbox', { name: 'Test message' });
    fireEvent.change(field, { target: { value:text } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled());
    fireEvent.keyDown(field, { key:'Enter' });
}
afterEach(() => {
    cleanup();
    useAuthStore.setState({ user: null });
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

it('tests arbitrary messages, shows actual input and context, and clears the conversation when switching versions', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.endsWith('/profile') ? profile('Fresh prompt')
        : { sources:[], selection:{ source:deviceId, model:deviceModel } })));
    const step = mount();
    await send('First line\nSecond line');
    expect(await screen.findByText('Browser reply')).toBeVisible();
    expect(generate.mock.calls[0][1]).toEqual([{role:'system',content:'Draft prompt'}, {role:'user',content:'First line\nSecond line'}]);
    expect(step).toHaveBeenCalledWith('model');
    click('Input');
    expect(screen.getByText('Draft prompt')).toBeVisible();
    click('Stats');
    expect(screen.getByText(/39\/4096 context/)).toBeVisible();
    click('Published');
    expect(screen.queryByText('Browser reply')).toBeNull();
    await send('Next');
    expect(await screen.findByText('Browser reply')).toBeVisible();
    expect(generate.mock.calls[1][1]).toEqual([{role:'system',content:'Fresh prompt'}, {role:'user',content:'Next'}]);
    click('New test chat');
    expect(screen.queryByText('Browser reply')).toBeNull();
});

it('uses the same hosted harness for drafts and published turns and traces only status labels', async () => {
    const source = { id:'gpu:a', provider:'kaggle', kind:'GPU', name:'Sample', model:'test-model', status:'ready' };
    const requests: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/profile')) return Response.json(profile('Published prompt'));
        if (!url.endsWith('/chat')) return Response.json({ sources:[source], selection:{source:source.id,model:source.model} });
        const body = JSON.parse(String(init?.body));
        requests.push(body);
        const events = !body.preview ? [{type:'start-step'}, {type:'tool-input-available',toolName:'pages_list'},
            {type:'tool-output-available',output:'Private raw output'},
            {type:'message-metadata',messageMetadata:{passUsage:{input:50,output:10},private:'Private raw output'}}, {type:'text-delta',delta:'Live reply'}] :
            [{type:'start-step'}, {type:'text-delta',delta:'Preview reply'}];
        return new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''));
    }));
    const replay=vi.fn();
    const step = mount(undefined,replay);
    await send('Draft message');
    expect(await screen.findByText('Preview reply')).toBeVisible();
    expect(requests[0]).toMatchObject({harness:true,preview:{systemPrompt:'Draft prompt'}});
    expect(requests[0].system).toBeUndefined();
    click('Published');
    await send('Actual message');
    expect(await screen.findByText('Live reply')).toBeVisible();
    expect(requests[1]).toEqual({ source:source.id, model:source.model, harness:true, messages:[{role:'user',content:'Actual message'}] });
    expect(step).toHaveBeenCalledWith('result');
    click('Steps');
    expect(screen.getByText('Using pages_list…')).toBeVisible();
    expect(screen.queryByText('Private raw output')).toBeNull();
    click('Stats');
    expect(screen.getByText(/50 in · 10 out/)).toBeVisible();
    const last=replay.mock.calls.at(-1)?.[0];
    expect(last.events).toEqual(expect.arrayContaining([
        expect.objectContaining({stage:'inference',usage:'50 in · 10 out'}),
        expect.objectContaining({stage:'action'}),
    ]));
    expect(JSON.stringify(last)).not.toMatch(/Private raw output|Actual message|Published prompt|pages_list/);
    expect(screen.queryByText('Private raw output')).toBeNull();
});

it('adds only opted-in context labels and limits inference history without clearing the visible chat', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ sources: [], selection: { source: deviceId, model: deviceModel } })));
    // The console auth fixture supplies a writable location object separate from jsdom history.
    const original = { pathname: location.pathname, search: location.search };
    Object.assign(location, { pathname: '/frontbase-admin/settings', search: '?session=private' });
    try {
        mount({ role: true, screen: true, historyTurns: 0 });
        await send('Earlier');
        await screen.findByText('Browser reply');
        await send('Current');
        await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
        expect(generate.mock.calls[1][1]).toEqual([
            { role: 'system', content: 'Draft prompt\n\nWorkspace role: owner\nCurrent screen: settings' },
            { role: 'user', content: 'Current' },
        ]);
        expect(screen.getByText('Earlier')).toBeVisible();
        click('Input');
        expect(screen.getByText('Draft prompt')).toBeVisible();
        expect(screen.queryByText(/Workspace role: owner|Current screen: settings/)).toBeNull();
    } finally { Object.assign(location, original); }
});

it('explains omitted entries and available tokens without copying injected content', async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({sources:[],selection:{source:deviceId,model:deviceModel}})));
    generate.mockImplementationOnce((...args:unknown[])=>{
        const status=args[5] as (value:string)=>void;
        status('Allocation 4096,2800,2000,3072,500,100,0,100,0,0,2,200,0,0,0,0,0');
        status('Fragment 0,2,0,0');
        status('Prefix 1500,500');
        status('Using leaked private value');
        status('Finding relevant private value');
    });
    mount({});
    await send('Question');
    await screen.findByText('Browser reply');
    click('Stats');
    expect(screen.getByText(/1072 tokens available/)).toBeVisible();
    expect(screen.getByText(/2 items omitted for budget/)).toBeVisible();
    expect(screen.getByText(/Reused 1500 tokens/)).toBeVisible();
    expect(screen.getByText(/Saved data stays intact/)).toBeVisible();
    click('Steps');
    expect(screen.getByText('Finding relevant tools and skills')).toBeVisible();
    expect(screen.queryByText(/private value/)).toBeNull();
});
