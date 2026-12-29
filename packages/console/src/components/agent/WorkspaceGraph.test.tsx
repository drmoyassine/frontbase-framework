import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { compileWorkspaceGraph, editWorkspaceStage, graphPolicyError, resolveWorkspaceBranch, workspaceGraph, workspaceLimits, type LoopSettings } from '@frontbase/agent/control-plane';
import { ContextAllocationSettings } from './ContextAllocationSettings';
import { WorkspaceLoopEditor } from './WorkspaceLoopEditor';
import { flowKey, flowReplay, type TestTrace } from './workspaceTestTrace';

// One hosted source with one discovered model, so the lazy destination picker can add a target without a network.
vi.mock('./workspaceModels',()=>({
    sourceLabel:(s:{name:string})=>s.name,
    useModelCatalog:()=>({catalog:{isError:false},queryKey:[],scope:'scope',preferred:null,
        sources:[{id:'binding:local-edge',provider:'binding',name:'Local edge',kind:'LLM Provider'}]}),
    useSourceModels:(active?:{model?:string})=>({availableModels:active?active.model?[active.model]:['beta']:[],discovered:{isError:false}}),
}));

afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('preserves controls and takes the same branches for simple and visual edits',()=>{
    for(const mode of ['direct','smart','tools'] as const){
        for(const directWhen of ['first','image','followup','never'] as const){
            const loop={mode,directWhen,maxToolSteps:2,readFailure:'explain' as const};
            const graph=workspaceGraph(loop);
            const saved=compileWorkspaceGraph(JSON.parse(JSON.stringify(graph)),loop);
            expect(saved).toEqual(loop);
            expect(graph.edges.some(e=>e.source==='action')).toBe(mode!=='direct');
            for(const [condition,messages] of [
                ['first',[{role:'user'}]],['followup',[{role:'user'},{role:'assistant'},{role:'user'}]],
                ['image',[{role:'user',images:['img']}]],
            ] as const){
                const branch=resolveWorkspaceBranch(saved,JSON.parse(JSON.stringify(messages)));
                const direct=condition===directWhen || mode==='direct' || (condition==='image' && directWhen==='first');
                expect(workspaceLimits(branch).calls).toBe(direct?0:2);
            }
        }
    }
});

it('rejects illegal cycles, duplicate steps, disconnected checks, invalid fields and limits',()=>{
    for(const damage of [
        (g:ReturnType<typeof workspaceGraph>)=>g.edges.push({source:'trigger',target:'action',when:'skip'}),
        (g:ReturnType<typeof workspaceGraph>)=>g.edges.pop(),
        (g:ReturnType<typeof workspaceGraph>)=>{g.edges[0].target='trigger';},
        (g:ReturnType<typeof workspaceGraph>)=>{g.nodes[0]=g.nodes[1];},
    ]){
        const graph=workspaceGraph();damage(graph);
        expect(()=>compileWorkspaceGraph(graph)).toThrow();
    }
    expect(()=>editWorkspaceStage({},'context',{writePolicy:'review'})).toThrow();
    expect(()=>editWorkspaceStage({},'trigger',{turnBudgetMs:-1})).toThrow();
    expect(()=>editWorkspaceStage({},'action',{maxToolSteps:0})).toThrow();
    expect(()=>editWorkspaceStage({},'inference',{maxModelPasses:0})).toThrow();
    // The graph gate rejects exactly the tool-call modes the server rejects.
    expect(()=>editWorkspaceStage({},'inference',{toolCalling:'javascript' as never})).toThrow();
    expect(()=>editWorkspaceStage({},'inference',{toolCalling:123 as never})).toThrow();
    expect(graphPolicyError({toolCalling:'javascript' as never})).toBe('Choose automatic, native or text tool calls.');
    for(const toolCalling of ['auto','native','text'] as const)expect(graphPolicyError({toolCalling})).toBe('');
});

const trace:TestTrace={message:'private',model:'private',prompt:'private',path:'Browser',outcome:'complete',
    steps:[{step:'context',title:'private',ms:0},{step:'model',title:'private',ms:7},
        {step:'tool',title:'private',ms:33},{step:'model',title:'private',ms:37},{step:'reply',title:'Turn finished',ms:55}],
    passes:[{started:7,elapsed:25,tokens:'5 in · 7 out'},{started:37}]};

