import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { McpServersManager } from './McpServersManager';
import { MemoryRouter } from 'react-router-dom';
import { Marketplace } from '@/components/dashboard/Marketplace';
import { SearchReview } from './McpCatalog';
import { WorkspaceCapabilities } from '@/components/agent/WorkspaceCapabilities';

const api = vi.hoisted(() => ({
    listMcpServers: vi.fn(async () => ({ mcpServers: [] })),
    createMcpServer: vi.fn(async () => ({})),
}));
vi.mock('@/services/agentIntegrationsApi', () => ({ agentIntegrationsApi: api }));
vi.mock('@/client/client.gen',()=>({client:{instance:{get:async()=>({data:{templates:[{id:'booking-for-x',name:'Booking for X',description:'Education directory',roles:['home','article'],version:1}],atomicInstallAvailable:true}})}}}));
vi.mock('@/stores/auth', () => ({ useAuthStore: (selector: Function) => selector({ user: { id: 'owner', role:'owner', tenant_id: 'one' } }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('opens the registry from Tools without changing profile grants', async () => {
    const onTools = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}>
        <WorkspaceCapabilities registry={{ profile: null, defaultPrompt: '', skills: [], tools: [] }}
            tools={[]} published={[]} skills={[]} onTools={onTools} onSkills={vi.fn()}
            toolsRef={null} onContext={vi.fn()} openLoop={vi.fn()} />
    </QueryClientProvider>);
    fireEvent.click(screen.getByText('Tools'));
    fireEvent.click(screen.getByText('Manage MCP integrations'));
    expect(await screen.findByText('Add Server', {}, { timeout: 10000 })).toBeTruthy();
    expect(onTools).not.toHaveBeenCalled();
});

function renderMarket() {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Marketplace /></QueryClientProvider></MemoryRouter>);
}

async function openForm() {
    render(<QueryClientProvider client={new QueryClient()}>
        <McpServersManager />
    </QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Add Server' }));
    return screen.getByLabelText('Tool source');
}

it('pins Keyword Planner to a normalized customer ID and supports inactive installation', async () => {
    const source = await openForm();
    fireEvent.change(source, { target: { value: 'suite' } });
    fireEvent.change(screen.getByLabelText('Google Ads mode'), { target: { value: 'live' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Server' }));
    expect(api.createMcpServer).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Google Ads customer ID'), { target: { value: '123-456-7890' } });
    fireEvent.change(screen.getByLabelText('Google OAuth access token'), { target: { value: 'fixture-token' } });
    fireEvent.click(screen.getByLabelText('Active'));
    fireEvent.click(screen.getByRole('button', { name: 'Create Server' }));
    await waitFor(() => expect(api.createMcpServer).toHaveBeenCalledWith(expect.objectContaining({
        url: 'frontbase://google-ads/1.0.0/1234567890', token: 'fixture-token', isActive: false, authType: 'bearer',
    })));
});

it('drops credentials when choosing only local cleanup in simulation', async () => {
    const source = await openForm();
    fireEvent.change(source, { target: { value: 'suite' } });
    fireEvent.change(screen.getByLabelText('Google Ads mode'), { target: { value: 'live' } });
    fireEvent.change(screen.getByLabelText('Google OAuth access token'), { target: { value: 'fixture-token' } });
    fireEvent.change(screen.getByLabelText('Google Ads mode'), { target: { value: 'simulation' } });
    for (const label of ['Keyword Planner', 'Reporting', 'Campaign management', 'Asset management', 'Bulk operations', 'Advanced API access'])
        fireEvent.click(screen.getByLabelText(label));
    fireEvent.click(screen.getByRole('button', { name: 'Create Server' }));
    await waitFor(() => expect(api.createMcpServer).toHaveBeenCalledWith(expect.objectContaining({
        url: 'frontbase://google-ads/1.0.0/simulation', toolFilter: ['prepare_keywords'], authType: 'none',
    })));
    expect(JSON.stringify(api.createMcpServer.mock.calls)).not.toContain('fixture-token');
});

it('creates a managed installation without retaining a pasted credential', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ available: true })));
    const source = await openForm();
    fireEvent.change(source, { target: { value: 'suite' } });
    fireEvent.change(screen.getByLabelText('Google Ads mode'), { target: { value: 'live' } });
    fireEvent.change(screen.getByLabelText('Google Ads customer ID'), { target: { value: '1234567890' } });
    fireEvent.change(screen.getByLabelText('Google OAuth access token'), { target: { value: 'must-be-dropped' } });
    fireEvent.click(await screen.findByLabelText(/Connect with Google/));
    expect(screen.queryByLabelText('Google OAuth access token')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create Server' }));
    await waitFor(() => expect(api.createMcpServer).toHaveBeenCalledWith(expect.objectContaining({
        url: 'frontbase://google-ads/1.0.0/1234567890', authType: 'google_oauth',
    })));
    expect(JSON.stringify(api.createMcpServer.mock.calls)).not.toContain('must-be-dropped');
});

it('disconnects only the selected installation after confirmation', async () => {
    const post = vi.fn(async () => Response.json({ disconnected: true }));
    vi.stubGlobal('fetch', post);
    vi.stubGlobal('confirm', () => true);
    api.listMcpServers.mockResolvedValueOnce({ mcpServers: [{
        id: 'demo', name: 'Ads', url: 'frontbase://google-ads/1.0.0/1234567890',
        authType: 'google_oauth', hasAuth: true, isActive: true,
    } as never] });
    render(<QueryClientProvider client={new QueryClient()}><McpServersManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByText('Disconnect'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/provider-oauth/google-ads/disconnect',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ id: 'demo' }) })));
});

it('opens a Search installation from the published catalog', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ version: 1, packages: [
        { id: 'frontbase.google-ads', title: 'Google Ads', version: '1.0.0', tools: [] },
    ] })));
    renderMarket();
    fireEvent.click(await screen.findByRole('button',{name:'Install Google Ads'}));
    expect(screen.queryByLabelText('Tool source')).toBeNull();
    fireEvent.change(screen.getByLabelText('Google Ads mode'), { target: { value: 'live' } });
    fireEvent.change(screen.getByLabelText('Google Ads customer ID'), { target: { value: '1234567890' } });
    fireEvent.change(screen.getByLabelText('Google OAuth access token'), { target: { value: 'example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Server' }));
    await waitFor(() => expect(api.createMcpServer).toHaveBeenCalledWith(expect.objectContaining({
        url: 'frontbase://google-ads/1.0.0/1234567890',
    })));
});

