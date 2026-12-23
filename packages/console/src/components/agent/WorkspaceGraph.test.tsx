import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { compileWorkspaceGraph, editWorkspaceStage, resolveWorkspaceBranch, workspaceGraph, workspaceLimits, type LoopSettings } from '@frontbase/agent/control-plane';
import { WorkspaceLoopEditor } from './WorkspaceLoopEditor';
import { flowKey, flowReplay, type TestTrace } from './workspaceTestTrace';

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

