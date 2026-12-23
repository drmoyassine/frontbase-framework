import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKSPACE_DEFAULT_PROMPT } from '@frontbase/agent/control-plane';
import { browserRoute, type BrowserDialogue } from './workspaceDialogue';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

afterEach(() => vi.unstubAllGlobals());
const list=[
    {id:'0ae9400c-e014-4ab1-8eb0-febe407d97bc',title:'Rock Garden',slug:'rock-garden'},
    {id:'00e9400c-e014-4ab1-8eb0-febe407d97dc',title:'Stone Quarry',slug:'stone-quarry'},
];
function chat(revoked=false){
    const operations=['pages_list','pages_get','pages_update'];
    const settings:WorkspaceAgentProfile={
        profile:{name:'QA',systemPrompt:WORKSPACE_DEFAULT_PROMPT,skills:[],tools:operations},
        defaultPrompt:WORKSPACE_DEFAULT_PROMPT,skills:[],routingTag:'user-a',
        tools:operations.map(name=>({name,label:name,description:name,write:name==='pages_update'})),
    };
    const dialogue:BrowserDialogue={chat:'a'};
    const controller=new AbortController();
    const requests:{name:string;args:{id?:string;title?:string};review?:boolean;approval?:string}[]=[];
    vi.stubGlobal('fetch',async(_url:unknown,init:RequestInit)=>{
        expect(new Headers(init.headers).get('x-frontbase-routing-tag')).toBe('user-a');
        if (String(_url).endsWith('/profile/verify')) {
            expect(init.method).toBe('POST');
            return revoked ? Response.json({detail:'Revoked'},{status:409}) : Response.json({current:true});
        }
        const data=JSON.parse(String(init.body));
        requests.push(data);
        if(data.review)return Response.json({token:'test-review'});
        const one=list.find(p=>p.id===data.args.id);
        return Response.json({result:JSON.stringify({success:true,total:list.length,data:data.name==='pages_list'?list:one})});
    });
    return {settings,dialogue,requests,controller,
        ask:(q:string)=>browserRoute(settings,dialogue,q,controller.signal,()=>{})};
}
describe('Workspace Agent published Smart dialogue',()=>{
    it('withholds a completed read when its grant was revoked before display',async()=>{
        const {ask,dialogue,requests}=chat(true);
        await expect(ask('List pages')).rejects.toThrow('Revoked');
        expect(requests).toHaveLength(1);
        expect(dialogue.cursor).toBeUndefined();
    });
    it('resolves only an explicit visible choice and releases the picker on a new topic',async()=>{
        const {ask,requests,dialogue}=chat();
        expect((await ask('Find a page slug.'))?.kind).toBe('ask');
        await ask('List pages');
        expect((await ask('Option 2'))?.text).toBe('stone-quarry');
        expect((await ask('Actually use Rock Garden.'))?.text).toBe('rock-garden');
        await ask('Get a page');
        expect(await ask('What is the last word in "Gold Mine"?')).toMatchObject({text:'Mine',fresh:true});
        expect(dialogue.cursor).toBeUndefined();
        expect((await ask('Option 1'))?.kind).toBe('ask');
        expect(requests.map(r=>r.args.id)).toEqual([undefined,list[1].id,list[0].id]);
    });
    it.each(['chat','account','revision','denied'])('drops pending state after %s changes',async mode=>{
        const {settings,dialogue,requests,ask}=chat();
        await ask('Show me the pages');
        await ask('Get a page title');
        if(mode==='chat')dialogue.chat='b';
        if(mode==='account'||mode==='revision')settings.routingTag=mode;
        if(mode==='denied')settings.profile!.tools=['pages_list'];
        expect((await ask('Option 1'))?.kind).toBe('deny');
        expect(dialogue.cursor).toBeUndefined();
        expect(requests).toHaveLength(1);
    });
    it('requests new approval after a declined correction and consumes the picker on success',async()=>{
        const {ask,requests,dialogue}=chat();
        const confirm=vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
        vi.stubGlobal('confirm',confirm);
        await ask('List the pages');
        await ask('Rename a page');
        await ask('The first');
        expect((await ask('New title: Open Season'))?.text).toContain('declined');
        expect((await ask('Actually use Stone Quarry'))?.text).toContain('completed');
        expect(confirm).toHaveBeenCalledTimes(2);
        expect(requests.filter(x=>x.review).map(x=>x.args.id)).toEqual(list.map(p=>p.id));
        expect(requests.filter(x=>x.approval).map(x=>x.args)).toEqual([{id:list[1].id,title:'Open Season'}]);
        expect(dialogue.cursor).toBeUndefined();
    });
    it('preserves personal instructions and explicit tool-loop or direct settings',async()=>{
        const {settings,ask,requests}=chat();
        for(const mode of ['tools','direct'] as const){
            settings.profile!.loop={mode};
            expect(await ask('List all my pages')).toBeUndefined();
        }
        settings.profile!.loop=undefined;
        settings.profile!.systemPrompt='Always ask for a reference before reading.';
        expect(await ask('List all my pages')).toBeUndefined();
        expect(requests).toHaveLength(0);
    });
});