it('keeps only measured usage and safe event metadata',()=>{
    const replay=flowReplay(trace,flowKey({}));
    expect(JSON.stringify(replay)).not.toContain('private');
    expect(replay.events.map(e=>e.stage)).toEqual(['trigger','inference','action','inference','reply']);
    expect(replay.events[1]).toMatchObject({elapsed:25,usage:'5 in · 7 out'});
    expect(replay.events[3].usage).toBeUndefined();
});

it('round trips the same draft, scrubs replay and hides it after policy changes',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    const replay=flowReplay(trace,flowKey({}));
    function Harness(){
        const [loop,set]=useState<LoopSettings>({});
        return <WorkspaceLoopEditor loop={loop} toolCount={2} updateLoop={patch=>set({...loop,...patch})}
            replay={replay} openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    const change=(name:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{}, {timeout:4000});
    change(/Replay test events/,'1');
    expect(screen.getByText(/5 in · 7 out/,{selector:'output'})).toBeTruthy();
    change(/Skip tools when/,'followup');
    expect(screen.queryByLabelText('Replay test events')).toBeNull();
    change(/Edit step/,'action');
    fireEvent.click(screen.getByLabelText('Read only'));
    fireEvent.click(screen.getByText('Steps'));
    expect((screen.getByLabelText(/Skip tools when/) as HTMLSelectElement).value).toBe('followup');
    change(/Skip tools when/,'image');
    fireEvent.click(screen.getByText('Visual loop'));
    expect((await screen.findByLabelText(/Skip tools when/) as HTMLSelectElement).value).toBe('image');
    change(/Edit step/,'action');
    expect((screen.getByLabelText('Read only') as HTMLInputElement).checked).toBe(true);
});

it('opens context allocation inside the current loop without navigating to model settings',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    const openSettings=vi.fn();
    render(<div data-studio-loop>
        <ContextAllocationSettings onChange={vi.fn()}/>
        <WorkspaceLoopEditor loop={{}} toolCount={1} updateLoop={vi.fn()} openTools={vi.fn()} openSettings={openSettings}/>
    </div>);
    fireEvent.click(screen.getByText('Visual loop'));
    fireEvent.change(await screen.findByLabelText('Edit step',{}, {timeout:12000}),{target:{value:'context'}});
    fireEvent.click(screen.getByRole('button',{name:'Context allocation'}));
    expect(screen.getByText('Context allocation · Smart')).toHaveFocus();
    expect(screen.getByLabelText('Allocation mode')).toBeVisible();
    expect(openSettings).not.toHaveBeenCalled();
});

it('reconciles action and reply stage controls with Steps and labels missing inference usage',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    const replay=flowReplay(trace,flowKey({}));
    function Harness(){
        const [loop,set]=useState<LoopSettings>({});
        return <WorkspaceLoopEditor loop={loop} toolCount={2} updateLoop={patch=>set({...loop,...patch})}
            replay={replay} openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    const change=(name:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{}, {timeout:4000});
    change(/Replay test events/,'3');
    expect(screen.getByText(/usage unavailable/i,{selector:'output'})).toBeTruthy();
    change(/Edit step/,'action');
    change(/Extra attempts for unavailable reads/,'2');
    fireEvent.click(screen.getByLabelText(/Run independent reads together/));
    change(/Edit step/,'reply');
    fireEvent.click(screen.getByLabelText(/Offer a hosted second opinion/));
    fireEvent.click(screen.getByText('Steps'));
    fireEvent.click(screen.getByRole('button',{name:/Run tool/}));
    expect((screen.getByLabelText(/Extra attempts for unavailable reads/) as HTMLSelectElement).value).toBe('2');
    expect((screen.getByLabelText(/Run independent reads together/) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:/Reply or clarify/}));
    expect((screen.getByLabelText(/Offer a hosted second opinion/) as HTMLInputElement).checked).toBe(true);
});

