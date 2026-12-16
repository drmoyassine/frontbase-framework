import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {WorkspaceHistory} from './WorkspaceHistory';

const {store} = vi.hoisted(()=>({store:{put:vi.fn(),list:vi.fn(),get:vi.fn(),getLocal:vi.fn(),remove:vi.fn()}}));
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
