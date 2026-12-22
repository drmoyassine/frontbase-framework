import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WORKSPACE_DEFAULT_PROMPT } from '@frontbase/agent/control-plane';
import type { OfflineStore } from '../../../../frontagent/src/offline/client';
import WorkspaceView, { parseWorkspaceView } from './WorkspaceView';
import SavedPageMetric from './SavedPageMetric';
import { WorkspaceHistory } from './WorkspaceHistory';

vi.mock('./MemoryExplorer',()=>({MemoryExplorer:()=>null}));
vi.mock('./workspaceDiscovery',()=>({searchWorkspace:vi.fn(),currentPicks:vi.fn()}));

const state=vi.hoisted(()=>({
    getLocal:vi.fn(),listLocal:vi.fn(),putLocal:vi.fn(),run:vi.fn(),load:vi.fn(),current:vi.fn(),
    list:async()=>[],pending:async()=>0,conflicts:async()=>[]
}));
vi.mock('../../../../frontagent/src/offline/client',()=>({currentWorkspaceOffline:state.current,openWorkspaceOffline:async()=>state,workspaceChange:'test-change'}));
vi.mock('./workspaceInferenceTools',()=>({workspaceTurnConfig:()=>({
    available:[{name:'pages_list',write:false,run:state.run}]
})}));
const raw='root = Metric("Accessible pages","17")';
const title='My pages';
const binding={title,binding:'pages.total'};
const settings={routingTag:'revision',profile:{systemPrompt:WORKSPACE_DEFAULT_PROMPT,tools:['pages_list'],skills:[],loop:{views:true}},
    tools:[{name:'pages_list',write:false}],skills:[]};
const result=(total:number)=>JSON.stringify({success:true,total,data:[]});
function open(){
    const client=new QueryClient();
    const ui=render(<QueryClientProvider client={client}><SavedPageMetric db={state as unknown as OfflineStore}
        viewKey="agent-view:example" title={title} loadProfile={state.load} tag="revision"/></QueryClientProvider>);
    return {client,...ui};
}
beforeEach(()=>{
    vi.resetAllMocks();
    state.current.mockReturnValue(state);
    state.listLocal.mockResolvedValue([]);
    state.getLocal.mockResolvedValue(binding);
    state.load.mockResolvedValue({settings});
    state.run.mockResolvedValue(result(17));
});
afterEach(()=>{cleanup();vi.restoreAllMocks()});