it('requires explicit approval and submits only the reviewed proposal identity', async () => {
    const post = vi.fn(async () => Response.json({ plan: {
        id: 'p1', customer: '1234567890', currency: 'KWD', action: 'Paused campaign',
        expires: Date.now() + 60000, operations: [{ name: 'Review this name' }],
    } }));
    vi.stubGlobal('fetch', post);
    render(<SearchReview serverId="s1" />);
    fireEvent.click(screen.getByText('Review proposal'));
    const apply = await screen.findByText('Apply to Google Ads');
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Review this name/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(apply);
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/mcp-servers/s1/search-review',
        expect.objectContaining({ body: JSON.stringify({ action: 'apply', id: 'p1', customer: '1234567890' }) })));
});

it('chooses simulation without credentials for REST catalog installations', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url:string) => Response.json(url.endsWith('/edge') ? {providers:[],packages:[]} :
        {version:1,packages:[{id:'frontbase.google-ads',title:'Google Ads',version:'1.0.0',tools:[]}]})));
    renderMarket();
    fireEvent.click(await screen.findByRole('button',{name:'Install Google Ads'}));
    expect(screen.queryByLabelText('Google OAuth access token')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name:'Create Server'}));
    await waitFor(()=>expect(api.createMcpServer).toHaveBeenCalledWith(expect.objectContaining({
        url:'frontbase://google-ads/1.0.0/simulation',authType:'none',
    })));
});

