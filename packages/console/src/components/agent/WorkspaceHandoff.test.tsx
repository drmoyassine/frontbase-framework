import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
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

it('resumes only after a second click with the exact same approved message and ID',async()=>{
    const sent:WorkspaceRunCommand[]=[];
    send.mockImplementation(async(_path,options)=>{
        const cmd=JSON.parse(options.body);
        sent.push(cmd);
        return cmd.hybrid==='status'?{after:null,run:null}:{after:cmd.id,run:{id:cmd.id,
            mode:'recovery',state:cmd.resume?'completed':'interrupted',attempt:1,destination:targets[0],
            resumable:!cmd.resume,reply:cmd.resume?'Resumed':undefined}};
    });
    render(<WorkspaceTransfers {...props}/>);
    fireEvent.click(screen.getByText('Review fallback models'));
    const button=screen.getByText('Send to approved models');
    await waitFor(()=>expect(button).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Fallback message'),{target:{value:'Original approval'}});
    fireEvent.click(button);
    const confirm=await screen.findByText('Resume approved request');
    expect(sent).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Fallback message'),{target:{value:'Different'}});
    fireEvent.click(confirm);
    expect(await screen.findByText('Resumed')).toBeVisible();
    expect(sent[2]).toMatchObject({hybrid:'start',resume:true,text:'Original approval'});
    if(sent[1].hybrid==='start')expect(sent[2]).toEqual({...sent[1],after:sent[1].id,resume:true});
});

it('requires an explicit choice for transferring a reply',async()=>{
    vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json([]));
    send.mockResolvedValue({after:null,run:null});
    const sources=[{id:'binding:local-edge',provider:'binding',kind:'CPU' as const,model:'beta',hosted:true,name:'Docker'}];
    render(<WorkspaceTransfers {...props} sources={sources} loop={{handoff:'ask'}}/>);
    fireEvent.click(screen.getByText('Ask a hosted model'));
    fireEvent.change(screen.getByLabelText('Hosted destination'),{target:{value:'binding:local-edge'}});
    await waitFor(()=>expect(screen.getByText('Run in background')).toBeEnabled());
    fireEvent.click(screen.getByLabelText(/Let the destination/));
    fireEvent.click(screen.getByText('Hand off reply'));
    await waitFor(()=>expect(send).toHaveBeenCalledTimes(2));
    expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({transfer:true,targets:[targets[1]]});
});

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

