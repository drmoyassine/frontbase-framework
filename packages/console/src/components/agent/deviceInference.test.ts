import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKSPACE_DEFAULT_PROMPT } from '@frontbase/agent/control-plane';
import { browserModels, miniModel, nanoModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';
import { generateOnDevice, type DeviceSession } from './deviceInference';
import { validJob, type DeviceJob } from './deviceSharedBroker';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { workspaceTurnConfig } from './workspaceInferenceTools';

vi.mock('@/hooks/useEdgeInfrastructure', () => ({ edgeInfrastructureApi: {} }));
const rank = vi.hoisted(() => vi.fn());
vi.mock('./miniLM', () => ({ adviseWorkspaceTurn: rank }));
const message = { role: 'user' as const, content: 'List the workspace pages.' };
const profile: WorkspaceAgentProfile = {
    profile: { name: 'Workspace', systemPrompt: 'Use the saved profile.', tools: ['pages_list'], skills: [] },
    defaultPrompt: 'Fallback', skills: [],
    tools: [
        { name: 'pages_list', label: 'Pages', description: 'List pages.', write: false },
        { name: 'pages_update', label: 'Edit', description: 'Change a page.', write: true },
    ],
};

afterEach(() => vi.unstubAllGlobals());

describe('Workspace Agent browser profile dispatch', () => {
    it('keeps a reviewed update separate from generated text and never records a declined write', async () => {
        const changed = vi.fn();
        const request = vi.fn(async (_url:unknown,init:RequestInit) => Response.json(
            JSON.parse(String(init.body)).review ? {token:'once'} : {result:'Updated'}));
        vi.stubGlobal('fetch',request);
        const confirm=vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
        vi.stubGlobal('confirm',confirm);
        const { reviewWorkspaceWrite }=await import('./workspaceWriteReview');
        const signal=new AbortController().signal;
        const update=()=>reviewWorkspaceWrite('pages_update',{id:'pg_382',title:'New title'},signal,'Review',changed);
        await update();
        expect(changed).not.toHaveBeenCalled();
        expect(await update()).toBe('Updated');
        expect(changed.mock.calls).toEqual([['pg_382']]);
        request.mockRejectedValueOnce(new Error('Unavailable'));
        await expect(update()).rejects.toThrow();
        expect(changed).toHaveBeenCalledTimes(1);
    });


    it('uses only the currently linked reference with a published online profile',async()=>{
        const memory={space:'jobs',preset:'record',source:'inventory',entity:'request'} as const;
        const recipient={scope:{...memory,record:'internal-5412',tenant:'_root',workspace:'_root'},
            actor:{kind:'user',issuer:'frontbase',id:'account-9'},agent:{id:'workspace',revision:'1'}};
        let revoked=false, revokeDuringGeneration=false;
        const request=vi.fn(async()=>revoked ? Response.json({}, {status:403}) :
            Response.json({recipient,fact:{kind:'fact',text:'Work item 7224'}}));
        vi.stubGlobal('fetch',request);
        const requests:string[]=[];
        const session:DeviceSession={close(){},async generate(_runtime,_messages,_context,_url,_signal,_status,send,_id,completion){
            requests.push(JSON.stringify(completion));
            if(revokeDuringGeneration) revoked=true;
            send(JSON.stringify({id:'local',model:nanoModel.model,created:1,object:'chat.completion.chunk',
                choices:[{index:0,delta:{content:'Done'},finish_reason:'stop'}]}));
        }};
        const render=vi.fn();
        const inspect=vi.fn();
        const run=(allowLinkedMemory:boolean)=>generateOnDevice(session,[{role:'user',content:'Earlier question'},
            {role:'assistant',content:'Earlier answer'},message],4096,false,new AbortController().signal,vi.fn(),render,
            'wllama',false,{...profile,allowLinkedMemory,profile:{...profile.profile!,context:{memory},
                loop:{directWhen:'first',turnBudgetMs:600000}}},nanoModel.model,true,undefined,undefined,inspect);
        await expect(run(false)).rejects.toThrow('online text');
        expect(request).not.toHaveBeenCalled();
        await run(true);
        expect(requests[0]).toContain('Work item 7224');
        expect(inspect).toHaveBeenLastCalledWith(expect.objectContaining({route:'linked',branch:true,
            mode:'direct',offered:0,calls:0,passes:1,deadline:140000}));
        expect(JSON.stringify(inspect.mock.calls)).not.toMatch(/7224|internal-|account-9/);
        expect(requests[0]).not.toMatch(/Earlier|internal-5412|account-9|inventory|pages_list/);
        request.mockImplementationOnce(async()=>Response.json({detail:'Revoked'},{status:403}));
        await expect(run(true)).rejects.toThrow('Revoked');
        expect(requests).toHaveLength(1);
        render.mockClear();
        revokeDuringGeneration=true;
        await expect(run(true)).rejects.toThrow(/unavailable/i);
        expect(requests).toHaveLength(2);
        expect(JSON.stringify(render.mock.calls)).not.toContain('Done');
    });
    it('selects only a published skill, in a read-only browser request, without leaking its receipt',async()=>{
        const recipient={scope:{tenant:'_root',workspace:'west',preset:'shared',space:'lessons',audience:'staff'},
            actor:{kind:'user',issuer:'local',id:'staff'},agent:{id:'workspace',revision:'3'}} as const;
        const onUse=vi.fn();
        const knowledge:import('@frontbase/agent/control-plane').KnowledgeDiscovery={
            destination:'browser',recipient,skills:['rent'],onUse,catalog:async()=>[{
                stamp:'fixture',matches:()=>true,authorize:async()=>true,qualifiers:[],topic:'reviewed-private',revision:9,kind:'skill',
                skillId:'rent',appliesWhen:'Student rent',
                source:{read:async()=>({kind:'fact',text:'Action: Check deposit\nWhen: Student rent'})},
            }]};
        const requests:string[]=[];
        const session:DeviceSession={close(){},async generate(_runtime,_messages,_context,_url,_signal,_status,send,_id,completion){
            requests.push(JSON.stringify(completion));
            send(JSON.stringify({id:'local',model:nanoModel.model,created:1,object:'chat.completion.chunk',
                choices:[{index:0,delta:{content:'Done'},finish_reason:'stop'}]}));
        }};
        const run=(skills:string[])=>generateOnDevice(session,[{role:'user',content:'Student rent?'}],4096,false,
            new AbortController().signal,vi.fn(),vi.fn(),'wllama',false,
            {...profile,profile:{...profile.profile!,skills},skills:[{id:'rent',name:'Rent',description:'Static content'}]},
            nanoModel.model,false,knowledge);
        await expect(run([])).rejects.toThrow('No verified guidance');
        await run(['rent']);
        expect(requests).toHaveLength(1);
        expect(requests[0]).toContain('Check deposit');
        expect(requests[0]).not.toMatch(/pages_list|reviewed-private|Static content/);
        expect(onUse).toHaveBeenCalledWith(expect.objectContaining({revision:9,topic:'reviewed-private'}));
    });

    it('passes the latest stated limit to the browser allocator only within allowed history', async () => {
        const run=async(historyTurns?:number)=>{
            let payload = '';
            const session:DeviceSession={
                close(){},
                async generate(_runtime,_messages,_context,_url,_signal,_status,send,_id,completion){
                    payload=JSON.stringify(completion);
                    send(JSON.stringify({id:'local',model:nanoModel.model,created:1,object:'chat.completion.chunk',
                        choices:[{index:0,delta:{content:'Done'},finish_reason:'stop'}]}));
                }
            };
            await generateOnDevice(session,[
                {role:'user',content:'Budget: GBP 15000.'},{role:'assistant',content:'OK.'},
                {role:'user',content:'Set the budget to GBP 24000.'},{role:'assistant',content:'Budget: GBP 90000.'},
                {role:'user',content:'What is my budget?'}
            ],4096,false,new AbortController().signal,vi.fn(),vi.fn(),'wllama',false,
                {...profile,profile:{...profile.profile!,context:{historyTurns},loop:{mode:'direct'}}},nanoModel.model,false);
            return payload;
        };
        const answer=await run();
        expect(answer).toContain('budget: GBP 24000');
        expect(answer).not.toMatch(/15000|90000/);
        expect(await run(0)).not.toMatch(/15000|24000|90000/);
    });

    it('ranks only granted skills and omits weak matches without changing a published profile', async () => {
        const skills = ['Reading','Writing','Private'].map(name=>({id:name,name,description:name+' instructions'}));
        const active:WorkspaceAgentProfile={...profile,skills,profile:{...profile.profile!,
            skills:['Reading','Writing'],loop:{mode:'direct',skillMode:'relevant'}}};
        rank.mockReset().mockResolvedValue({ranking:[{name:'Reading',similarity:0.6},{name:'Writing',similarity:0.44}]});
        let payload = '';
        const session: DeviceSession = {
            close() {},
            async generate(_runtime, _messages, _context, _url, _signal, _status, send, _id, completion) {
                payload = JSON.stringify(completion?.messages);
                send(JSON.stringify({id:'local',model:nanoModel.model,created:1,object:'chat.completion.chunk',
                    choices:[{index:0,delta:{content:'Done'},finish_reason:'stop'}]}));
            },
        };
        await generateOnDevice(session,[message],4096,false,new AbortController().signal,
            vi.fn(),vi.fn(),'wllama',false,active,nanoModel.model,true);
        expect(payload).toContain('Reading instructions');
        expect(payload).not.toMatch(/(Writing|Private) instructions/);
        expect(rank.mock.calls[0][1].map((r:{name:string})=>r.name)).toEqual(['Reading','Writing']);
        expect(active.profile?.loop?.skillMode).toBe('relevant');
    });
    it.each([false, true])('limits retrieval to published tools and falls back to a requested read on failure (%s)', async failed => {
        const names = ['pages_list', 'styles_list', 'engine_status', 'list_engines'];
        const active = { ...profile, profile: { ...profile.profile!, tools: names },
            tools: [...names.map(name => ({ name, label:name, description:name, write:false })), profile.tools[1]] };
        rank.mockReset().mockResolvedValue(failed ? undefined : {
            ranking: ['pages_list', 'list_engines', 'engine_status', 'styles_list'].map((name, i) =>
                ({name, similarity:0.9-i/10, score:0.9-i/10})),
            decision: {intent:'pages_list', confidence:0.9, support:0.9, ask:0, clarify:false, complexity:0, can:true, blocked:false}
        });
        const received: string[][] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, _messages, _context, _url, _signal, _status, write, _id, completion) {
                received.push(completion!.tools!.map(tool => tool.function.name));
                write(JSON.stringify({ id:'local', model:nanoModel.model, created:1, object:'chat.completion.chunk',
                    choices:[{ index:0, delta:{ content:'Done' }, finish_reason:'stop' }] }));
            },
        };
        const signal = new AbortController().signal;
        await generateOnDevice(session, [message], 4096, false, signal, vi.fn(), vi.fn(), 'wllama', false, active, nanoModel.model, true);
        expect(rank).toHaveBeenCalledWith(message.content, names.map(name => ({ name, description:name })), signal, 'tool', expect.any(Function), {text:message.content});
        expect(received).toEqual([failed ? ['pages_list'] : ['pages_list', 'engine_status', 'list_engines']]);
    });
    it.each([nanoModel, miniModel, visionModel])('uses only local fallback tools until a profile is saved on $id', async model => {
        const received: string[][] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, _messages, _context, _url, _signal, _status, write, _id, completion) {
                received.push(completion!.tools?.map(tool => tool.function.name) ?? []);
                write(JSON.stringify({ id:'local', model:model.model, created:1, object:'chat.completion.chunk',
                    choices:[{ index:0, delta:{ content:'Done' }, finish_reason:'stop' }] }));
            },
        };
        const unsaved = { ...profile, profile:null };
        const run = (settings: WorkspaceAgentProfile, content: string, inventory = false) =>
            generateOnDevice(session, [{ role:'user', content }], 4096, inventory, new AbortController().signal,
                vi.fn(), vi.fn(), 'wllama', false, settings, model.model, true);
        const weak = { name:'local_date', similarity:0.25, score:0.45 };
        const decision = { intent:'none', confidence:0.9, support:0.1, ask:0.8, clarify:true, complexity:1, can:false, blocked:true };
        rank.mockReset()
            .mockResolvedValueOnce({ ranking:[weak], decision })
            .mockResolvedValueOnce({ ranking:[{name:'list_engines',similarity:0.57,score:0.57}, weak], decision })
            .mockResolvedValueOnce(undefined);
        await run(unsaved, 'How are you?');
        await run(unsaved, 'Show available engines.', true);
        await run(unsaved, 'The worker is down.');
        await run({ ...profile, profile:{...profile.profile!, tools:[]} }, 'hi', true);
        expect(rank.mock.calls.map(([, tools]) => tools.map((tool: {name:string}) => tool.name)))
            .toEqual([['local_date'], ['local_date','list_engines'], ['local_date']]);
        expect(received).toEqual([[], ['list_engines'], [], []]);
    });

    it.each([nanoModel, miniModel, visionModel])('keeps a missed exact read available without bypassing the custom prompt on $id', async model => {
        const active: WorkspaceAgentProfile = {
            ...profile, profile: { ...profile.profile!, tools: ['local_date', 'pages_update'] },
            tools: [{ name: 'local_date', label: 'Clock', description: 'Current date and time.', write: false }, ...profile.tools],
        };
        const offered: string[][] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, _messages, _context, _url, _signal, _status, write, _id, completion) {
                expect(completion!.messages[0]).toEqual({ role: 'system', content: active.profile!.systemPrompt });
                offered.push(completion!.tools?.map(tool => tool.function.name) ?? []);
                write(JSON.stringify({ id: 'local', model: model.model, created: 1, object: 'chat.completion.chunk',
                    choices: [{ index: 0, delta: { content: 'Done' }, finish_reason: 'stop' }] }));
            },
        };
        const request = vi.fn();
        vi.stubGlobal('fetch', request);
        const status = vi.fn();
        const run = (content: string) => generateOnDevice(session, [{ role: 'user', content }], 8192, false,
            new AbortController().signal, status, vi.fn(), 'wllama', false, active, model.model, true);
        const weak = { ranking: [{ name: 'local_date', similarity: 0.25, score: 0.45 }] };
        rank.mockReset().mockResolvedValue(weak);
        await run('hi');
        await run('What time is it?');
        expect(status).toHaveBeenCalledWith('MiniLM ready · 0 tools offered');
        expect(status).toHaveBeenCalledWith('MiniLM ready · 1 tool offered');
        rank.mockRejectedValue(new Error('private encoder details'));
        await run('Hi');
        await run('What time is it?');
        await run('List all pages.');
        await run('Edit this page.');
        expect(offered).toEqual([[], ['local_date'], [], ['local_date'], [], []]);
        expect(status).toHaveBeenCalledWith('MiniLM unavailable · exact reads only · 0 tools offered');
        expect(status).toHaveBeenCalledWith('MiniLM unavailable · exact reads only · 1 tool offered');
        expect(JSON.stringify(status.mock.calls)).not.toContain('private encoder details');
        expect(request).not.toHaveBeenCalled();
    });

    it('applies the Qwen classifier to allowed local tools before a profile is saved', async () => {
        const offered: string[][] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, _messages, _context, _url, _signal, _status, write, _id, completion) {
                offered.push(completion!.tools?.map(tool => tool.function.name) ?? []);
                write(JSON.stringify({ id: 'local', model: qwenModel.model, created: 1, object: 'chat.completion.chunk',
                    choices: [{ index: 0, delta: { content: 'Done' }, finish_reason: 'stop' }] }));
            },
        };
        const status = vi.fn();
        const run = (semantic: boolean) => generateOnDevice(session, [{ role: 'user', content: 'Hey there!' }], 4096, false,
            new AbortController().signal, status, vi.fn(), 'wllama', false, undefined, qwenModel.model, semantic);
        rank.mockReset().mockResolvedValueOnce({
            ranking: [{ name: 'local_date', similarity: 0.12, score: 0.12 }],
            decision: { intent: 'none', can: false, confidence: 0.9, support: 0.1, complexity: 0, clarify: false, blocked: false },
        }).mockResolvedValueOnce(undefined);
        await run(true);
        await run(true);
        await run(false);
        expect(rank).toHaveBeenCalledTimes(2);
        expect(rank.mock.calls[0][1]).toEqual([{ name: 'local_date', description: expect.any(String) }]);
        expect(offered).toEqual([[], ['local_date'], ['local_date']]);
        expect(status).toHaveBeenCalledWith('MiniLM unavailable · using granted tools · 1 tool offered');
        expect(status).toHaveBeenCalledWith('MiniLM off');
    });

    it('does not inject the clock in a text-mode follow-up below the cutoff', async () => {
        const active: WorkspaceAgentProfile = {
            ...profile, profile:{ ...profile.profile!, tools:['local_date'], loop:{ toolCalling:'text' } },
            tools:[{name:'local_date', label:'Date', description:'Clock', write:false}],
        };
        rank.mockReset().mockResolvedValue({
            ranking:[{name:'local_date', similarity:0.3, score:0.5}],
            decision:{intent:'none', confidence:0.9, support:0.1, ask:0.8, clarify:true, complexity:0, can:false, blocked:true},
        });
        const session: DeviceSession = {
            close() {},
            async generate(_engine, messages, _context, _url, _signal, _status, write) {
                expect(messages[0].content).toBe(active.profile!.systemPrompt);
                expect(messages.at(-1)?.content).toBe('Thanks!');
                write('You are welcome.');
            },
        };
        const render = vi.fn();
        await generateOnDevice(session, [message, {role:'assistant', content:'Done'}, {role:'user', content:'Thanks!'}],
            4096, false, new AbortController().signal, vi.fn(), render, 'wllama', false, active, miniModel.model, true);
        expect(rank).toHaveBeenCalledOnce();
        expect(render).toHaveBeenCalledWith('You are welcome.');
    });

    it.each([nanoModel,qwenModel])('preserves authored and starter instructions on $id, including fresh Smart turns', async model => {
        const base = { ...profile.profile!, systemPrompt:WORKSPACE_DEFAULT_PROMPT, tools:[] };
        const published:WorkspaceAgentProfile = {...profile, defaultPrompt:WORKSPACE_DEFAULT_PROMPT,profile:base};
        const sent:unknown[] = [];
        const session:DeviceSession = {close(){},async generate(_engine,_messages,_context,_url,_signal,_status,write,_id,completion){
            sent.push(completion!.messages[0].content);
            write(JSON.stringify({id:'answer',model:model.model,created:1,object:'chat.completion.chunk',
                choices:[{index:0,delta:{content:'Reply'},finish_reason:'stop'}]}));
        }};
        const run = async (content:string, active=published, followup=false) => {
            const render=vi.fn();
            const history = followup ? [message,{role:'assistant' as const,content:'Done'}] : [];
            await generateOnDevice(session,[...history,{role:'user',content}],4096,false,new AbortController().signal,
                vi.fn(),render,'wllama',false,active,model.model,true);
            return render.mock.lastCall?.[0];
        };
        expect(await run('Count from 3 to 5.')).toBe('3, 4, 5');
        expect(sent).toHaveLength(0);
        await run('How are you?');
        expect(sent[0]).toBe(WORKSPACE_DEFAULT_PROMPT);
        expect(await run('Count to 4',published,true)).toBe('Reply');
        expect(sent[1]).toBe(WORKSPACE_DEFAULT_PROMPT);
        await run('Count to 4',{...published,profile:{...base,systemPrompt:'Reply in German.'}});
        expect(sent[2]).toBe('Reply in German.');
        await run('Count to 4',{...published,liveSuffix:'Current page is Settings'});
        expect(sent[3]).toContain('Current page is Settings');
        await run('Count to 4',{...published,profile:{...base,loop:{mode:'direct'}}});
        expect(sent[4]).toBe(WORKSPACE_DEFAULT_PROMPT);
        const question='The order is pending. What is its delivery time? If missing, reply UNSPECIFIED.';
        await run(question);
        expect(sent[5]).toMatch(/^You are the Frontbase Workspace Agent/);
        expect(sent[5]).toContain(WORKSPACE_DEFAULT_PROMPT);
        expect(sent[5]).not.toContain('UNSPECIFIED');
        await run(question,{...published,profile:{...base,systemPrompt:'Use our approved policy.'}});
        expect(sent[6]).toBe('Use our approved policy.');
        await run(question,published,true);
        expect(sent[7]).toBe(WORKSPACE_DEFAULT_PROMPT);
    });

    it('answers a granted exact read once before either model runs, even with one published tool', async () => {
        const request = vi.fn(async () => Response.json({ result: JSON.stringify({
            success:true, data:[{title:'Orchid Observatory'}], total:1
        }) }));
        vi.stubGlobal('fetch', request);
        const session = { close:vi.fn(), generate:vi.fn() };
        rank.mockReset();
        const render = vi.fn();
        await generateOnDevice(session, [message], 4096, false, new AbortController().signal, vi.fn(), render,
            'wllama', false, {...profile, defaultPrompt:profile.profile!.systemPrompt}, nanoModel.model, true);
        expect(request).toHaveBeenCalledOnce();
        expect(render).toHaveBeenCalledWith('Orchid Observatory');
        expect(rank).not.toHaveBeenCalled();
        expect(session.generate).not.toHaveBeenCalled();
    });

    it.each(browserModels)('offers the same granted tools for greetings, conversation and requests on $id', async model => {
        rank.mockReset();
        const offered: string[][] = [];
        const thinking: boolean[] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, _messages, _context, _url, _signal, _status, write, _id, completion) {
                offered.push(completion!.tools?.map(t => t.function.name) ?? []);
                thinking.push(!!completion?.thinking);
                write(JSON.stringify({ id:'local', model:model.model, created:1, object:'chat.completion.chunk',
                    choices:[{index:0,delta:{content:'Hello!'},finish_reason:'stop'}] }));
            }
        };
        const active = { ...profile, profile: { ...profile.profile!, tools: ['local_date', 'pages_list'] },
            tools: [{ name: 'local_date', label: 'Date', description: 'Clock', write: false }, ...profile.tools] };
        const queries = ['hi', 'Hey there!', 'Thanks!', 'Count to 10.', 'Hi, what time is it?'];
        for (const content of queries) {
            await generateOnDevice(session, [{role:'user', content}], 4096, false, new AbortController().signal,
                vi.fn(), vi.fn(), 'wllama', false, active, model.model, false);
        }
        expect(offered).toEqual(queries.map(() => ['local_date', 'pages_list']));
        expect(rank).not.toHaveBeenCalled();
        // With routing on, an ordinary greeting goes through the same policy.
        await generateOnDevice(session, [{ role: 'user', content: 'hi' }], 4096, false,
            new AbortController().signal, vi.fn(), vi.fn(), 'wllama', true, active, model.model, true);
        expect(rank).toHaveBeenCalledOnce();
        expect(thinking.at(-1)).toBe(model.id === 'qwen');
    });

    it('requires explicit approval before a proposed workspace write executes', async () => {
        const request = vi.fn(async (_url, options) => Response.json(JSON.parse(options.body).review ? {token:'review-id'} : {result:'ok'}));
        const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
        vi.stubGlobal('fetch', request);
        vi.stubGlobal('confirm', confirm);
        const active = { ...profile, profile: { ...profile.profile!, tools: ['pages_update'] } };
        const [write] = workspaceTurnConfig(active, []).available;
        const args = { id: 'page-1', title: 'Edit title' };
        const signal = new AbortController().signal;
        expect(await write.run(args, signal)).toContain('declined');
        expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Edit title'));
        expect(await write.run({ ...args, title: 'x'.repeat(2001) }, signal)).toContain('withheld');
        expect(request).toHaveBeenCalledTimes(1);
        expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({name:'pages_update',args,review:true});
        expect(await write.run(args, signal)).toBe('ok');
        expect(request).toHaveBeenCalledTimes(3);
        expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({name:'pages_update',args,approval:'review-id'});
    });
    it.each(['direct','tools','smart'] as const)('resolves %s grants and effective blocks with and without cards',async mode=>{
        for(const views of [false,true]){
            const jobs:DeviceJob[]=[];
            const session:DeviceSession={close(){},async generate(_,messages,context,url,_signal,_status,write,_id,completion){
                jobs.push({messages,context,url,completion});
                write(JSON.stringify({id:'local',model:nanoModel.model,created:1,object:'chat.completion.chunk',
                    choices:[{index:0,delta:{content:'Done'},finish_reason:'stop'}]}));
            }};
            const inspect=vi.fn();
            await generateOnDevice(session,[message],4096,false,new AbortController().signal,vi.fn(),vi.fn(),
                'wllama',false,{...profile,liveSuffix:'\n\nCurrent screen: settings',profile:{
                    ...profile.profile!,tools:['pages_update','pages_list'],loop:{
                        mode,views,toolCalling:'native',writePolicy:'deny',browserThreads:6,maxModelPasses:2,
                        promptOrder:['screen','instructions','tools','skills','views','context','response'],
                        toolGuidance:'Check the source.',responseGuidance:'Give one sentence.'
                    }
                }},nanoModel.model,false,undefined,undefined,inspect);
            const tools=mode!=='direct';
            expect(jobs).toHaveLength(1);
            const first=jobs[0].completion!;
            expect(first.tools?.map(t=>t.function.name)??[]).toEqual(tools?['pages_list']:[]);
            const content=first.messages[0].content;
            expect(content).toContain('Current screen: settings\nUse the saved profile.');
            expect(content).toContain('Give one sentence.');
            expect(String(content).includes('Check the source.')).toBe(tools);
            expect(String(content).includes('OpenUI')).toBe(views);
            expect(inspect).toHaveBeenCalledWith(expect.objectContaining({mode,offered:tools?1:0,
                blocks:['screen','instructions',...(tools?['tools']:[]),...(views?['views']:[]),'response']}));
        }
    });
    it.each(browserModels)('preserves the published tool, model and stream through the $id harness', async model => {
        const request = vi.fn(async () => Response.json({ result: 'About' }));
        vi.stubGlobal('fetch', request);
        const jobs: DeviceJob[] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, messages, context, url, _signal, _status, write, _conversationId, completion) {
                jobs.push({ messages, context, url, completion });
                const first = jobs.length === 1;
                const chunks = first ? [{ tool_calls: [{
                    index: 0, id: 'call_1', type: 'function', function: { name: 'pages_list', arguments: '{}' },
                }] }] : [{ content: 'Page ' }, { content: 'About' }];
                for (const choice of [...chunks.map(delta => ({ delta, finish_reason: null })),
                    { delta: {}, finish_reason: first ? 'tool_calls' : 'stop' }]) {
                    write(JSON.stringify({ id: 'local', model: model.model, created: 1, object: 'chat.completion.chunk',
                        choices: [{ index: 0, ...choice }] }));
                }
            },
        };
        const render = vi.fn();
        await generateOnDevice(session, [message], 4096, false, new AbortController().signal,
            vi.fn(), render, 'wllama', true, { ...profile, profile:{...profile.profile!,loop:{mode:'tools'},
                generation:{temperature:0.4,topP:0.8,maxOutputTokens:147}} }, model.model);
        expect(jobs).toHaveLength(2);
        for (const job of jobs) {
            expect(validJob(job, location.origin, 'wllama')).toBe(true);
            expect(job.url).toBe(location.origin + model.path);
            expect(job.completion?.model).toBe(model.model);
            expect(job.completion?.generation).toEqual({temperature:0.4,topP:0.8,maxOutputTokens:147});
            expect(job.completion?.thinking).toBe(model.id === 'qwen');
            expect(job.completion?.projectorUrl).toBe(model.projectorPath && location.origin + model.projectorPath);
        }
        expect(jobs[0].completion?.messages[0]).toEqual({ role: 'system', content: profile.profile!.systemPrompt });
        expect(jobs[0].completion?.tools?.map(tool => tool.function.name)).toEqual(['pages_list']);
        expect(jobs[1].completion?.messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('About') });
        expect(request).toHaveBeenCalledTimes(1);
        expect(render.mock.calls).toEqual([['Page '], ['Page About']]);
    });

    it('sends a JPEG through the shared harness only with the Vision projector attached', async () => {
        const jobs: DeviceJob[] = [];
        const session: DeviceSession = {
            close() {},
            async generate(_engine, messages, context, url, _signal, _status, write, _conversationId, completion) {
                jobs.push({ messages, context, url, completion });
                write(JSON.stringify({ id: 'local', model: visionModel.model, created: 1, object: 'chat.completion.chunk',
                    choices: [{ index: 0, delta: { content: 'Photo' }, finish_reason: 'stop' }] }));
            },
        };
        const image = { name: 'demo.jpg', dataUrl: 'data:image/jpeg;base64,/9j/AA==' };
        const input = { role: 'user' as const, content: 'Describe this image.', images: [image] };
        await generateOnDevice(session, [input], 4096, false, new AbortController().signal,
            vi.fn(), vi.fn(), 'wllama', false, profile, visionModel.model);
        expect(jobs).toHaveLength(1);
        expect(validJob(jobs[0], location.origin, 'wllama')).toBe(true);
        expect(jobs[0].completion?.projectorUrl).toBe(location.origin + visionModel.projectorPath);
        expect(jobs[0].completion?.messages.at(-1)?.content).toContainEqual({
            type: 'image', data: Uint8Array.from([255, 216, 255, 0]).buffer,
        });
    });

    it('never dispatches an unknown profile or an image to a text model', async () => {
        const session = { close: vi.fn(), generate: vi.fn() };
        const signal = new AbortController().signal;
        const image = { ...message, images: [{ name: 'demo.jpg', dataUrl: 'data:image/jpeg;base64,/9j/AA==' }] };
        for (const [model, input] of [['unknown', message], [nanoModel.model, image]] as const) {
            await expect(generateOnDevice(session, [input], 4096, false, signal, vi.fn(), vi.fn(), 'wllama',
                false, profile, model)).rejects.toThrow(/browser model/);
        }
        expect(session.generate).not.toHaveBeenCalled();
    });
});

describe('Smart calculation route in Studio',()=>{
    it.each(browserModels)('handles explicit integer requests without sending evidence to $id',async model=>{
        const render=vi.fn(), inspect=vi.fn(), session={close:vi.fn(),generate:vi.fn()};
        const settings={...profile,defaultPrompt:WORKSPACE_DEFAULT_PROMPT,profile:{...profile.profile!,
            systemPrompt:WORKSPACE_DEFAULT_PROMPT,loop:{mode:'smart' as const,calculation:'exact' as const},
            generation:{maxOutputTokens:65,topP:null,temperature:null}}};
        for(const dialogue of [undefined,{chat:'test'}]){
            await generateOnDevice(session,[{role:'user',content:'Calculate 29 times 3'}],4096,false,
                new AbortController().signal,vi.fn(),render,'wllama',false,settings,model.model,true,undefined,dialogue,inspect);
            expect(render).toHaveBeenLastCalledWith('87');
            expect(inspect).toHaveBeenLastCalledWith(expect.objectContaining({route:'calculation',passes:0,offered:0,output:0}));
        }
        expect(session.generate).not.toHaveBeenCalled();
    });
});
