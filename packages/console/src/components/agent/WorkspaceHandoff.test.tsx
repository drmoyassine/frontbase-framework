import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {WorkspaceTransfers} from './WorkspaceHandoff';
import type {WorkspaceRunCommand} from '@frontbase/agent/control-plane';

const send=vi.hoisted(()=>vi.fn());
vi.mock('./workspaceModels',()=>({
    modelApi:'/api/edge-workspace-models', modelRequest:send,
    sourceLabel:(s:{name:string})=>s.name,
    useSourceModels:()=>({availableModels:[],discovered:{}}),
}));
vi.mock('@/lib/offline-builder/mode',()=>({offlineBuilderActive:()=>false}));
const targets=[{source:'account:1',model:'alpha'},{source:'binding:local-edge',model:'beta'}];
const props={scope:'first',tag:'a'.repeat(64),loop:{recoveryModels:targets},sources:[],temporary:false,
    message:{id:'m1',text:'Keep private',failed:true}};
afterEach(()=>{cleanup();send.mockReset();vi.restoreAllMocks()});

it('only sends the reviewed replacement on explicit fallback, then retrieves the same result on remount',async()=>{
    const calls:WorkspaceRunCommand[]=[];
    let id:string|undefined;
    send.mockImplementation(async(_path,options)=>{
        const body=JSON.parse(options.body);
        calls.push(body);
        if(body.hybrid==='start')id=body.id;
        return {after:id??null,run:id?{id,state:'completed',attempt:2,mode:'recovery',destination:targets[1],reply:'Recovered'}:null};
    });
    const {unmount}=render(<WorkspaceTransfers {...props}/>);
    fireEvent.click(screen.getByText('Review fallback models'));
    expect(screen.queryByText('Ask a hosted model')).toBeNull();
    const button=screen.getByText('Send to approved models');
    await waitFor(()=>expect(button).toBeEnabled());
    expect(calls).toEqual([{hybrid:'status'}]);
    fireEvent.change(screen.getByLabelText('Fallback message'),{target:{value:'Approved'}});
    fireEvent.click(button);
    expect(await screen.findByText('Recovered')).toBeVisible();
    expect(calls[1]).toEqual({hybrid:'start',tag:props.tag,targets,text:'Approved',mode:'recovery',after:null,id});
    unmount();
    render(<WorkspaceTransfers {...props} message={undefined}/>);
    expect(await screen.findByText('Recovered')).toBeVisible();
    expect(calls[2]).toEqual({hybrid:'status'});
    expect(calls).toHaveLength(3);
});

it('keeps offline turns and temporary profiles out of background storage',()=>{
    const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
    const {unmount}=render(<WorkspaceTransfers {...props}/>);
    expect(screen.queryByText('Review fallback models')).toBeNull();
    unmount();
    online.mockReturnValue(true);
    render(<WorkspaceTransfers {...props} temporary/>);
    expect(screen.queryByText('Review fallback models')).toBeNull();
    expect(send).not.toHaveBeenCalled();
});

it('does not offer a fallback for a completed answer or auto-dispatch when access returns',async()=>{
    send.mockResolvedValue({after:null,run:null});
    render(<WorkspaceTransfers {...props} message={{...props.message,failed:false}}/>);
    await waitFor(()=>expect(send).toHaveBeenCalledOnce());
    expect(screen.queryByText('Review fallback models')).toBeNull();
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({hybrid:'status'});
});

it('sends only pinned Docker reviewer IDs and shows separate replies under a shared budget',async()=>{
    const reviewers=[{id:'r1',revision:1,name:'First'},{id:'r2',revision:3,name:'Second'}];
    const lookup=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json(reviewers));
    const sources=[{id:'binding:local-edge',provider:'binding',kind:'CPU' as const,model:'beta',hosted:true,name:'Docker'}];
    const loop={mode:'tools' as const,handoff:'ask' as const};
    send.mockImplementation(async(_path,options)=>{
        const cmd=JSON.parse(options.body);
        return cmd.hybrid==='status'?{after:null,run:null}:{after:cmd.id,run:{id:cmd.id,state:'completed',attempt:2,
            mode:'handoff',destination:targets[1],reviews:reviewers.map((r,i)=>({...r,reply:'Result '+i,maxOutputTokens:16}))}};
    });
    const {rerender}=render(<WorkspaceTransfers {...props} sources={sources} loop={loop} maxOutputTokens={32}/>);
    fireEvent.click(screen.getByText('Ask a hosted model'));
    fireEvent.change(screen.getByLabelText('Hosted destination'),{target:{value:'binding:local-edge'}});
    const choose=await screen.findByLabelText(/Who should answer/);
    fireEvent.change(choose,{target:{value:'r1'}});
    expect(screen.getByText('Ask reviewer in background')).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/Compare with/),{target:{value:'r2'}});
    expect(screen.queryByText('Send text')).toBeNull();
    fireEvent.change(screen.getByLabelText('Message to send'),{target:{value:'Approved'}});
    fireEvent.click(screen.getByText('Compare in background'));
    expect(await screen.findByText('Result 0')).toBeVisible();
    expect(screen.getByText('Result 1')).toBeVisible();
    const cmd=JSON.parse(send.mock.calls[1][1].body);
    expect(cmd.reviewers).toEqual([{id:'r1',revision:1},{id:'r2',revision:3}]);
    expect(cmd.text).toBe('Approved');
    expect(lookup).toHaveBeenCalledOnce();
    rerender(<WorkspaceTransfers {...props} sources={sources} loop={{...loop,mode:'direct'}}/>);
    expect(screen.queryByLabelText(/Compare with/)).toBeNull();
});