it('round-trips all 7 canonical stages and invalidates flowKey on every policy edit',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    const full:LoopSettings={
        mode:'smart',directWhen:'followup',calculation:'exact',
        skillMode:'relevant',reusePrefix:false,
        maxModelPasses:4,thinking:'adaptive',toolCalling:'native',
        maxToolSteps:3,writePolicy:'deny',readRetries:2,readFailure:'explain',parallelReads:true,
        turnBudgetMs:15000,views:true,handoff:'ask',
        fallbackModels:[{source:'binding:local-edge',model:'qwen3.5-0.8b'}],
        recoveryModels:[{source:'binding:local-edge',model:'qwen3.5-0.8b'}],
    };
    const graph=workspaceGraph(full);
    expect(compileWorkspaceGraph(JSON.parse(JSON.stringify(graph)),full)).toEqual(full);
    const baseKey=flowKey(full);
    for(const diff of [
        {calculation:'model'},{toolCalling:'text'},{readFailure:'error'},
        {fallbackModels:[]},{recoveryModels:[]},
    ] as Partial<LoopSettings>[]){
        expect(flowKey({...full,...diff})).not.toBe(baseKey);
    }
    let latest:LoopSettings={mode:'smart',maxToolSteps:2};
    function Harness(){
        const [loop,set]=useState<LoopSettings>(latest);
        return <WorkspaceLoopEditor loop={loop} toolCount={2} updateLoop={patch=>{latest={...loop,...patch};set(latest);}}
            openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    const change=(name:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{},{timeout:4000});
    change(/Edit step/,'trigger');
    change(/Stage deadline/,'12000');
    change(/Edit step/,'choice');
    change(/Stage calculations/,'exact');
    change(/Edit step/,'context');
    fireEvent.click(screen.getByLabelText(/Reuse prompt prefix/));
    change(/Edit step/,'inference');
    change(/Stage model passes/,'5');
    change(/Stage tool mode/,'text');
    change(/Edit step/,'action');
    change(/Stage tool call limit/,'4');
    change(/If a read is still unavailable/,'explain');
    expect(latest).toMatchObject({
        turnBudgetMs:12000,calculation:'exact',reusePrefix:false,
        maxModelPasses:5,toolCalling:'text',maxToolSteps:4,readFailure:'explain',
    });
    // Switch to Steps and confirm identical compiled loop values
    fireEvent.click(screen.getByText('Steps'));
    expect((screen.getByDisplayValue('12000') as HTMLInputElement).value).toBe('12000');
    expect((screen.getByDisplayValue('5') as HTMLInputElement).value).toBe('5');
    expect((screen.getByDisplayValue('4') as HTMLInputElement).value).toBe('4');
    fireEvent.click(screen.getByRole('button',{name:/Run tool/}));
    expect((screen.getByLabelText(/If a read is still unavailable/) as HTMLSelectElement).value).toBe('explain');
});

it('keeps setup in sync across both editors when the draft has no tools',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    function Harness(){
        const [loop,set]=useState<LoopSettings>({mode:'smart'});
        return <WorkspaceLoopEditor loop={loop} toolCount={0} updateLoop={patch=>set({...loop,...patch})}
            openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{},{timeout:4000});
    fireEvent.change(screen.getByLabelText(/Edit step/),{target:{value:'choice'}});
    expect(screen.getByLabelText('Route mode')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Skip tools when/),{target:{value:'image'}});
    fireEvent.click(screen.getByText('Steps'));
    expect((screen.getByLabelText(/Skip tools when/) as HTMLSelectElement).value).toBe('image');
});

it('selects a node on Enter and hands focus to its controls',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    function Harness(){
        const [loop,set]=useState<LoopSettings>({mode:'smart',maxToolSteps:2});
        return <WorkspaceLoopEditor loop={loop} toolCount={2} updateLoop={patch=>set({...loop,...patch})}
            openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{},{timeout:4000});
    const step=()=> (screen.getByLabelText('Edit step') as HTMLSelectElement).value;
    expect(step()).toBe('choice');
    // Connectors are not tab stops (jsdom renders no connectors, so this pins the prop rather than proving it here).
    expect(document.querySelectorAll('.react-flow__edge[tabindex]')).toHaveLength(0);
    expect(document.querySelectorAll('.react-flow__node[tabindex]')).toHaveLength(7);
    fireEvent.keyDown(screen.getByLabelText('Check & run'),{key:'Enter'});
    expect(step()).toBe('action');
    expect(document.activeElement).toBe(screen.getByRole('button',{name:'Available tools'}));
    fireEvent.keyDown(screen.getByLabelText('Reply'),{key:' '});
    expect(step()).toBe('reply');
    expect(document.activeElement).toBe(screen.getByLabelText('Allow visual replies'));
    // A pointer click still selects the node without moving focus into the panel.
    fireEvent.pointerDown(screen.getByLabelText('Model'));
    fireEvent.click(screen.getByLabelText('Model'));
    expect(step()).toBe('inference');
    expect(document.activeElement).toBe(document.body);
});