it('deploys the selected catalog digest and Cloudflare account only after confirmation', async () => {
    const post = vi.fn(async (url:string, opts?:RequestInit) => Response.json(opts?.method === 'POST' ? {url:'https://fixture.example/mcp'} :
        url.endsWith('/edge') ? {providers:[{id:'acct',name:'Fixture CF'}],packages:[{id:'fixture',title:'Demo',version:'1.0.0',sha256:'digest'}]} :
        {version:1,packages:[]}));
    vi.stubGlobal('fetch',post);
    vi.stubGlobal('confirm',vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
    renderMarket();
    fireEvent.click(await screen.findByRole('button',{name:'Deploy Demo'}));
    const deploy = await screen.findByText('Deploy Worker');
    expect((deploy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Cloudflare account'),{target:{value:'acct'}});
    fireEvent.click(deploy);
    expect(post.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
    fireEvent.click(deploy);
    await waitFor(()=>expect(post).toHaveBeenCalledWith('/api/mcp-servers/marketplace/edge',expect.objectContaining({
        method:'POST',body:JSON.stringify({action:'deploy',provider:'acct',id:'fixture',sha256:'digest'}),
    })));
});

it('pins the manager and the client to a single installation',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:false})));
    const source=await openForm();
    fireEvent.change(source,{target:{value:'suite'}});
    fireEvent.change(screen.getByLabelText('Google Ads mode'), { target: { value: 'live' } });
    fireEvent.change(screen.getByLabelText('Google Ads customer ID'),{target:{value:'123-456-7890'}});
    fireEvent.change(screen.getByLabelText('Google OAuth access token'),{target:{value:'fixture'}});
    const manager=screen.getByLabelText('Manager account ID (MCC, optional)');
    fireEvent.change(manager,{target:{value:'1234567890'}});
    fireEvent.click(screen.getByRole('button',{name:'Create Server'}));
    expect(api.createMcpServer).not.toHaveBeenCalled();
    fireEvent.change(manager,{target:{value:'987-654-3210'}});
    fireEvent.click(screen.getByRole('button',{name:'Create Server'}));
    await waitFor(()=>expect(api.createMcpServer).toHaveBeenCalledWith(expect.objectContaining({
        url:'frontbase://google-ads/1.0.0/mcc/9876543210/1234567890',
    })));
});

it('keeps the simulated upload separate from Google and requires a video disclosure',async()=>{
    const upload=vi.fn(async()=>Response.json({simulated:true,resourceName:'customers/1234567890/youTubeVideoUploads/100'}));
    vi.stubGlobal('fetch',upload);
    vi.stubGlobal('confirm',()=>true);
    render(<SearchReview serverId="example" rest simulated />);
    const video=screen.getByLabelText('MP4 video') as HTMLInputElement;
    expect(video.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Video title'),{target:{value:'Demo'}});
    fireEvent.change(screen.getByLabelText('Video content disclosure'),{target:{value:'NON_GENERATIVE_CONTENT'}});
    expect(video.disabled).toBe(false);
    fireEvent.change(video,{target:{files:[new File(['fixture'],'demo.mp4',{type:'video/mp4'})]}});
    await waitFor(()=>expect(upload).toHaveBeenCalledWith('/api/mcp-servers/example/ads-video',expect.objectContaining({
        headers:expect.objectContaining({'x-video-confirm':'simulate'}),
    })));
    expect(await screen.findByText(/youTubeVideoUploads/)).toBeTruthy();
});

it('filters by type and tool name and keeps the full list behind Details', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url:string) => Response.json(url.endsWith('/edge') ? {providers:[],packages:[]} :
        {version:1,packages:[{id:'frontbase.google-ads',title:'Google Ads',version:'1.0.0',
            tools:[{name:'campaign_performance',description:'Fetch performance metrics',effect:'read'}]}]})));
    renderMarket();
    await screen.findByText('Booking for X');
    await screen.findByText('Google Ads');
    expect(screen.queryByText('campaign_performance')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Templates'}));
    expect(screen.queryByText('Google Ads')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'),{target:{value:'campaign performance'}});
    fireEvent.click(screen.getByText('Clear filters'));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    fireEvent.change(screen.getByRole('searchbox'),{target:{value:'campaign_performance'}});
    expect(screen.queryByText('Booking for X')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Details for Google Ads'}));
    expect(await screen.findByText('campaign_performance')).toBeTruthy();
    expect(api.createMcpServer).not.toHaveBeenCalled();
});

it('links to Marketplace from Agent Tools without expanding the catalog in the editor', async () => {
    const fetcher=vi.fn();
    vi.stubGlobal('fetch',fetcher);
    render(<QueryClientProvider client={new QueryClient()}><McpServersManager /></QueryClientProvider>);
    const link=await screen.findByRole('link',{name:'Browse MCP marketplace'});
    expect(link.getAttribute('href')).toMatch(/\/marketplace\?type=mcp$/);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(fetcher).not.toHaveBeenCalled();
});
