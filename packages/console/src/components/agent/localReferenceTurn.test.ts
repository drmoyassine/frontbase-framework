import {beforeEach, expect, it, vi} from 'vitest';
import type {WorkspaceAgentProfile} from './workspaceAgentProfile';
import {localReferenceTurn} from './localReferenceTurn';

const {current, rank} = vi.hoisted(()=>({current:vi.fn(),rank:vi.fn()}));
vi.mock('../../../../frontagent/src/offline/client',()=>({currentWorkspaceOffline:current}));
vi.mock('./miniLM',()=>({adviseWorkspaceTurn:rank,catalogDigest:vi.fn()}));

const messages = [{role:'user' as const,content:'What are my travel plans?'}];
const settings = {profile:{context:{notes:true,savedViews:true}}} as WorkspaceAgentProfile;
const note = {text:'Travel to Cairo'};
const view = {title:'Travel costs'};
const db = {
    list: vi.fn(), get: vi.fn(),
    listLocal: vi.fn(), getLocal: vi.fn(),
};
function turn(semantic=true, signal=new AbortController().signal) {
    return localReferenceTurn(messages,settings,signal,semantic);
}
beforeEach(()=>{
    vi.resetAllMocks();
    current.mockReturnValue(db);
    db.list.mockResolvedValue([{key:'private-note-id',value:note}]);
    db.listLocal.mockResolvedValue([{key:'agent-view:private-id',value:view}]);
    db.get.mockResolvedValue(note);
    db.getLocal.mockResolvedValue(view);
    rank.mockImplementation(async (_term,keys)=>({ranking:[{name:keys[0].name,similarity:0.9}]}));
});

it('adds only current text to the latest prompt and leaves chat history untouched',async()=>{
    const result=await turn();
    expect(result[0].content).toContain(note.text);
    expect(result[0].content).toContain(view.title);
    expect(result[0].content).not.toContain('private-id');
    expect(result[0].content).not.toContain('private-note-id');
    expect(rank.mock.calls.every(call=>call[3]==='private')).toBe(true);
    expect(messages[0].content).toBe('What are my travel plans?');
});

it('keeps bounded references inside the user message, before the question when requested',async()=>{
    const profile={context:{...settings.profile?.context,referencePosition:'before',referenceLimit:1}};
    const result=await localReferenceTurn(messages,{profile} as WorkspaceAgentProfile,new AbortController().signal,true);
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('user');
    expect(result[0].content).toContain(note.text);
    expect(result[0].content).not.toContain(view.title);
    expect(result[0].content.endsWith(messages[0].content)).toBe(true);
});

it('drops a forgotten note even if the other source was still ranking',async()=>{
    db.listLocal.mockImplementation(async()=>{
        db.get.mockResolvedValue(undefined);
        return [{key:'agent-view:private-id',value:view}];
    });
    const result=await turn();
    expect(result[0].content).not.toContain(note.text);
    expect(result[0].content).toContain(view.title);
});

it.each([true,false])('discards stale text and removed views with semantic=%s',async semantic=>{
    db.get.mockResolvedValue({text:'Updated travel plans'});
    db.getLocal.mockResolvedValue(undefined);
    expect(await turn(semantic)).toBe(messages);
});

it('stops if the workspace changes during final validation',async()=>{
    db.get.mockImplementation(async()=>{ current.mockReturnValue(null); return note; });
    await expect(turn()).rejects.toThrow(/Workspace changed/);
});

it('honors cancellation during validation',async()=>{
    const controller=new AbortController();
    db.get.mockImplementation(async()=>{ controller.abort(); return note; });
    await expect(turn(true,controller.signal)).rejects.toMatchObject({name:'AbortError'});
});
