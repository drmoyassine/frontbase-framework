import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {currentPicks,searchWorkspace} from './workspaceDiscovery';
import {visitorDisplay,visitorView} from '../../../../frontagent/src/visitor-view';
import { WORKSPACE_DEFAULT_PROMPT, suppliedView, viewComponents, checkVisualReply, visualInstructions, retryRows, resolveWorkspaceInstructions, compileVisitor, definitionFromFrontbaseVisitor } from '@frontbase/agent/control-plane';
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

// The builder palette is a large module. Load it once before the timed tests
// instead of racing the per-test limit inside one test. The load itself gets a
// wide limit: its duration follows host load, not the code under test (it once
// passed the 10 s hook default with 1.1 GiB free). Every test keeps its own limit.
let paletteNames:string[]|undefined;
beforeAll(async()=>{
    const {componentCategories}=await import('../builder/ComponentPalette');
    paletteNames=Object.values(componentCategories).flatMap(group=>group.components.map(row=>row.name));
},120_000);

it('maps only to existing builder entries',()=>{
    expect(paletteNames).toBeDefined();
    for(const name of Object.values(viewComponents))expect(paletteNames).toContain(name);
});
it.each(['Table: Field|Value;A|9;B|2','Bar chart: A|0;B|1.5'])('withholds incomplete %s',question=>{
    const view=suppliedView(question)!;
    if(!view.raw)throw Error('Expected rows');
    for(let i=0;i<view.raw.length;i++){
        expect(parseWorkspaceView(view.raw.slice(0,i),false)).toBeUndefined();
        expect(parseWorkspaceView(view.raw.slice(0,i),true)).toBeUndefined();
    }
    const ui=render(<WorkspaceView raw={view.raw} finished={false}/>);
    expect(screen.queryByText('Save view')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    ui.rerender(<WorkspaceView raw={view.raw} finished/>);
    expect(screen.getByText('Save view')).toBeTruthy();
    if(view.display.kind==='Table'){
        expect(screen.getAllByRole('columnheader')).toHaveLength(2);
        expect(screen.getByRole('table',{name:'Table'}).tabIndex).toBe(0);
    }else{
        expect(screen.getByText('A · 0')).toBeTruthy();
        expect([...ui.container.querySelectorAll('meter')].map(n=>n.value)).toEqual([0,1.5]);
    }
    ui.rerender(<WorkspaceView raw={view.raw+'\nrun()'} finished/>);
    expect(screen.queryByText('Save view')).toBeNull();
    expect(state.putLocal).not.toHaveBeenCalled();
});
it('keeps partial prose inert and rejects nonliteral or oversized specifications',()=>{
    const ui=render(<WorkspaceView raw={'root = Card("Introduction","Hello'} finished={false}/>);
    expect(screen.getByText('Hello')).toBeTruthy();
    expect(screen.queryByText('Save view')).toBeNull();
    for(const line of ['Table("A","X|x;2|3")','Table("A","X|Y;2")','Table("A","X|Y")','Table("A","X|Y;1|")',
        'Table("A","X|Y;'+('a'.repeat(81))+'|1")','Table("A","A|B|C|D|E;1|2|3|4|5")',
        'Table("A","X|Y'+';X|2'.repeat(11)+'")','Table("A",{"query":"pages.total"})',
        'BarChart("Q","A|2;a|9")','BarChart("Q","A|1e50")','BarChart("Q","A|-1")','BarChart("Q","A|NaN")',
        'BarChart("Q","A|2",Call())','BarChart("Q","A|2"); execute()','BarChart("Q","A|2")\nother = Table("X","A|B;C|D")'])
        expect(parseWorkspaceView('root = '+line,true),line).toBeUndefined();
});
it('requires an independent published visitor grant and never interprets HTML or commands',()=>{
    const q='Table: Name|Value;<img src=x>|List all pages';
    for(const grant of [undefined,false,'1',1,{}])expect(visitorView('profile',grant,q)).toBeUndefined();
    expect(visitorView(null,true,q)).toBeUndefined();
    for(const text of [raw,'Show my pages','Open saved view','How many pages can I access?'])
        expect(visitorView('profile',true,text)).toBeUndefined();
    const view=visitorView('profile',true,q);
    if(!view?.display)throw Error('Expected visitor table');
    const node=visitorDisplay(view.display,view.title);
    expect(node.querySelector('img')).toBeNull();
    expect(node.querySelector('td')?.textContent).toBe('<img src=x>');
    expect(node.textContent).toContain('List all pages');
    render(<WorkspaceView raw={view.raw} finished/>);
    expect(screen.getByText('<img src=x>')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    expect(state.run).not.toHaveBeenCalled();
});

it.each([true,false])('rechecks a search hit before focusing it, current=%s',async current=>{
    const item={category:'Saved views',localKey:'agent-view:test',name:'Packing list',description:'Saved view'};
    state.listLocal.mockResolvedValue([{key:item.localKey,value:{title:item.name,raw:'root = Table("Items","Name|Qty;Book|4")'}}]);
    vi.mocked(searchWorkspace).mockResolvedValue([item]);
    vi.mocked(currentPicks).mockResolvedValue(current?[item]:[]);
    const insert=vi.fn();
    render(<WorkspaceHistory settings={settings} loadProfile={state.load} model="nano" messages={[]}
        busy={false} semantic={false} restore={vi.fn()} insert={insert}/>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    fireEvent.change(screen.getByLabelText('Search in'),{target:{value:'Saved views'}});
    fireEvent.change(screen.getByLabelText('Search this device'),{target:{value:'Packing'}});
    fireEvent.click(screen.getByText('Search'));
    const hit=await screen.findByTitle('Open saved view');
    act(()=>{window.dispatchEvent(new Event('frontbase:offline-sync'))});
    fireEvent.click(hit);
    if(current){
        await screen.findByRole('table',{name:item.name});
        expect(document.activeElement?.textContent).toContain(item.name);
    }else{
        await screen.findByText(/changed or was deleted/);
        expect(screen.queryByRole('table')).toBeNull();
    }
    expect(state.run).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
});

it('keeps explicit guidance, ordered blocks and ordinary requests intact',()=>{
    const turn={standalone:true,hasTools:false};
    const query='Plot a bar chart of 3 cats and 5 dogs';
    const resolve=(q:string,loop:Parameters<typeof resolveWorkspaceInstructions>[1])=>
        resolveWorkspaceInstructions(WORKSPACE_DEFAULT_PROMPT,loop,q,[],turn).system;
    expect(resolve(query,{views:true})).toContain('root = BarChart(');
    expect(resolve(query,{views:true,responseGuidance:'Prefer a brief summary.'})).toContain('Prefer a brief summary.');
    expect(resolve(query,{views:true,promptOrder:['instructions','context','tools','skills','views']})).toContain(WORKSPACE_DEFAULT_PROMPT);
    expect(resolve('What about my workspace pages 3 and 5 in a table?',{views:true})).toContain(WORKSPACE_DEFAULT_PROMPT);
    expect(resolve('What is a tree?',{views:true})).toBe(resolve('What is a tree?',{views:false}));
});
it('preserves supplied row order, values and labels at each supported size',()=>{
    for(let seed=0;seed<100;seed++){
        const cells=Array.from({length:seed%10+1},(_,j)=>['Lot '+(seed*11+j),String((seed*67+j*31)%103)]);
        const body=cells.map(row=>row.join('|')).join(';');
        for(const kind of ['Table','Bar chart']){
            const view=suppliedView(kind+': '+(kind==='Table'?'Lot|Count;':'')+body);
            if(!view?.raw)throw Error('Expected rows');
            const data=parseWorkspaceView(view.raw,true)?.data;
            expect(data?.kind==='Table'?data.rows:data?.bars.map(b=>[b.label,b.value])).toEqual(cells);
            expect(suppliedView(kind+': '+body+';missing')?.error).toBeTruthy();
        }
    }
});

it('requires an enabled public binding with its own literal view grant',()=>{
    const definition=definitionFromFrontbaseVisitor({name:'Public',visitor_runtime:'browser',visitor_views:true});
    expect(compileVisitor(definition).bundle.views).toBe(true);
    definition.spec.bindings[0].enabled=false;
    expect(compileVisitor(definition).bundle.views).toBeUndefined();
    expect(compileVisitor(definitionFromFrontbaseVisitor({name:'Public',visitor_clock:true})).bundle.views).toBeUndefined();
});

it('rejects invented, reordered, truncated and relabelled model rows',()=>{
    for(let i=1;i<=100;i++){
        const question='Show a bar chart of Stock. Rose has '+i+' and Fern has '+(i+1)+'.';
        const check=checkVisualReply(visualInstructions.BarChart,question)!;
        const right='root = BarChart("Stock","Rose|'+i+';Fern|'+(i+1)+'")';
        expect(check(right)).toBe(right);
        for(const wrong of [
            right.replace('Rose','Elm'),right.replace('Fern','Rose'),
            'root = BarChart("Stock","Fern|'+i+';Rose|'+(i+1)+'")',
            'root = BarChart("Stock","Rose|'+(i+1)+';Fern|'+i+'")',
            'root = BarChart("Stock","Rose|'+i+'")',
            'root = BarChart("Title","A|1;B|2")',right+'; run()',
        ])expect(check(wrong)).toBe(retryRows);
    }
    const tab=checkVisualReply(visualInstructions.Table,'Display Stock as a table of Item and Qty. Lamp 3 and Desk 4.')!;
    const good='root = Table("Stock","Item|Qty;Lamp|3;Desk|4")';
    expect(tab(good)).toBe(good);
    expect(tab(good.replace('Qty','Price'))).toBe(retryRows);
    expect(tab('root = Table("Title","Item|Units;A|1;B|2")')).toBe(retryRows);
    expect(checkVisualReply('Custom prompt','Example')).toBeUndefined();
});

it('shares the @frontbase/ui-components catalog and projects tables without mutating values',async()=>{
    const {GENERATIVE_VIEW_COMPONENTS,sanitizeViewPreferences,projectGenerativeTable,canProjectAsBarChart}=await import('@frontbase/ui-components');
    expect(GENERATIVE_VIEW_COMPONENTS).toEqual(viewComponents);
    const headers=['Item','Count'];
    const rows=[['Beta','12'],['Alpha','3'],['Gamma','12']];
    const asc=projectGenerativeTable(headers,rows,{sortColumn:1,sortDir:'asc'});
    expect(asc.rows).toEqual([['Alpha','3'],['Beta','12'],['Gamma','12']]);
    const desc=projectGenerativeTable(headers,rows,{sortColumn:1,sortDir:'desc',filter:'a'});
    expect(desc.rows).toEqual([['Beta','12'],['Gamma','12'],['Alpha','3']]);
    expect(desc.matchedCount).toBe(3);
    expect(rows).toEqual([['Beta','12'],['Alpha','3'],['Gamma','12']]);
    expect(canProjectAsBarChart(headers,rows)?.maximum).toBe(12);
    expect(canProjectAsBarChart(['A','B','C'],[['1','2','3']])).toBeUndefined();
    expect(canProjectAsBarChart(headers,[['Dup','1'],['dup','2']])).toBeUndefined();
    for(const bad of [
        null,[],{extra:'x'},{subtitle:'ok\nline'},{subtitle:'x'.repeat(121)},
        {filter:'\u202e'},{sortColumn:-1},{sortColumn:4},{sortDir:'up'},{displayAs:'Script'},
    ])expect(sanitizeViewPreferences(bad)).toBeUndefined();
    expect(sanitizeViewPreferences({sortDir:'desc'})).toBeUndefined();
    expect(sanitizeViewPreferences({subtitle:' Quarterly '})).toEqual({subtitle:'Quarterly'});
});

it('persists and restores edited subtitle, sort, filter, and bar-chart preferences on snapshot views only',async()=>{
    const rows=new Map<string,ViewRow['value']>();
    state.listLocal.mockImplementation(async()=>Array.from(rows,([key,value])=>({key,value})));
    state.putLocal.mockImplementation(async(key,value)=>{rows.set(key,value)});
    state.removeLocal.mockImplementation(async key=>{rows.delete(key)});
    const tableRaw='root = Table("Stock","Item|Qty;Lamp|9;Desk|3;Chair|6")';
    const ui=render(<WorkspaceView raw={tableRaw} finished/>);
    fireEvent.change(screen.getByLabelText('Filter rows'),{target:{value:'a'}});
    fireEvent.click(screen.getByRole('button',{name:'Qty'}));
    expect(screen.getAllByRole('cell').map(c=>c.textContent)).toEqual(['Chair','6','Lamp','9']);
    fireEvent.click(screen.getByRole('button',{name:'Show bar chart'}));
    expect(screen.getByText('Chair · 6')).toBeTruthy();
    expect(screen.getByText('Lamp · 9')).toBeTruthy();
    fireEvent.click(screen.getByText('Save view on this device'));
    fireEvent.change(screen.getByLabelText('Subtitle (optional)'),{target:{value:'Warehouse A'}});
    fireEvent.click(screen.getByText('Save view'));
    await screen.findByText('Saved in history.');
    const [[savedKey,savedVal]]=Array.from(rows);
    expect(savedVal.prefs).toEqual({filter:'a',sortColumn:1,sortDir:'asc',displayAs:'BarChart',subtitle:'Warehouse A'});
    expect(validView(store,savedVal)).toBe(true);
    expect(validView(store,{...binding,prefs:{subtitle:'bad'}})).toBe(false);
    expect(validView(store,{...savedVal,prefs:{subtitle:'ok',extra:1}})).toBe(false);
    ui.unmount();
    // Reopen saved snapshot with persisted prefs intact
    render(<WorkspaceView raw={tableRaw} initialTitle={savedVal.title} initialPrefs={savedVal.prefs} finished canSave={false}/>);
    expect(screen.getByText('Warehouse A')).toBeTruthy();
    expect(screen.getByText('Chair · 6')).toBeTruthy();
    expect(screen.getByText('Lamp · 9')).toBeTruthy();
    expect(screen.queryByText('Desk · 3')).toBeNull();
    // Also verify History ViewActions can update subtitle cleanly
    const updated=rows.get(savedKey)!;
    await changeView(store,{row:{key:savedKey,value:updated},title:'Stock Renamed',prefs:{...updated.prefs,subtitle:'Warehouse B'}});
    expect(rows.get(savedKey)?.prefs?.subtitle).toBe('Warehouse B');
    expect(rows.get(savedKey)?.title).toBe('Stock Renamed');
});

const stockRaw='root = Table("Stock","Item|Qty;Lamp|9;Desk|3;Chair|6")';
type Prefs=NonNullable<ViewRow['value']['prefs']>;
// One saved snapshot in a device store, opened through History exactly as a
// user reaches it: Saved chats, notes and search → Saved view · Stock.
async function openSnapshot(prefs?:Prefs){
    const rows=new Map<string,ViewRow['value']>([['agent-view:s',{title:'Stock',raw:stockRaw,...(prefs?{prefs}:{}),
        scope:'one',agent:'workspace',revision:'r1'}]]);
    state.listLocal.mockImplementation(async()=>Array.from(rows,([key,value])=>({key,value})));
    state.putLocal.mockImplementation(async(key,value)=>{rows.set(key,value)});
    state.removeLocal.mockImplementation(async key=>{rows.delete(key)});
    const client=new QueryClient();
    render(<QueryClientProvider client={client}><WorkspaceHistory settings={settings} loadProfile={state.load}
        model="nano" messages={[]} busy={false} semantic={false} restore={vi.fn()} insert={vi.fn()}/></QueryClientProvider>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    fireEvent.click(await screen.findByText('Saved view · Stock'));
    return rows;
}
const cells=()=>[...screen.getAllByRole('row')].slice(1).map(row=>row.textContent);

it('reflects a subtitle saved from ViewActions in the open snapshot and does not offer to revert it',async()=>{
    const rows=await openSnapshot({subtitle:'Alpha'});
    await screen.findByText('Alpha');
    fireEvent.click(screen.getByText('Rename view'));
    fireEvent.change(screen.getByLabelText('View subtitle'),{target:{value:'Beta'}});
    fireEvent.click(screen.getByRole('button',{name:'Save changes'}));
    await screen.findByText('Beta');
    expect(screen.queryByText('Alpha')).toBeNull();
    expect(screen.queryByRole('button',{name:'Save display'})).toBeNull();
    expect(screen.queryByLabelText('View subtitle')).toBeNull();
    expect(rows.get('agent-view:s')?.prefs).toEqual({subtitle:'Beta'});
    expect(rows.get('agent-view:s')?.revision).not.toBe('r1');
    expect(rows.get('agent-view:s')?.title).toBe('Stock');
    expect(state.run).not.toHaveBeenCalled();
});

it('persists filter and sort from the open saved view through Save display',async()=>{
    const rows=await openSnapshot();
    await screen.findByRole('table',{name:'Stock'});
    expect(screen.queryByRole('button',{name:'Save display'})).toBeNull();
    fireEvent.change(screen.getByLabelText('Filter rows'),{target:{value:'a'}});
    fireEvent.click(screen.getByRole('button',{name:'Qty'}));
    expect(cells()).toEqual(['Chair6','Lamp9']);
    expect(screen.getByText('2/3 rows')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Save display'}));
    await waitFor(()=>expect(rows.get('agent-view:s')?.prefs).toEqual({filter:'a',sortColumn:1,sortDir:'asc'}));
    expect(rows.get('agent-view:s')?.revision).not.toBe('r1');
    expect(validView(store,rows.get('agent-view:s')!)).toBe(true);
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Save display'})).toBeNull());
    expect((screen.getByLabelText('Filter rows') as HTMLInputElement).value).toBe('a');
    expect(screen.getByRole('columnheader',{name:/^Qty/}).getAttribute('aria-sort')).toBe('ascending');
    expect(cells()).toEqual(['Chair6','Lamp9']);
    expect(state.putLocal).toHaveBeenCalledTimes(1);
    expect(state.run).not.toHaveBeenCalled();
});

it('saves an empty subtitle from ViewActions by removing the subtitle pref',async()=>{
    const rows=await openSnapshot({subtitle:'Alpha',filter:'x'});
    await screen.findByText('Alpha');
    fireEvent.click(screen.getByText('Rename view'));
    fireEvent.change(screen.getByLabelText('View subtitle'),{target:{value:'   '}});
    fireEvent.click(screen.getByRole('button',{name:'Save changes'}));
    await waitFor(()=>expect(rows.get('agent-view:s')?.prefs).toEqual({filter:'x'}));
    expect(validView(store,rows.get('agent-view:s')!)).toBe(true);
    await waitFor(()=>expect(screen.queryByText('Alpha')).toBeNull());
    expect(screen.queryByRole('button',{name:'Save display'})).toBeNull();
    expect(screen.getByText('0/3 rows')).toBeTruthy();
    expect(state.putLocal).toHaveBeenCalledTimes(1);
});

it('opens a saved snapshot with persisted filter, sort and subtitle from History',async()=>{
    await openSnapshot({filter:'a',sortColumn:1,sortDir:'asc',subtitle:'Warehouse A'});
    await screen.findByRole('table',{name:'Stock'});
    expect(screen.getByText('Warehouse A')).toBeTruthy();
    expect((screen.getByLabelText('Filter rows') as HTMLInputElement).value).toBe('a');
    expect(screen.getByRole('columnheader',{name:/^Qty/}).getAttribute('aria-sort')).toBe('ascending');
    expect(cells()).toEqual(['Chair6','Lamp9']);
    expect(screen.queryByText('Desk')).toBeNull();
    expect(screen.queryByRole('button',{name:'Save display'})).toBeNull();
    expect(screen.queryByText('Save view on this device')).toBeNull();
    expect(state.putLocal).not.toHaveBeenCalled();
    expect(state.run).not.toHaveBeenCalled();
});

it('labels the ViewActions commit button Save changes for a snapshot and Save title for a binding',async()=>{
    state.listLocal.mockResolvedValue([
        {key:'agent-view:s',value:{title:'Stock',raw:stockRaw,scope:'one',agent:'workspace',revision:'r1'}},
        {key:'agent-view:example',value:binding}
    ]);
    const client=new QueryClient();
    render(<QueryClientProvider client={client}><WorkspaceHistory settings={settings} loadProfile={state.load}
        model="nano" messages={[]} busy={false} semantic={false} restore={vi.fn()} insert={vi.fn()}/></QueryClientProvider>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    fireEvent.click(await screen.findByText('Saved view · Stock'));
    fireEvent.click(await screen.findByText('Rename view'));
    // The commit also saves the subtitle draft, so it is not only a title.
    expect(screen.getByLabelText('View subtitle')).toBeTruthy();
    expect(screen.getByRole('button',{name:'Save changes'})).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Save title'})).toBeNull();
    fireEvent.click(screen.getByText('Saved view · My pages'));
    await screen.findByText('17');
    expect(screen.queryByRole('button',{name:'Save changes'})).toBeNull();
    fireEvent.click(screen.getByText('Rename view'));
    expect(screen.queryByLabelText('View subtitle')).toBeNull();
    expect(screen.getByRole('button',{name:'Save title'})).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Save changes'})).toBeNull();
    expect(state.putLocal).not.toHaveBeenCalled();
});

it('rejects line and paragraph separators in preferences and in Card and Metric values',async()=>{
    const {sanitizeViewPreferences}=await import('@frontbase/ui-components');
    for(const sep of ['\u2028','\u2029'])for(const bad of [{subtitle:'a'+sep+'b'},{filter:'x'+sep+'y'}])
        expect(sanitizeViewPreferences(bad),JSON.stringify(bad)).toBeUndefined();
    expect(sanitizeViewPreferences({subtitle:'Quarterly',filter:'a b'})).toEqual({subtitle:'Quarterly',filter:'a b'});
    for(const sep of ['\u2028','\u2029','\u202e','\u0001'])for(const line of [
        'Card("A","x'+sep+'y")','Metric("Total","1'+sep+'")','Table("T","A'+sep+'B|C;1|2")','Card("A'+sep+'B","y")'])
        expect(parseWorkspaceView('root = '+line,true),line).toBeUndefined();
    expect(parseWorkspaceView('root = Card("A","plain text")',true)).toEqual({title:'A',value:'plain text',kind:'Card'});
    expect(parseWorkspaceView('root = Metric("Total","12")',true)).toEqual({title:'Total',value:'12',kind:'Metric'});
});

it('lets a Card value break lines but rejects every other control character',()=>{
    // The statement itself stays on one line; the JSON escape carries the break.
    expect(parseWorkspaceView('root = Card("Notes","First line.\\nSecond line.")',true))
        .toEqual({title:'Notes',value:'First line.\nSecond line.',kind:'Card'});
    expect(parseWorkspaceView('root = Metric("Total","12\\nunits")',true))
        .toEqual({title:'Total',value:'12\nunits',kind:'Metric'});
    for(const escape of ['\\u0007','\\r','\\t','\\u0000','\\u001f','\\u0085','\\u2028','\\u2029','\\u202e','\\u2066'])
        for(const line of ['Card("Notes","First '+escape+'Second")','Metric("Total","12'+escape+'")','Card("First\\nline'+escape+'","plain")'])
            expect(parseWorkspaceView('root = '+line,true),line).toBeUndefined();
    // A table row string never contains a break, escaped or not.
    expect(parseWorkspaceView('root = Table("T","A\\nB|C;1|2")',true)).toBeUndefined();
});
