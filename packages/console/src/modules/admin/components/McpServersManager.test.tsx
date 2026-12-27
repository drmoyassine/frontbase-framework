import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { McpServersManager } from './McpServersManager';
import { MemoryRouter } from 'react-router-dom';
import { Marketplace } from '@/components/dashboard/Marketplace';
import { SearchReview } from './McpCatalog';
import { WorkspaceCapabilities } from '@/components/agent/WorkspaceCapabilities';

const api = vi.hoisted(() => ({
    templateStatus: vi.fn(async ():Promise<unknown>=>({data:{installation:null}})),
    listMcpServers: vi.fn(async () => ({ mcpServers: [] })),
    createMcpServer: vi.fn(async () => ({})),
}));
vi.mock('@/services/agentIntegrationsApi', () => ({ agentIntegrationsApi: api }));
vi.mock('@/client/client.gen',()=>({client:{instance:{get:async (path:string)=>path.endsWith('/status/')?api.templateStatus():({data:{templates:[{id:'booking-for-x',name:'Booking for X',description:'Education directory',roles:['home','article'],version:1}],atomicInstallAvailable:true}})}}}));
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

function renderBooking(){
    vi.stubGlobal('fetch',vi.fn(async (url:string)=>Response.json(url.endsWith('/edge')?{providers:[],packages:[]}:
        {version:1,packages:[],templates:[{id:'booking-for-x',version:1,name:'Booking for X',roles:['home'],pricing:'free',description:'Directory'}]})));
    renderMarket();
}
it('reads the installation receipt on the card and in details without reinstalling',async()=>{
    api.templateStatus.mockResolvedValueOnce({data:{installation:{templateId:'booking-for-x',version:1,status:'installed'}}});
    renderBooking();
    await screen.findByText('Installed');
    expect(screen.queryByRole('button',{name:'Install Booking for X'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Details for Booking for X'}));
    expect(await screen.findByRole('button',{name:'Open Pages'})).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Install Booking for X'})).toBeNull();
});
it('offers install only on a confirmed empty workspace receipt',async()=>{
    renderBooking();
    expect(await screen.findByRole('button',{name:'Install Booking for X'})).toBeTruthy();
});
it('keeps uncertain receipts out of the install path',async()=>{
    api.templateStatus.mockResolvedValueOnce({data:{installation:{templateId:'booking-for-x',version:1,status:'uncertain'}}});
    renderBooking();
    expect(await screen.findByRole('button',{name:'Check status Booking for X'})).toBeTruthy();
    expect(screen.queryByText('Install')).toBeNull();
});
it('fails closed and retries a missing status response',async()=>{
    api.templateStatus.mockResolvedValueOnce({data:{}});
    renderBooking();
    fireEvent.click(await screen.findByRole('button',{name:'Retry status'}));
    expect(await screen.findByRole('button',{name:'Install Booking for X'})).toBeTruthy();
});

it('requires explicit approval and submits only the reviewed proposal identity', async () => {
    const post = vi.fn(async () => Response.json({ plan: {
        id: 'p1', customer: '1234567890', currency: 'KWD', action: 'Paused campaign',
        expires: Date.now() + 60000, operations: [{ name: 'Review this name' }],
    } }));
    vi.stubGlobal('fetch', post);
    render(<SearchReview serverId="s1" />);
    fireEvent.click(screen.getByText('Review proposal'));
    const apply = await screen.findByText('Run simulation');
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Review this name/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(apply);
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/mcp-servers/s1/proposal',
        expect.objectContaining({ body: JSON.stringify({ action: 'apply', id: 'p1', customer: '1234567890' }) })));
});

it('deploys the selected catalog digest and Cloudflare account only after confirmation', async () => {
    const post = vi.fn(async (url:string, opts?:RequestInit) => Response.json(opts?.method === 'POST' ? {url:'https://fixture.example/mcp'} :
        url.endsWith('/edge') ? {providers:[{id:'acct',name:'Fixture CF'}],packages:[{id:'fixture',title:'Demo',version:'1.0.0',sha256:'digest'}]} :
        {version:1,templates:[],packages:[]}));
    vi.stubGlobal('fetch',post);
    vi.stubGlobal('confirm',vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
    renderMarket();
    fireEvent.click(await screen.findByRole('button',{name:'Deploy Demo'}));
    const deploy = await screen.findByText('Deploy Worker');
    expect((deploy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Deployment target'),{target:{value:'acct'}});
    fireEvent.click(deploy);
    expect(post.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
    fireEvent.click(deploy);
    await waitFor(()=>expect(post).toHaveBeenCalledWith('/api/mcp-servers/marketplace/edge',expect.objectContaining({
        method:'POST',body:JSON.stringify({action:'deploy',provider:'acct',id:'fixture',sha256:'digest'}),
    })));
});

it('filters by type and tool name and keeps the full list behind Details', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url:string) => Response.json(url.endsWith('/edge') ? {providers:[],packages:[]} :
        {version:1,templates:[{id:'booking-for-x',name:'Booking for X',description:'Education directory',roles:['home'],version:1}],packages:[{summary:'Example',sha256:'abc',id:'demo-service',title:'Demo service',version:'1.0.0',
            tools:[{name:'campaign_performance',description:'Fetch performance metrics',effect:'read'}]}]})));
    renderMarket();
    await screen.findByText('Booking for X');
    await screen.findByText('Demo service');
    expect(screen.queryByText('campaign_performance')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Templates'}));
    expect(screen.queryByText('Demo service')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'),{target:{value:'campaign performance'}});
    fireEvent.click(screen.getByText('Clear filters'));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    fireEvent.change(screen.getByRole('searchbox'),{target:{value:'campaign_performance'}});
    expect(screen.queryByText('Booking for X')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Details for Demo service'}));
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
