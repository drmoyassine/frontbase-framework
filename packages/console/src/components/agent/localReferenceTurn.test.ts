import {beforeEach, expect, it, vi} from 'vitest';
import type {WorkspaceAgentProfile} from './workspaceAgentProfile';
import { nanoModel } from '@frontbase/agent/browser-models';
import type { DeviceSession } from './deviceInference';
vi.mock('@/hooks/useEdgeInfrastructure',()=>({edgeInfrastructureApi:{}}));
import {searchWorkspace} from './workspaceDiscovery';
import {localReferenceTurn} from './localReferenceTurn';

const {current, rank, pages} = vi.hoisted(()=>({current:vi.fn(),rank:vi.fn(),pages:vi.fn()}));
vi.mock('@/lib/offline-builder/drafts',()=>({preparedPages:pages}));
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
    rank.mockImplementation(async (_term,keys)=>({ranking:keys.map((k:{name:string})=>({name:k.name,similarity:0.9}))}));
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

it('uses the best current result across sources even when the first source has many matches',async()=>{
    const config={profile:{context:{notes:true,savedViews:true,pages:true,referenceLimit:1}}} as WorkspaceAgentProfile;
    pages.mockResolvedValue([{id:'secret-page-id',title:'Travel schedule',slug:'schedule'}]);
    db.list.mockResolvedValue(Array.from({length:75},(_,i)=>({key:String(i),value:note})));
    rank.mockImplementation(async (_term,keys)=>({ranking:keys.map(({name}:{name:string})=>({
        name,similarity:name.startsWith('Travel schedule')?0.95:0.63,
    }))}));
    const result=await localReferenceTurn(messages,config,new AbortController().signal,true);
    expect(result[0].content).toContain('Travel schedule');
    expect(result[0].content).not.toMatch(/private-id|secret-page-id|Travel to Cairo|Travel costs/);
    expect(rank).toHaveBeenCalledOnce();
    expect(rank.mock.calls[0][1]).toHaveLength(26);
    expect(rank.mock.calls[0][3]).toBe('private');
});

it('rechecks changed page metadata and keeps a valid view when pages are unavailable',async()=>{
    const config={profile:{context:{pages:true,savedViews:true}}} as WorkspaceAgentProfile;
    pages.mockResolvedValueOnce([{id:'1',title:'Travel schedule',slug:'original'}])
        .mockResolvedValueOnce([{id:'1',title:'Travel schedule',slug:'renamed'}])
        .mockRejectedValue(Error('Not prepared'));
    for(const semantic of [true,false]){
        const result=await localReferenceTurn(messages,config,new AbortController().signal,semantic);
        expect(result[0].content).not.toContain('Travel schedule');
        expect(result[0].content).toContain('Travel costs');
    }
});

it('keeps the prefix stable and withholds granted tools only while a private excerpt is present',async()=>{
    const {generateOnDevice}=await import('./deviceInference');
    const active:WorkspaceAgentProfile={
        profile:{name:'Workspace',systemPrompt:'Same instructions.',tools:['pages_list'],skills:[],
            context:{notes:true},loop:{mode:'tools'}},
        defaultPrompt:'Fallback',skills:[],
        tools:[{name:'pages_list',label:'Pages',description:'List pages.',write:false}],
    };
    const payloads:{messages:{role:string;content:string}[];tools?:unknown[]}[]=[];
    const session:DeviceSession={
        close(){},
        async generate(_runtime,_messages,_context,_url,_signal,_status,send,_id,completion){
            payloads.push(JSON.parse(JSON.stringify(completion)));
            send(JSON.stringify({id:'local',model:nanoModel.model,created:1,object:'chat.completion.chunk',
                choices:[{index:0,delta:{content:'Done'},finish_reason:'stop'}]}));
        },
    };
    const run=()=>generateOnDevice(session,messages,4096,false,new AbortController().signal,
        vi.fn(),vi.fn(),'wllama',false,active,nanoModel.model,true);
    await run();
    db.get.mockResolvedValue(undefined);
    await run();
    expect(payloads[0].messages[0]).toEqual(payloads[1].messages[0]);
    expect(payloads[0].messages.at(-1)?.content).toContain(note.text);
    expect(payloads[0].tools??[]).toHaveLength(0);
    expect(payloads[1].tools).toHaveLength(1);
    expect(payloads[1].messages.at(-1)?.content).toBe(messages[0].content);
    expect(active.profile?.tools).toEqual(['pages_list']);
});

it('respects Direct, denied writes, skill opt-outs and changed grants in manual discovery',async()=>{
    const tools=['list','write','hidden'].map(name=>({name,label:name,description:'page',write:name==='write'}));
    const skills=['edit','admin'].map(id=>({id,name:id,description:'page'}));
    const profile={name:'Test',systemPrompt:'Test',tools:['list','write'],skills:['edit']};
    const search=async (loop:NonNullable<WorkspaceAgentProfile['profile']>['loop'])=>
        (await searchWorkspace(db as unknown as Parameters<typeof searchWorkspace>[0],'page','Tools and skills',false,{
            profile:{...profile,loop},tools,skills,defaultPrompt:'Test',
        })).map(row=>row.name);
    expect(await search({mode:'direct',skillMode:'off'})).toEqual([]);
    expect(await search({writePolicy:'deny'})).toEqual(['list','edit']);
    profile.tools=[];
    expect(await search({writePolicy:'deny'})).toEqual(['edit']);
    expect(rank).not.toHaveBeenCalled();
});