it('round-trips route mode, skills, reasoning, views and fallback targets between Visual loop and Steps',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    let latest:LoopSettings={mode:'smart',maxToolSteps:2};
    function Harness(){
        const [loop,set]=useState<LoopSettings>(latest);
        return <WorkspaceLoopEditor loop={loop} toolCount={2} updateLoop={patch=>{latest={...loop,...patch};set(latest);}}
            openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    const change=(name:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{},{timeout:4000});
    change(/Edit step/,'choice');
    change(/Route mode/,'tools');
    change(/Edit step/,'retrieval');
    change(/Skills/,'relevant');
    change(/Edit step/,'inference');
    change(/Browser Qwen reasoning/,'off');
    change(/Edit step/,'reply');
    fireEvent.click(screen.getByLabelText('Allow visual replies'));
    fireEvent.click(screen.getByLabelText(/Offer a hosted second opinion/));
    fireEvent.change(await screen.findByLabelText('Fallback provider'),{target:{value:'binding:local-edge'}});
    fireEvent.change(await screen.findByLabelText('Second opinion model'),{target:{value:'beta'}});
    fireEvent.click(screen.getByText('Add model'));
    expect(latest).toMatchObject({mode:'tools',skillMode:'relevant',thinking:'off',views:true,handoff:'ask',
        fallbackModels:[{source:'binding:local-edge',model:'beta'}]});
    // The same draft read back through the Steps controls.
    fireEvent.click(screen.getByText('Steps'));
    expect(screen.getByLabelText('Tool loop')).toBeChecked();
    fireEvent.click(screen.getByRole('button',{name:/Receive message/}));
    expect(screen.getByLabelText('Skill instructions')).toHaveValue('relevant');
    fireEvent.click(screen.getByRole('button',{name:/Model decides/}));
    expect(screen.getByLabelText('Browser Qwen reasoning')).toHaveValue('off');
    fireEvent.click(screen.getByRole('button',{name:/Reply or clarify/}));
    expect(screen.getByLabelText(/Offer a hosted second opinion/)).toBeChecked();
    expect(await screen.findByText('1. Local edge · beta')).toBeVisible();
});

it('shows the limit error and keeps the previous value when a visual stage limit is out of range',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    function Harness(){
        const [loop,set]=useState<LoopSettings>({mode:'smart',maxToolSteps:3});
        return <WorkspaceLoopEditor loop={loop} toolCount={2} updateLoop={patch=>set({...loop,...patch})}
            openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    const change=(name:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{},{timeout:4000});
    change(/Edit step/,'action');
    const limit=screen.getByLabelText(/Stage tool call limit/) as HTMLInputElement;
    change(/Stage tool call limit/,'50');
    expect(screen.getByRole('alert')).toHaveTextContent('Tool calls per turn');
    expect(limit.value).toBe('3');
    change(/Stage tool call limit/,'4');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(limit.value).toBe('4');
});

it('blocks a visual stage edit while an unrelated draft field is invalid and shows the draft error up front',async()=>{
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    let latest:LoopSettings={mode:'smart',browserThreads:20};
    function Harness(){
        const [loop,set]=useState<LoopSettings>(latest);
        return <WorkspaceLoopEditor loop={loop} toolCount={2} updateLoop={patch=>{latest={...loop,...patch};set(latest);}}
            openTools={vi.fn()} openSettings={vi.fn()}/>;
    }
    render(<Harness/>);
    const change=(name:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
    fireEvent.click(screen.getByText('Visual loop'));
    await screen.findByLabelText('Edit step',{},{timeout:4000});
    // The draft problem is visible before any stage edit.
    expect(screen.getByText(/Fix the loop settings first/)).toHaveTextContent('CPU threads');
    change(/Edit step/,'choice');
    change(/Route mode/,'tools');
    expect(latest.mode).toBe('smart');
    const alerts=screen.getAllByRole('alert').map(a=>a.textContent);
    expect(alerts).toHaveLength(3);
    expect(alerts[0]).toContain('Fix the loop settings first: Choose between 1 and 12 CPU threads.');
    expect(alerts[1]).toBe('Choose between 1 and 12 CPU threads.');
    // Steps stores the edit and leaves the draft error to block the save.
    fireEvent.click(screen.getByText('Steps'));
    fireEvent.click(screen.getByLabelText('Tool loop'));
    expect(latest).toMatchObject({mode:'tools',browserThreads:20});
});
