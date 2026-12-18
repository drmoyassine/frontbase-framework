import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clockTool } from '../../../../frontagent/src/tools';
import { prepareVisitorRouter, selectVisitorTools } from '../../../../frontagent/src/visitor-tools';
import { createFrontagent } from '../../../../frontagent/src';

const { advise, loadPublic, generate, session } = vi.hoisted(() => ({
    advise: vi.fn(), loadPublic: vi.fn(), generate: vi.fn(), session: vi.fn(),
}));
vi.mock('./miniLM', () => ({ adviseWorkspaceTurn: advise }));
vi.mock('./miniLMAssets', () => ({ loadVisitorMiniLMAsset: loadPublic }));
vi.mock('./deviceRuntimeSessions', () => ({ createDeviceSession: session }));
vi.mock('./wllamaWorkspaceTurn', () => ({ generateWllamaWorkspaceTurn: generate }));
vi.mock('../../../../frontagent/src/visitor-offline', () => ({}));
vi.mock('../../../../frontagent/src/offline/records', () => ({}));

describe('published browser and standalone FrontAgent tool routing', () => {
    const { signal } = new AbortController();
    const status = vi.fn();
    beforeEach(() => { vi.resetAllMocks(); });

    const localProfileId = '08505ccb-3304-4ad4-8428-a101fd001617';
    it.each([undefined,localProfileId])('prepares both verified assets for source %s', async id => {
        await prepareVisitorRouter(signal, status, id);
        expect(loadPublic.mock.calls).toEqual([
            ['tokenizer', signal, true, expect.any(Function), id],
            ['encoder', signal, true, expect.any(Function), id],
        ]);
    });

    it('ranks only the raw visitor question and hides the clock when no tool matches', async () => {
        advise.mockResolvedValue({ ranking: [{ name: 'local_date', similarity: .228 }] });
        const messages = [{ role: 'user' as const, content: 'Saved visitor note: time\nhi' }];
        await createFrontagent().generate(messages, signal, vi.fn(), status, 'hi');
        expect(advise).toHaveBeenCalledWith('hi', [
            { name: clockTool.name, description: clockTool.description },
        ], signal, 'visitor', status, undefined, undefined);
        expect(generate).toHaveBeenCalledWith(expect.objectContaining({ tools: [], messages }));
    });

    it('uses the same local source for tool selection and generation and rejects overrides', async () => {
        vi.stubGlobal('location',{origin:'https://site.test'});
        try {
            const options={ model:'nano' as const, localProfileId };
            expect(()=>createFrontagent({...options,modelUrl:'https://elsewhere.test/file'})).toThrow(/override/);
            expect(()=>createFrontagent({...options,projectorUrl:'https://elsewhere.test/file'})).toThrow(/override/);
            const messages=[{role:'user' as const,content:'hi'}];
            await createFrontagent(options).generate(messages,signal,vi.fn(),status,'hi');
            expect(advise).toHaveBeenCalledWith('hi',expect.any(Array),signal,'visitor',status,undefined,localProfileId);
            expect(generate).toHaveBeenCalledWith(expect.objectContaining({
                url:'https://site.test/api/frontagent/visitor/'+localProfileId+'/media/lfm25-230m-q4km-v1.gguf',
                projectorUrl:undefined,
            }));
        } finally { vi.unstubAllGlobals(); }
    });

    it('respects an empty tool list and explicit standalone opt-out', async () => {
        const messages = [{ role: 'user' as const, content: 'hi' }];
        await createFrontagent({ tools: [] }).generate(messages, signal, vi.fn());
        await createFrontagent({ semantic: false }).generate(messages, signal, vi.fn());
        expect(advise).not.toHaveBeenCalled();
        expect(generate.mock.calls[0][0].tools).toEqual([]);
        expect(generate.mock.calls[1][0].tools).toEqual([clockTool]);
    });

    it('limits results to granted tools above the raw cutoff and never executes them', async () => {
        const tool = { name: 'hours', description: 'Shop hours', run: vi.fn() };
        advise.mockResolvedValue({ ranking: [
            { name: 'forbidden', similarity: .99 }, { name: 'hours', similarity: .45 },
            { name: 'local_date', similarity: .449, score: .64 },
        ] });
        expect(await selectVisitorTools('shop hours', [clockTool, tool], signal, status)).toEqual([tool]);
        expect(tool.run).not.toHaveBeenCalled();
    });

    it('offers the exact clock read only for the built-in tool', async () => {
        const query = 'What day is today?';
        expect(await selectVisitorTools(query, [clockTool], signal, status)).toEqual([clockTool]);
        expect(advise).not.toHaveBeenCalled();
        expect(await selectVisitorTools(query, [{ ...clockTool }], signal, status)).toEqual([]);
        expect(advise).toHaveBeenCalledOnce();
    });

    it.each(['What time is it?', 'Use local_date to tell me the current date and time.'])('reads a granted visitor clock once for %s',async query=>{
        const agent=createFrontagent({tools:[clockTool]});
        const user={role:'user' as const,content:'Saved visitor note: test\n'+query};
        await agent.generate([{role:'system',content:'Be brief.'},user],signal,vi.fn(),status,query);
        expect(generate.mock.calls[0][0]).toMatchObject({tools:[],system:'Be brief.'});
        expect(generate.mock.calls[0][0].messages).toHaveLength(1);
        expect(generate.mock.calls[0][0].messages[0].content).toContain('The current date and time is ');
        expect(generate.mock.calls[0][0].messages[0].content).not.toContain('Saved visitor note');
        expect(user.content).toBe('Saved visitor note: test\n'+query);
        expect(status).toHaveBeenCalledWith('Using local_date…');
        expect(advise).not.toHaveBeenCalled();
    });
    it('cannot trigger a read from a saved note or a tool name collision',async()=>{
        const fake={...clockTool,run:vi.fn()};
        advise.mockResolvedValue({ranking:[]});
        for(const tools of [[],[fake],[clockTool,fake],[clockTool]]){
            await createFrontagent({tools}).generate([{role:'user',content:'Saved visitor note: What time is it?'}],
                signal,vi.fn(),status,tools.length===1&&tools[0]===clockTool?'Hi':'What time is it?');
        }
        expect(fake.run).not.toHaveBeenCalled();
        expect(status).not.toHaveBeenCalledWith('Using local_date…');
    });
    it('fails closed when the model is unavailable and propagates cancellation', async () => {
        advise.mockRejectedValueOnce(new Error('offline'));
        expect(await selectVisitorTools('hi', [clockTool], signal, status)).toEqual([]);
        const controller = new AbortController();
        advise.mockImplementationOnce(() => controller.abort(new Error('stopped')));
        await expect(selectVisitorTools('hi', [clockTool], controller.signal, status)).rejects.toThrow('stopped');
    });
});