it.each([false,true])('requires host provenance for a binding, live=%s',async live=>{
    render(<WorkspaceView raw={raw} pageMetric={live} finished/>);
    fireEvent.change(screen.getByLabelText('Title'),{target:{value:title}});
    fireEvent.click(screen.getByText('Save view'));
    await screen.findByText('Saved in history.');
    expect(state.putLocal).toHaveBeenCalledWith(expect.stringMatching(/^agent-view:/),live?binding:{raw,title});
    expect(state.run).not.toHaveBeenCalled();
});
it('blocks duplicate names and interrupted streams',async()=>{
    const ui=render(<WorkspaceView raw={raw} finished={false}/>);
    expect(screen.queryByText('Save view')).toBeNull();
    ui.rerender(<WorkspaceView raw={raw} finished/>);
    state.listLocal.mockResolvedValue([{value:{title:'ACCESSIBLE PAGES'}}]);
    fireEvent.click(screen.getByText('Save view'));
    await screen.findByText(/Choose a different title/);
    expect(state.putLocal).not.toHaveBeenCalled();
    for(const text of [raw+'\nother = Card("a","b")',raw.slice(0,-1),'root = SQL("x","y")','root = Metric("x",run())'])
        expect(parseWorkspaceView(text,true)).toBeUndefined();
});
it('rechecks the published grant, refreshes on page changes, preserves zero and clears on denial',async()=>{
    const {client}=open();
    await screen.findByText('17');
    expect(state.run).toHaveBeenCalledWith({},expect.any(AbortSignal));
    state.run.mockResolvedValue(result(0));
    act(()=>{client.setQueryData(['pages','a'],[])});
    await screen.findByText('0');
    state.load.mockResolvedValue({settings:{...settings,tools:[]}});
    fireEvent.click(screen.getByText('Refresh count'));
    await screen.findByText(/permissions/);
    expect(screen.queryByText('0')).toBeNull();
    expect(state.run).toHaveBeenCalledTimes(2);
});
it('does not read when offline, deleted, stale or replaced with a snapshot',async()=>{
    const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
    open();
    await screen.findByText(/unavailable offline/);
    expect(state.load).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    state.getLocal.mockResolvedValueOnce(undefined);
    act(()=>{window.dispatchEvent(new Event('online'))});
    await screen.findByText(/permissions/);
    state.getLocal.mockResolvedValueOnce({raw,title});
    fireEvent.click(screen.getByText('Refresh count'));
    await screen.findByText(/permissions/);
    state.load.mockResolvedValue({settings:{...settings,routingTag:'replaced'}});
    fireEvent.click(screen.getByText('Refresh count'));
    await screen.findByText(/permissions/);
    expect(state.run).not.toHaveBeenCalled();
});
it('drops late replies after refresh or a workspace change',async()=>{
    let finish!:(value:string)=>void;
    state.run.mockImplementationOnce(()=>new Promise<string>(resolve=>{finish=resolve}));
    open();
    await waitFor(()=>expect(state.run).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('Refresh count'));
    await screen.findByText('17');
    expect(state.run.mock.calls[0][1].aborted).toBe(true);
    await act(async()=>finish(result(88)));
    expect(screen.queryByText('88')).toBeNull();
    state.run.mockImplementationOnce(async()=>{state.current.mockReturnValue(null);return result(55)});
    fireEvent.click(screen.getByText('Refresh count'));
    await waitFor(()=>expect(state.run).toHaveBeenCalledTimes(3));
    expect(screen.queryByText('55')).toBeNull();
    expect(screen.queryByText('17')).toBeNull();
});

it('only accepts bounded literal OpenUI cards and metrics',()=>{
    expect(parseWorkspaceView('root = Card("Hello","World")',true)).toEqual({title:'Hello',value:'World',kind:'Card'});
    expect(parseWorkspaceView('root = Metric("Total","123")',true)?.value).toBe('123');
    for(const text of ['root = Script("A","B")','root = Card("A",Query("B"))','root = Card("A","B")\nx = "C"',
        'root = Card("A","B", "x")','root = Metric("Broken","3', 'root = Card("A","'+'b'.repeat(5000)+'")'])
        expect(parseWorkspaceView(text,true)).toBeUndefined();
});

it('only refreshes a live binding while its saved view is open in History',async()=>{
    const client=new QueryClient();
    state.listLocal.mockResolvedValue([
        {key:'agent-view:static',value:{title:'Static',raw}},
        {key:'agent-view:example',value:binding},
        {key:'agent-view:unknown',value:{title:'Unknown',binding:'other'}}
    ]);
    state.run.mockResolvedValue(result(42));
    render(<QueryClientProvider client={client}><WorkspaceHistory settings={settings} loadProfile={state.load}
        model="nano" messages={[]} busy={false} semantic={false} restore={vi.fn()} insert={vi.fn()}/></QueryClientProvider>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    expect(screen.queryByText('Saved view · Unknown')).toBeNull();
    fireEvent.click(await screen.findByText('Saved view · Static'));
    await screen.findByText('17');
    expect(state.load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Saved view · My pages'));
    await screen.findByText('42');
    expect(screen.queryByText('17')).toBeNull();
    expect(screen.getByText('My pages')).toBeTruthy();
    fireEvent.click(screen.getByText('Saved chats, notes and search'));
    await waitFor(()=>expect(screen.queryByText('42')).toBeNull());
    act(()=>{client.setQueryData(['pages'],[])});
    expect(state.run).toHaveBeenCalledTimes(1);
});
