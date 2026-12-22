import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WORKSPACE_DEFAULT_PROMPT } from '@frontbase/agent/control-plane';
import type { OfflineStore } from '../../../../frontagent/src/offline/client';
import WorkspaceView, { parseWorkspaceView } from './WorkspaceView';
import SavedPageMetric from './SavedPageMetric';
import { changeView, validView, type ViewRow } from './savedWorkspaceViews';
import { WorkspaceHistory } from './WorkspaceHistory';

vi.mock('./MemoryExplorer',()=>({MemoryExplorer:()=>null}));
vi.mock('./workspaceDiscovery',()=>({searchWorkspace:vi.fn(),currentPicks:vi.fn()}));

const state=vi.hoisted(()=>({
    scope:'one',removeLocal:vi.fn(),getLocal:vi.fn(),listLocal:vi.fn(),putLocal:vi.fn(),run:vi.fn(),load:vi.fn(),current:vi.fn(),
    list:async()=>[],pending:async()=>0,conflicts:async()=>[]
}));
vi.mock('../../../../frontagent/src/offline/client',()=>({currentWorkspaceOffline:state.current,openWorkspaceOffline:async()=>state,workspaceChange:'test-change'}));
vi.mock('./workspaceInferenceTools',()=>({workspaceTurnConfig:()=>({
    available:[{name:'pages_list',write:false,run:state.run}]
})}));
const raw='root = Metric("Accessible pages","17")';
const title='My pages';
const binding={title,binding:'pages.total',agent:'workspace',revision:'v1',scope:state.scope};
const settings={viewScope:state.scope,routingTag:'revision',profile:{systemPrompt:WORKSPACE_DEFAULT_PROMPT,tools:['pages_list'],skills:[],loop:{views:true}},
    tools:[{name:'pages_list',write:false}],skills:[]};
const result=(total:number)=>JSON.stringify({success:true,total,data:[]});
function open(){
    const client=new QueryClient();
    const ui=render(<QueryClientProvider client={client}><SavedPageMetric db={state as unknown as OfflineStore}
        viewKey="agent-view:example" revision="v1" title={title} loadProfile={state.load} tag="revision"/></QueryClientProvider>);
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
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks()});

