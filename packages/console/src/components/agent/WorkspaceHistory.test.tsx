import React from 'react';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {WorkspaceHistory} from './WorkspaceHistory';

const {store} = vi.hoisted(()=>({store:{pending:async()=>0,conflicts:async()=>[],replaceNote:vi.fn(),put:vi.fn(),list:vi.fn(),get:vi.fn(),getLocal:vi.fn(),remove:vi.fn()}}));
vi.mock('../../../../frontagent/src/offline/client',()=>({
    currentWorkspaceOffline:()=>store, openWorkspaceOffline:async()=>store,
    workspaceChange:'test:workspace-change',
}));

afterEach(()=>{cleanup();vi.resetAllMocks()});

async function searchNote() {
    let exists=true;
    const value={text:'Cairo travel plan',time:1};
    store.list.mockImplementation(async kind=>kind==='memory' && exists ? [{key:'travel',value}] : []);
    store.get.mockImplementation(async()=>exists ? value : undefined);
    store.replaceNote.mockImplementation(async (key,old,next)=>{
        if(!exists||old!==value)return false;
        if(next===null)await store.remove('memory',key);
        else await store.put('memory',key,next);
        return true;
    });
    store.remove.mockImplementation(async()=>{exists=false});
    const insert=vi.fn();
    render(<WorkspaceHistory model="local" messages={[]} semantic={false} busy={false} restore={vi.fn()} insert={insert}/>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    fireEvent.change(screen.getByLabelText('Search in'),{target:{value:'Notes'}});
    fireEvent.change(screen.getByLabelText('Search this device'),{target:{value:'Cairo'}});
    fireEvent.click(screen.getByText('Search'));
    const result=await screen.findByTitle('Insert into your message');
    return {insert,result,forgetElsewhere:()=>{exists=false}};
}

it('inserts a current note, then removes both copies from the UI on Forget',async()=>{
    const {insert,result}=await searchNote();
    fireEvent.click(result);
    await waitFor(()=>expect(insert).toHaveBeenCalledWith('Cairo travel plan'));
    fireEvent.click(screen.getByText('Forget'));
    await waitFor(()=>expect(screen.queryByText('Forget')).toBeNull());
    expect(store.remove).toHaveBeenCalledWith('memory','travel');
    expect(screen.queryByTitle('Insert into your message')).toBeNull();
    expect(insert).toHaveBeenCalledTimes(1);
});

it.each(['note','search result'])('refuses to insert a removed %s from a stale tab',async type=>{
    const {insert,result,forgetElsewhere}=await searchNote();
    forgetElsewhere();
    fireEvent.click(type==='note' ? screen.getByText('Cairo travel plan') : result);
    expect((await screen.findByRole('alert')).textContent).toContain('changed or was deleted');
    expect(insert).not.toHaveBeenCalled();
    expect(screen.queryByTitle('Insert into your message')).toBeNull();
});
it.each(['ok','failed','cancelled'] as const)('checkpoints only the request, edit and terminal answer (%s)',async outcome=>{
    store.list.mockResolvedValue([]);
    store.put.mockResolvedValue(undefined);
    const q={role:'user' as const,id:'q',content:'Case ID: AQ-7.',time:1};
    const a={role:'assistant' as const,id:'a',content:'partial',replyTo:q.id};
    const props={model:'nano',semantic:false,restore:vi.fn(),insert:vi.fn()};
    const {rerender}=render(<WorkspaceHistory {...props} busy messages={[q,a]}/>);
    await waitFor(()=>expect(store.put).toHaveBeenCalledTimes(1));
    rerender(<WorkspaceHistory {...props} busy messages={[q,{...a,content:'partial stream'}]}/>);
    const edited={...q,updatedPage:'pg_41'};
    rerender(<WorkspaceHistory {...props} busy messages={[edited,a]}/>);
    await waitFor(()=>expect(store.put).toHaveBeenCalledTimes(2));
    const final={...a,content:'end',outcome,time:5};
    rerender(<WorkspaceHistory {...props} busy={false} messages={[edited,final]}/>);
    await waitFor(()=>expect(store.list).toHaveBeenCalledTimes(4));
    expect(store.put).toHaveBeenCalledTimes(outcome==='ok'?3:2);
    expect(JSON.stringify(store.put.mock.calls)).not.toContain('partial');
    const [type,key,value]=store.put.mock.calls.at(-1)!;
    expect([type,key]).toEqual(['conversation',q.id]);
    expect(value.messages).toEqual(outcome==='ok'?[edited,final]:[edited]);
    expect(value.episodes[0]).toMatchObject({first:q.id,edits:[q.id],sources:{case:q.id},
        status:outcome==='ok'?'answered':'interrupted'});
});

it.each([true,false])('checks the latest note before saving an edit, stale %s',async stale=>{
    const {forgetElsewhere}=await searchNote();
    fireEvent.click(screen.getByText('Edit'));
    fireEvent.change(screen.getByLabelText('Memory note'),{target:{value:'Revised note'}});
    if(stale)forgetElsewhere();
    fireEvent.click(screen.getByText('Save changes'));
    if(stale){
        await screen.findByRole('alert');
        expect(store.put).not.toHaveBeenCalled();
    }else await waitFor(()=>expect(store.put).toHaveBeenCalledWith('memory','travel',expect.objectContaining({text:'Revised note'})));
});

it('keeps temporary messages out of the conversation archive',async()=>{
    store.list.mockResolvedValue([]);
    render(<WorkspaceHistory model="local" messages={[{id:'local',role:'user',content:'Temporary request'}]}
        settings={{profile:{name:'Private',systemPrompt:'Help.',tools:[],skills:[],context:{saveChats:false}},tools:[],skills:[],defaultPrompt:''}}
        semantic={false} busy={false} restore={vi.fn()} insert={vi.fn()}/>);
    await screen.findByText('Temporary chat, notes and search');
    expect(store.put).not.toHaveBeenCalled();
    expect(store.list).not.toHaveBeenCalledWith('conversation');
});

it('retains only the previous version and never reactivates it on a text restore',async()=>{
    const {usableNote,reviseNote}=await import('./personalNotes');
    const seed=reviseNote(undefined,'discarded','always',500);
    const original=reviseNote(seed,'old','1',1000);
    const corrected=reviseNote(original,'new','keep',2000);
    const expired=reviseNote(corrected,'new','0',3000);
    const restored=reviseNote(expired,expired.previous!.text,'keep',4000);
    expect(usableNote(original,1000+86400000)).toBe(false);
    expect(usableNote(corrected,2500)).toBe(true);
    expect(usableNote(restored,4000)).toBe(false);
    expect(expired.previous).toEqual({text:'old',time:1000,expiresAt:1000+86400000});
    expect(restored).toEqual({text:'old',time:4000,expiresAt:3000,
        previous:{text:'new',time:3000,expiresAt:3000}});
    expect(JSON.stringify(restored)).not.toContain('discarded');
    const reactivated=reviseNote(restored,restored.text,'always',5000);
    expect(usableNote(reactivated,5001)).toBe(true);
    expect(reactivated.previous).toEqual(restored.previous);
    expect(reviseNote(seed,seed.text,'0',6000).previous).toBeUndefined();
    expect(usableNote({text:'bad',expiresAt:'untrusted'})).toBe(false);
});
it('blocks an expired note in search and at insertion even if its old text is cached',async()=>{
    const {result,insert}=await searchNote();
    const expired={text:'Cairo travel plan',time:1,expiresAt:2};
    store.get.mockResolvedValue(expired);
    store.list.mockImplementation(async kind=>kind==='memory'?[{key:'travel',value:expired}]:[]);
    fireEvent.click(result);
    expect((await screen.findByRole('alert')).textContent).toContain('changed or was deleted');
    expect(insert).not.toHaveBeenCalled();
    expect(await screen.findByText(/Expired · excluded/)).toBeTruthy();
    fireEvent.click(screen.getByText('Search'));
    expect(await screen.findByText('No matches.')).toBeTruthy();
});
it('restores only the exact owner revision and never places prior text in an active suggestion',async()=>{
    let value:any={text:'Current',time:20,previous:{text:'Original',time:10}};
    store.list.mockImplementation(async kind=>kind==='memory'?[{key:'note',value}]:[]);
    store.replaceNote.mockImplementation(async(key,expected,next)=>{
        if(expected!==value)return false;
        value=next;return true;
    });
    render(<WorkspaceHistory model="nano" messages={[]} semantic={false} busy={false} restore={vi.fn()} insert={vi.fn()}/>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    fireEvent.click(await screen.findByText(/Active · no expiry/));
    fireEvent.click(screen.getByText('Restore previous text'));
    await waitFor(()=>expect(value.text).toBe('Original'));
    expect(value.previous.text).toBe('Current');
    fireEvent.click(await screen.findByText('Expire now'));
    expect(await screen.findByText(/Expired · excluded/)).toBeTruthy();
    expect(value.previous.text).toBe('Current');
    const deadline=value.expiresAt;
    fireEvent.click(screen.getByText('Restore previous text'));
    await waitFor(()=>expect(value.text).toBe('Current'));
    expect(value.expiresAt).toBe(deadline);
    expect((await screen.findByRole('button',{name:'Current'})).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByText('Reactivate'));
    expect(await screen.findByText(/Active · no expiry/)).toBeTruthy();
    expect(value.previous.text).toBe('Original');
    expect(value.previous.previous).toBeUndefined();
});

// This is a deterministic source-selection bank. It does not grade generation.
it.each(['inventory','dispatch','delivery'])('excludes expired and superseded notes in %s',async label=>{
    const {currentPicks,discoverReferences}=await import('./workspaceDiscovery');
    const {reviseNote}=await import('./personalNotes');
    const {currentWorkspaceOffline}=await import('../../../../frontagent/src/offline/client');
    const db=currentWorkspaceOffline()!;
    for(let i=0;i<20;i++){
        const tag=label+crypto.randomUUID().replaceAll('-','');
        const expired=reviseNote(undefined,tag+' obsolete','0',1);
        const previous=reviseNote(undefined,tag+' old','always',2);
        const value=reviseNote(previous,tag+' new','always',3);
        store.list.mockResolvedValue([{key:'expired',value:expired},{key:'approved',value},
            {key:'unrelated',value:reviseNote(undefined,'other item','always')}]);
        store.get.mockImplementation(async (_,key)=>key==='approved'?value:expired);
        const results=await discoverReferences(db,tag,['Notes'],false,new AbortController().signal);
        expect(results.map(item=>[item.localKey,item.description])).toEqual([['approved',tag+' new']]);
        // The old selection must be useless if the note expires after ranking.
        store.get.mockResolvedValue({...value,expiresAt:1});
        expect(await currentPicks(db,results)).toEqual([]);
    }
});
it('shows competing versions and permits the owner to choose only that operation',async()=>{
    let pending=true;
    const conflicts=vi.spyOn(store,'conflicts').mockImplementation(async()=>pending?
        [{kind:'memory',key:'item',op:'one',value:{text:'local revision'}},
            {kind:'record',key:'unrelated',op:'two',value:{text:'private other record'}}] as never[]:[]);
    const resolve=vi.fn(async()=>{pending=false});
    Object.assign(store,{resolve});
    store.list.mockImplementation(async kind=>kind==='memory'?[{key:'item',value:{text:'server revision',time:1}}]:[]);
    try{
        render(<WorkspaceHistory model="nano" messages={[]} semantic={false} busy={false} restore={vi.fn()} insert={vi.fn()}/>);
        fireEvent.click(await screen.findByText('Saved chats, notes and search'));
        expect(await screen.findByText('On this device · local revision')).toBeVisible();
        expect(screen.getByText('Synced · server revision')).toBeVisible();
        expect(screen.queryByText(/private other record/)).toBeNull();
        expect(screen.getByText('Edit')).toBeDisabled();
        fireEvent.click(screen.getByText('Keep synced version'));
        await waitFor(()=>expect(screen.getByText('Edit')).toBeEnabled());
        expect(resolve.mock.calls).toEqual([['one','keep-server']]);
    }finally{conflicts.mockRestore()}
});

it.each(['Tool','Skill'])('rechecks a %s grant on display and insertion without saving stale text',async kind=>{
    const profile={name:'Demo',systemPrompt:'',tools:['read_items'],skills:['guide']};
    const settings={profile,defaultPrompt:'',routingTag:'rev1',
        tools:kind==='Tool'?[{name:'read_items',label:'Read',description:'read items',write:false}]:[],
        skills:kind==='Skill'?[{id:'guide',name:'Manual',description:'read items'}]:[]};
    store.list.mockResolvedValue([]);
    const loadProfile=vi.fn().mockResolvedValueOnce({settings})
        .mockResolvedValue({settings:{...settings,profile:{...profile,tools:[],skills:[]}}});
    const insert=vi.fn();
    render(<WorkspaceHistory model="local" messages={[]} settings={settings} loadProfile={loadProfile}
        semantic={false} busy={false} restore={vi.fn()} insert={insert}/>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    fireEvent.change(screen.getByLabelText('Search this device'),{target:{value:'items'}});
    fireEvent.click(screen.getByText('Search'));
    fireEvent.click(await screen.findByTitle('Insert into your message'));
    await screen.findByText(/This item changed/);
    expect(loadProfile).toHaveBeenCalledTimes(2);
    expect(insert).not.toHaveBeenCalled();
    expect(screen.queryByTitle('Insert into your message')).toBeNull();
});

it('discards an in-flight grant check when the provider changes',async()=>{
    const settings={profile:{name:'Demo',systemPrompt:'',tools:['read_items'],skills:[]},defaultPrompt:'',
        tools:[{name:'read_items',label:'Read',description:'read items',write:false}],skills:[]};
    store.list.mockResolvedValue([]);
    let finish!:()=>void;
    const loadProfile=vi.fn(()=>new Promise<{settings:typeof settings}>(resolve=>{
        finish=()=>resolve({settings});
    }));
    const props={settings,loadProfile,semantic:false,busy:false,restore:vi.fn(),insert:vi.fn(),messages:[]};
    const panel=render(<WorkspaceHistory model="hosted" {...props}/>);
    fireEvent.click(await screen.findByText('Saved chats, notes and search'));
    fireEvent.change(screen.getByLabelText('Search this device'),{target:{value:'items'}});
    fireEvent.click(screen.getByText('Search'));
    await waitFor(()=>expect(loadProfile).toHaveBeenCalledOnce());
    panel.rerender(<WorkspaceHistory model="remote" {...props}/>);
    await act(async()=>finish());
    expect(screen.queryByTitle('Insert into your message')).toBeNull();
    expect(props.insert).not.toHaveBeenCalled();
});