it('sends one assigned field per reviewer only when asked, and hides a reply that failed its check',async()=>{
    const reviewers=[{id:'r1',revision:1,name:'First'},{id:'r2',revision:3,name:'Second'}];
    vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json(reviewers));
    const sources=[{id:'binding:local-edge',provider:'binding',kind:'CPU' as const,model:'beta',hosted:true,name:'Docker'}];
    const loop={mode:'tools' as const,handoff:'ask' as const};
    let stored:any=null;
    const started:any[]=[];
    send.mockImplementation(async(_path,options)=>{
        const cmd=JSON.parse(options.body);
        if(cmd.hybrid==='status')return {after:stored?.id??null,run:stored};
        started.push(cmd);
        stored={id:cmd.id,state:cmd.fields?'unverified':'completed',attempt:2,mode:'handoff',destination:targets[1]};
        return {after:cmd.id,run:stored};
    });
    render(<WorkspaceTransfers {...props} sources={sources} loop={loop} maxOutputTokens={32}/>);
    fireEvent.click(screen.getByText('Ask a hosted model'));
    fireEvent.change(screen.getByLabelText('Hosted destination'),{target:{value:'binding:local-edge'}});
    fireEvent.change(await screen.findByLabelText(/Who should answer/),{target:{value:'r1'}});
    fireEvent.change(screen.getByLabelText(/Compare with/),{target:{value:'r2'}});
    fireEvent.change(screen.getByLabelText('Message to send'),{target:{value:'Service: Red\nRegion: Blue'}});
    const compare=()=>screen.getByText('Compare in background');
    const check=screen.getByLabelText(/Require an exact field value in this run/) as HTMLInputElement;
    expect(check.checked).toBe(false);
    expect(screen.queryByText(/Field for reviewer/)).toBeNull();
    expect(screen.queryByText(/except for each one/)).toBeNull();
    expect(compare()).toBeEnabled();
    fireEvent.click(check);
    expect(compare()).toBeDisabled();
    expect(screen.getByText(/Choose a field for each reviewer, or turn off/)).toBeVisible();
    expect(screen.getByText(/except for each one’s field question/)).toBeVisible();
    fireEvent.change(screen.getByLabelText(/Field for reviewer 1/),{target:{value:'Service'}});
    expect(compare()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Field for reviewer 2/),{target:{value:'Region'}});
    expect(screen.getByText(/Repeat the line that begins with "Service/)).toBeVisible();
    expect(screen.getByText(/Repeat the line that begins with "Region/)).toBeVisible();
    // A label the message no longer contains withdraws the checked run.
    fireEvent.change(screen.getByLabelText('Message to send'),{target:{value:'Service: Red\nZone: Blue'}});
    expect(compare()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Message to send'),{target:{value:'Service: Red\nRegion: Blue'}});
    expect(compare()).toBeEnabled();
    expect(started).toHaveLength(0);
    fireEvent.click(compare());
    await screen.findByText(/didn’t match its assigned field/);
    expect(started[0]).toMatchObject({hybrid:'start',mode:'handoff',text:'Service: Red\nRegion: Blue',
        fields:['Service','Region'],reviewers:[{id:'r1',revision:1},{id:'r2',revision:3}]});
    expect(screen.getByText(/No answer was saved/)).toBeVisible();
    // Unchecked runs are unchanged: no fields key leaves the browser.
    fireEvent.click(screen.getByLabelText(/Require an exact field value in this run/));
    expect(screen.queryByText(/Field for reviewer/)).toBeNull();
    fireEvent.click(compare());
    await screen.findByText(/Background reply · completed/);
    expect(Object.hasOwn(started.at(-1),'fields')).toBe(false);
    expect(started.at(-1).reviewers).toEqual([{id:'r1',revision:1},{id:'r2',revision:3}]);
    // With one reviewer the streamed button is offered only while no check is asked.
    // A field chosen earlier for the second reviewer no longer exists in the text.
    fireEvent.change(screen.getByLabelText('Message to send'),{target:{value:'Service: Red\nZone: Blue'}});
    fireEvent.change(screen.getByLabelText(/Who should answer/),{target:{value:'r2'}});
    expect(screen.getByText('Send text')).toBeEnabled();
    fireEvent.click(screen.getByLabelText(/Require an exact field value in this run/));
    expect(screen.queryByText('Send text')).toBeNull();
    expect(screen.getByText('Ask reviewer in background')).toBeDisabled();
    expect(screen.getByText(/Choose a field for each reviewer, or turn off/)).toBeVisible();
});

it('requires separate approval for a bounded Docker schedule and manages it after the chat closes',async()=>{
    vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json([{id:'a',name:'A',revision:2},{id:'b',name:'B',revision:1}]));
    const sources=[{id:'binding:local-edge',provider:'binding',kind:'CPU' as const,model:'beta',hosted:true,schedules:true,name:'Docker'}];
    const loop={mode:'tools' as const,handoff:'ask' as const};
    const log:any[]=[];
    let schedule:any=null;
    send.mockImplementation(async(_path,options)=>{
        const cmd=JSON.parse(options.body);
        if(cmd.hybrid==='status')return {after:null,run:null};
        if(cmd.action!=='status')log.push(cmd);
        if(cmd.action==='approve')schedule={...cmd.plan,used:0,maxOutput:32,next:cmd.plan.first,expires:cmd.plan.first+900000,
            reviews:[],events:[],version:'1',state:'ready'};
        if(cmd.action==='pause')schedule={...schedule,version:'2',state:'paused'};
        if(cmd.action==='cancel')schedule={...schedule,version:'3',state:'cancelled'};
        return {after:schedule?.version??null,schedule};
    });
    const {unmount}=render(<WorkspaceTransfers {...props} sources={sources} loop={loop} maxOutputTokens={32}/>);
    fireEvent.click(screen.getByText('Ask a hosted model'));
    fireEvent.change(screen.getByLabelText('Hosted destination'),{target:{value:'binding:local-edge'}});
    fireEvent.change(await screen.findByLabelText(/Who should answer/),{target:{value:'a'}});
    fireEvent.change(screen.getByLabelText(/Compare with/),{target:{value:'b'}});
    fireEvent.change(screen.getByLabelText('Message to send'),{target:{value:'Service: Red\nRegion: Blue'}});
    fireEvent.click(await screen.findByText('Schedule this review'));
    const approve=screen.getByText('Save message and schedule');
    expect(approve).toBeDisabled();
    const date=new Date(Date.now()+7200000);
    fireEvent.change(screen.getByLabelText(/First run/),{target:{value:new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)}});
    fireEvent.change(screen.getByLabelText(/Run limit/),{target:{value:'3'}});
    fireEvent.change(screen.getByLabelText(/After both replies/),{target:{value:'pause-on-difference'}});
    expect(screen.getByText(/Up to 6 calls and 96 output tokens/)).toBeVisible();
    fireEvent.click(screen.getByLabelText('Require an exact field value on every run'));
    expect(approve).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Field for reviewer 1/),{target:{value:'Service'}});
    fireEvent.change(screen.getByLabelText(/Field for reviewer 2/),{target:{value:'Region'}});
    expect(screen.getByText(/Repeat the line that begins with "Service/)).toBeVisible();
    expect(log).toHaveLength(0);
    fireEvent.click(approve);
    fireEvent.click(await screen.findByText(/Scheduled review · ready/));
    expect(log[0].plan).toMatchObject({text:'Service: Red\nRegion: Blue',fields:['Service','Region'],model:'beta',limit:3,policy:'pause-on-difference',
        reviewers:[{id:'a',revision:2},{id:'b',revision:1}]});
    fireEvent.click(screen.getByText('Pause'));
    await screen.findByText(/Scheduled review · paused/);
    unmount();
    render(<WorkspaceTransfers {...props} message={undefined} sources={sources} loop={loop}/>);
    fireEvent.click(await screen.findByText(/Scheduled review · paused/));
    fireEvent.click(screen.getByText('Cancel schedule'));
    await screen.findByText(/Scheduled review · cancelled/);
    expect(log.slice(1)).toEqual([{hybrid:'schedule',action:'pause',version:'1'},{hybrid:'schedule',action:'cancel',version:'2'}]);
});

it('shows deterministic comparison and budget diagnostics for paired completed reviews and schedules',async()=>{
    const sources=[{id:'binding:local-edge',provider:'binding',kind:'CPU' as const,model:'beta',hosted:true,schedules:true,name:'Docker'}];
    const loop={mode:'tools' as const,handoff:'ask' as const};
    send.mockImplementation(async(_path,options)=>{
        const cmd=JSON.parse(options.body);
        if(cmd.hybrid==='status')return {after:'1',run:{id:'r',state:'completed',attempt:2,mode:'handoff',destination:targets[1],
            reviews:[{id:'r1',revision:1,name:'First',maxOutputTokens:16,reply:'Alpha'},{id:'r2',revision:2,name:'Second',maxOutputTokens:16,reply:'Beta'}]}};
        return {after:'2',schedule:{version:'2',state:'completed',used:1,limit:2,policy:'finish-on-agreement',model:'beta',maxOutput:32,
            timeZone:'UTC',next:Date.now()+900000,expires:Date.now()+1200000,events:[{at:Date.now(),event:'matched · completed'}],
            reviews:[{id:'r1',revision:1,name:'First',maxOutputTokens:16,reply:' Same '},{id:'r2',revision:2,name:'Second',maxOutputTokens:16,reply:'Same'}]}};
    });
    render(<WorkspaceTransfers {...props} message={undefined} sources={sources} loop={loop}/>);
    expect(await screen.findByText('Comparison · Replies differ · 5 chars / 4 chars')).toBeVisible();
    fireEvent.click(await screen.findByText(/Scheduled review · completed/));
    expect(screen.getByText('Comparison · Exact match · 4 chars / 4 chars')).toBeVisible();
    expect(screen.getAllByText('Up to 16 tokens').length).toBeGreaterThanOrEqual(4);
});

it('warns that an exact match does not establish truth on completed results',async()=>{
    const sources=[{id:'binding:local-edge',provider:'binding',kind:'CPU' as const,model:'beta',hosted:true,schedules:true,name:'Docker'}];
    const loop={mode:'tools' as const,handoff:'ask' as const};
    const runReplies=['Alpha','Beta'];
    send.mockImplementation(async(_path,options)=>{
        const cmd=JSON.parse(options.body);
        if(cmd.hybrid==='status')return {after:'1',run:{id:'r',state:'completed',attempt:2,mode:'handoff',destination:targets[1],
            reviews:[{id:'r1',revision:1,name:'First',maxOutputTokens:16,reply:runReplies[0]},{id:'r2',revision:2,name:'Second',maxOutputTokens:16,reply:runReplies[1]}]}};
        return {after:'2',schedule:{version:'2',state:'completed',used:1,limit:2,policy:'fixed',model:'beta',maxOutput:32,
            timeZone:'UTC',next:Date.now()+900000,expires:Date.now()+1200000,events:[{at:Date.now(),event:'matched · completed'}],
            reviews:[{id:'r1',revision:1,name:'First',maxOutputTokens:16,reply:' Same '},{id:'r2',revision:2,name:'Second',maxOutputTokens:16,reply:'Same'}]}};
    });
    const {rerender}=render(<WorkspaceTransfers {...props} message={undefined} sources={sources} loop={loop}/>);
    expect(await screen.findByText('Comparison · Replies differ · 5 chars / 4 chars')).toBeVisible();
    // A differing pair carries no warning, even beside a matching schedule.
    const panel=()=>screen.getByText('Background reply · completed').closest('div')!;
    expect(within(panel()).queryByText('Matching answers can still be wrong.')).toBeNull();
    fireEvent.click(await screen.findByText(/Scheduled review · completed/));
    expect(screen.getByText('Comparison · Exact match · 4 chars / 4 chars')).toBeVisible();
    expect(screen.getAllByText('Matching answers can still be wrong.').length).toBe(1);
    runReplies[0]='Same';runReplies[1]='Same';
    rerender(<WorkspaceTransfers {...props} message={undefined} sources={sources} loop={loop} tag={'b'.repeat(64)}/>);
    await waitFor(()=>expect(within(panel()).getByText('Matching answers can still be wrong.')).toBeVisible());
    expect(within(panel()).getByText('Comparison · Exact match · 4 chars / 4 chars')).toBeVisible();
});