it.each([false,true])('requires host provenance for a binding, live=%s',async live=>{
    render(<WorkspaceView raw={raw} pageMetric={live} owner={state.scope} finished/>);
    fireEvent.change(screen.getByLabelText('Title'),{target:{value:title}});
    fireEvent.click(screen.getByText('Save view'));
    await screen.findByText('Saved in history.');
    expect(state.putLocal).toHaveBeenCalledWith(expect.stringMatching(/^agent-view:/),{...(live?{binding:'pages.total'}:{raw}),title,scope:state.scope,agent:'workspace',revision:expect.any(String)});
    expect(state.run).not.toHaveBeenCalled();
});
it('blocks duplicate names and interrupted streams',async()=>{
    const ui=render(<WorkspaceView raw={raw} finished={false}/>);
    expect(screen.queryByText('Save view')).toBeNull();
    ui.rerender(<WorkspaceView raw={raw} finished/>);
    state.listLocal.mockResolvedValue([{key:'agent-view:old',value:{title:'ACCESSIBLE PAGES',raw}}]);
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

const store=state as unknown as OfflineStore;
const samples=['Atlas','A & B','Q1 / Q2','2027','Alpha   one','Ω', 'A.B', '水', 'Ｆｏｏ', 'x'.repeat(96),
    'Archive','Orders','Gallery','Surveys','Project 14','Reports','Budget','Schedule','Tickets','Activity'];

it.each(samples)('serializes create, rename, stale deletion and legacy snapshots for %s',async name=>{
    const rows=new Map<string,ViewRow['value']>();
    state.listLocal.mockImplementation(async()=>Array.from(rows,([key,value])=>({key,value})));
    state.putLocal.mockImplementation(async(key,value)=>{rows.set(key,value)});
    state.removeLocal.mockImplementation(async key=>{rows.delete(key)});
    const create=(title:string)=>changeView(store,{title,create:{binding:'pages.total'}});
    const both=await Promise.allSettled([create(name),create(' '+name.normalize('NFKC').toLowerCase().replace(/ +/g,' ')+' ')]);
    expect(both.map(x=>x.status)).toEqual(['fulfilled','rejected']);
    const [key,value]=Array.from(rows)[0];
    expect(value).toEqual({title:name,binding:'pages.total',scope:'one',agent:'workspace',revision:expect.any(String)});
    const row={key,value};
    await changeView(store,{row,title:name+' updated'});
    const updated=rows.get(key)!;
    expect(updated.title).toBe(name+' updated');
    expect(updated.revision).not.toBe(value.revision);
    await expect(changeView(store,{row,title:null})).rejects.toThrow(/changed/);
    await expect(changeView(store,{row,title:name+' stale'})).rejects.toThrow(/changed/);
    expect(rows.get(key)).toEqual(updated);
    rows.set('agent-view:old',{title:name,raw});
    const legacy={key:'agent-view:old',value:{title:name,raw}};
    await expect(changeView(store,{row:legacy,title:updated.title})).rejects.toThrow(/different/);
    await changeView(store,{row:legacy,title:name+' static'});
    expect(rows.get(legacy.key)?.raw).toBe(raw);
    expect(rows.get(legacy.key)?.binding).toBeUndefined();
    await changeView(store,{row:{key,value:updated},title:null});
    expect(rows.has(key)).toBe(false);
    await expect(changeView(store,{row:{key,value:updated},title:name})).rejects.toThrow(/deleted/);
});

it.each(samples)('rejects foreign, mixed and stale bindings without a tool read for %s',async source=>{
    for(const patch of [{scope:source},{agent:source},{raw},{query:source},{binding:source},{revision:''}]){
        expect(validView(store,{...binding,...patch})).toBe(false);
    }
    state.load.mockResolvedValue({settings:{...settings,viewScope:source}});
    open();
    await screen.findByText(/permissions/);
    expect(state.run).not.toHaveBeenCalled();
    state.getLocal.mockResolvedValue({...binding,revision:source});
    state.load.mockResolvedValue({settings});
    fireEvent.click(screen.getByText('Refresh count'));
    await screen.findByText(/permissions/);
    expect(state.run).not.toHaveBeenCalled();
    expect(state.load).toHaveBeenCalledTimes(1);
});

it.each(samples)('revalidates identity on release and retry for %s',async key=>{
    state.run.mockImplementationOnce(async()=>{
        state.getLocal.mockResolvedValue({...binding,scope:key});
        return result(93);
    });
    open();
    await screen.findByText(/permissions/);
    expect(screen.queryByText('93')).toBeNull();
    state.getLocal.mockResolvedValue(binding);
    state.run.mockRejectedValueOnce({status:409});
    fireEvent.click(screen.getByText('Refresh count'));
    await screen.findByText(/permissions/);
    expect(screen.queryByText('93')).toBeNull();
    fireEvent.click(screen.getByText('Refresh count'));
    await screen.findByText('17');
    expect(state.load).toHaveBeenCalledTimes(3);
    expect(state.run).toHaveBeenCalledTimes(3);
    for(const [args] of state.run.mock.calls)expect(args).toEqual({});
});

it('expires a displayed total, aborts a stalled retry, recovers and clears on sign-out',async()=>{
    vi.useFakeTimers();
    await act(async()=>{open()});
    expect(screen.getByText('17')).toBeTruthy();
    await act(async()=>{await vi.advanceTimersByTimeAsync(60001)});
    expect(screen.queryByText('17')).toBeNull();
    expect(screen.getByText(/expired/)).toBeTruthy();
    let deliver!:(value:string)=>void;
    state.run.mockImplementationOnce(()=>new Promise<string>(resolve=>{deliver=resolve}));
    await act(async()=>fireEvent.click(screen.getByText('Refresh count')));
    await act(async()=>{await vi.advanceTimersByTimeAsync(15001)});
    expect(state.run.mock.calls[1][1].aborted).toBe(true);
    expect(screen.getByText(/unavailable/)).toBeTruthy();
    await act(async()=>deliver(result(63)));
    expect(screen.queryByText('63')).toBeNull();
    await act(async()=>fireEvent.click(screen.getByText('Refresh count')));
    expect(screen.getByText('17')).toBeTruthy();
    act(()=>{window.dispatchEvent(new StorageEvent('storage',{key:'frontbase:cookie-signout'}))});
    expect(screen.queryByText('17')).toBeNull();
});
