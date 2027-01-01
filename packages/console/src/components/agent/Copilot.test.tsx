import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalAgentChat } from './GlobalAgentChat';
import { CopilotButton } from './CopilotButton';
import { draftCard } from './cloudCopilot';
import { suppliedView } from '@frontbase/agent/control-plane';

vi.mock('@/lib/edition', async original => ({
    ...await original<typeof import('@/lib/edition')>(), isCloud: () => true, BASE_PATH:'/admin',
}));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

function setup() {
    vi.stubGlobal('location',new URL('/admin/pages', location.origin));
    const fetch = vi.fn(async (url:string) => {
        if(url==='/api/workspace-agent')return Response.json({sources:[],selection:null});
        throw Error('Unexpected network request '+url);
    });
    vi.stubGlobal('fetch', fetch);
    const client = new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
    const app=(scope:string) => <MemoryRouter initialEntries={['/pages']}>
        <QueryClientProvider client={client}>
            <GlobalAgentChat key={scope} deviceScope={scope}>
                <CopilotButton />
                <input aria-label="Page title"/>
            </GlobalAgentChat>
        </QueryClientProvider>
    </MemoryRouter>;
    const view = render(app('project-a'));
    const click = (name:string) => fireEvent.click(screen.getByRole('button',{name}));
    click('Toggle Agent Chat');
    return {click,fetch,switchProject:()=>view.rerender(app('project-b'))};
}

it('docks, floats, resizes and closes without remounting the project or dropping the view', async () => {
    const {click,fetch,switchProject}=setup();
    const title=screen.getByLabelText('Page title');
    fireEvent.change(title,{target:{value:'My draft'}});
    const width=screen.getByRole('separator',{name:'Copilot width'});
    fireEvent.keyDown(width,{key:'ArrowLeft'});
    expect(width).toHaveAttribute('aria-valuenow','416');
    click('Chart');
    click('Send message');
    await screen.findByRole('list',{name:'Bar chart'});
    click('Float Copilot');
    expect(screen.queryByRole('separator',{name:'Copilot width'})).toBeNull();
    click('Dock Copilot');
    fireEvent.keyDown(screen.getByLabelText('Message Copilot'),{key:'Escape'});
    expect(screen.queryByLabelText('Message Copilot')).toBeNull();
    expect(screen.getByLabelText('Page title')).toHaveValue('My draft');
    click('Toggle Agent Chat');
    await screen.findByRole('list',{name:'Bar chart'});
    switchProject();
    click('Toggle Agent Chat');
    expect(screen.queryByText(/Mon\|12/)).toBeNull();
    expect(fetch.mock.calls.every(([url])=>url==='/api/workspace-agent')).toBe(true);
});

it('asks before loading the model, never sends a draft to Support and renders tables without Nano', async () => {
    const {click,fetch}=setup();
    await screen.findByText(/On this device/);
    click('Draft card');
    click('Send message');
    expect(screen.getByRole('group',{name:'Enable browser model'})).toBeVisible();
    click('Cancel');
    click('Support');
    expect(screen.getByText('Support chat is unavailable')).toBeVisible();
    expect(screen.queryByLabelText('Message Copilot')).toBeNull();
    click('Workspace');
    const input=screen.getByLabelText('Message Copilot');
    expect(input).toHaveValue('Card: Write a short welcome for a robotics club.');
    fireEvent.change(input,{target:{value:''}});
    click('Table');
    click('Send message');
    await screen.findByRole('table',{name:'Table'});
    expect(screen.getByText('In progress')).toBeVisible();
    expect(fetch.mock.calls.every(([url])=>url==='/api/workspace-agent')).toBe(true);
});

it('checks an approved window locally even without browser registration support', async () => {
    const {click,fetch}=setup();
    fireEvent.click(screen.getByText('WebMCP'));
    expect(screen.getByText(/unavailable in this browser/)).toBeVisible();
    click('Check window');
    await screen.findByRole('table',{name:'Browser window'});
    click('Dismiss check');
    expect(screen.queryByText('Browser window')).toBeNull();
    expect(fetch.mock.calls.every(([url])=>url==='/api/workspace-agent')).toBe(true);
});


it('renders supplied views separately and never interprets draft text as another component',()=>{
    expect(suppliedView('Table: A|B; missing')?.error).toMatch(/^Supply headers/);
    const text='Hello")\nroot = Metric("other","20")';
    expect(draftCard(text)).toBe('root = Card("Draft",'+JSON.stringify(text.replace('\n',' '))+')');
});
