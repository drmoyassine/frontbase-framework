import React from 'react';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {MemorySettings,MemoryLoop} from './MemorySettings';
import {LinkedMemorySummary,MemoryExplorer} from './MemoryExplorer';
import {observeTestTurn,type TestTrace} from './workspaceTestTrace';

afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it('checks the published source only on open and replaces stale access on recheck',async()=>{
    const request=vi.fn()
        .mockResolvedValueOnce(Response.json({revision:'r3',text:'private note'}))
        .mockResolvedValueOnce(Response.json({history:[]}))
        .mockResolvedValueOnce(Response.json({detail:'private denial'},{status:403}))
        .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch',request);
    render(<LinkedMemorySummary preset={{preset:'record',space:'default',source:'dispatch',entity:'shipment'}} browser/>);
    expect(request).not.toHaveBeenCalled();
    const toggle=screen.getByText(/Memory explorer · linked/);
    fireEvent.click(toggle);
    expect(await screen.findByText(/verified for revision r3/)).toBeTruthy();
    expect(screen.getByText(/dispatch \/ shipment/)).toBeTruthy();
    expect(request.mock.calls[0][0]).toMatch(/linked-memory[?]check=1$/);
    expect(request.mock.calls[0][1].cache).toBe('no-store');
    expect(screen.queryByText(/private/)).toBeNull();
    fireEvent.click(toggle);
    await waitFor(()=>expect(screen.queryByText('Published source')).toBeNull());
    fireEvent.click(toggle);
    expect(await screen.findByText(/Current reference unavailable/)).toBeTruthy();
    expect(screen.queryByText(/private|revision r3/)).toBeNull();
});
it.each(['Docker','Remote'])('checks %s permission without requesting server-only evidence',async destination=>{
    const request=vi.fn().mockResolvedValueOnce(Response.json({revision:'8'})).mockResolvedValueOnce(Response.json({history:[]}));
    vi.stubGlobal('fetch',request);
    render(<LinkedMemorySummary browser={false} hosted={destination==='Docker'} preset={{preset:'record',space:'work',source:'parts',entity:'item'}}/>);
    fireEvent.click(screen.getByText(/Memory explorer · linked/));
    expect(await screen.findByText(destination+' access verified for revision 8')).toBeTruthy();
    expect(request.mock.calls[0][0]).toContain('linked-memory?check=1&destination='+destination.toLowerCase());
    expect(request.mock.calls[1][0]).toMatch(/linked-memory[?]history=1$/);
});
it('switches to record scope without carrying personal notes or hardcoding a subject',()=>{
    const onChange=vi.fn();
    const {rerender}=render(<MemorySettings context={{notes:true}} onChange={onChange}/>);
    fireEvent.change(screen.getByLabelText(/Who can use/),{target:{value:'record'}});
    const context=onChange.mock.calls[0][0];
    expect(context).toEqual({notes:false,memory:{preset:'record',space:'default',source:'',entity:''}});
    rerender(<MemorySettings context={context} onChange={onChange}/>);
    fireEvent.change(screen.getByLabelText('Data source ID'),{target:{value:'inventory'}});
    expect(onChange.mock.calls[1][0].memory.source).toBe('inventory');
    fireEvent.change(screen.getByLabelText(/Who can use/),{target:{value:'shared'}});
    expect(onChange.mock.calls[2][0].memory).toEqual({preset:'shared',space:'default',audience:''});
    expect(screen.queryByLabelText(/Allow manual notes/)).toBeNull();
    rerender(<MemorySettings context={{}} onChange={onChange}/>);
    fireEvent.click(screen.getByLabelText(/Allow manual notes/));
    expect(onChange.mock.calls[3][0].capture).toBe('off');
    rerender(<MemoryLoop context={context} onChange={onChange}/>);
    expect(screen.queryByLabelText(/Keep track/)).toBeNull();
    expect(screen.getByText(/current question and one approved reference/)).toBeTruthy();
    rerender(<MemoryLoop context={{}} onChange={onChange}/>);
    fireEvent.click(screen.getByLabelText(/Keep track/));
    expect(onChange.mock.calls[4][0]).toEqual({working:false});
});
it('shows only in-window working evidence and the user correction',async()=>{
    const messages=['Resource: old-key','Resource: current-key','Correction: Resource: latest-key'].map((content,i)=>({
        content,id:'t'+i,role:'user' as const,
    }));
    const {rerender}=render(<MemoryExplorer messages={messages} context={{historyTurns:1}}/>);
    fireEvent.click(screen.getByText('Memory explorer'));
    expect(await screen.findByText('Source · message 3')).toBeTruthy();
    expect(screen.getByText(/Earlier · message 2/).textContent).toContain('current-key');
    expect(screen.queryByText(/old-key/)).toBeNull();
    rerender(<MemoryExplorer messages={messages} context={{working:false}}/>);
    expect(screen.queryByText(/latest-key/)).toBeNull();
});
it('accepts numeric budget readings only for the measured browser turn',()=>{
    for(const path of ['Browser','Prompt only'] as const){
        const events:TestTrace[]=[];
        const trace=observeTestTurn('test','Nano',path,{profile:null,defaultPrompt:'help',tools:[],skills:[]},row=>events.push(row));
        const valid='Allocation 4096,2100,1520,3072,210,'+'10,1,10,1,10,1,10,1,10,1,10,1';
        trace.status(valid+',secret');
        trace.status(valid.replace('3072','4100'));
        trace.status('Prefix 200,300');
        expect(events.at(-1)?.allocation).toBeUndefined();
        trace.status(valid);
        trace.status('Fragment 0,1,144,1');
        trace.status('Fragment 1,2,0,0,secret');
        expect(events.at(-1)?.entries?.length).toBe(path==='Browser'?1:undefined);
        trace.status('Prefix 4100,1');
        expect(events.at(-1)?.prefix).toBeUndefined();
        trace.status('Prefix 1200,320');
        expect(events.at(-1)?.prefix).toEqual(path==='Browser'?{reused:1200,added:320}:undefined);
        expect(JSON.stringify(events)).not.toContain('secret');
    }
});
