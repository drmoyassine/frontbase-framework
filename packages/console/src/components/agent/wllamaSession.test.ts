import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WllamaSession } from './wllamaSession';
import { deviceModelPath } from './deviceSharedBroker';
import { miniModel, nanoModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';

const backend = vi.hoisted(() => ({
    load: vi.fn(), loadFiles: vi.fn(), cached: vi.fn(), complete: vi.fn(), exit: vi.fn(), threads: vi.fn(), info: vi.fn(), save: vi.fn(), restore: vi.fn(),
}));
vi.mock('./modelStorage', async importOriginal => ({
    ...await importOriginal<typeof import('./modelStorage')>(),
    modelStorage: async () => ({}), needsCompatibilityRuntime: () => false,
}));
vi.mock('../../../wllama/index.mjs', () => ({
    Wllama: class {
        setCompat = vi.fn();
        loadModel = backend.loadFiles;
        modelManager = { getModelOrDownload: backend.cached };
        loadModelFromUrl = backend.load; createChatCompletion = backend.complete; exit = backend.exit;
        getNumThreads = backend.threads; getLoadedContextInfo = backend.info;
        saveSlotState = backend.save; restoreSlotState = backend.restore;
    },
}));
const messages = [{ role: 'user' as const, content: 'what day is today?' }];
const options = () => ({ url: '/model.gguf', context: 4096, messages, signal: new AbortController().signal });
const timings = { prompt_n: 17, prompt_ms: 600, predicted_n: 3, predicted_ms: 200, cache_n: 0 };
const workspace = () => ({ ...options(), url: location.origin + deviceModelPath });
function reportHits(...counts: (number | undefined)[]) {
    for (const cache_n of counts) backend.complete.mockImplementationOnce(async ({ onData }) => {
        onData({ choices: [{ delta: { content: 'Q' } }], timings: cache_n === undefined ? undefined : { ...timings, cache_n } });
    });
}

describe('wllama chat session', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubGlobal('crossOriginIsolated', true);
        vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
        backend.threads.mockReturnValue(6);
        backend.save.mockResolvedValue(new Uint8Array([15, 6]));
        backend.restore.mockResolvedValue(12);
        backend.info.mockReturnValue({ n_ctx: 4096, n_batch: 32, n_ubatch: 32 });
        backend.complete.mockImplementation(async ({ onData }) => {
            onData({ choices: [{ delta: { content: 'A' } }] });
            onData({ choices: [{ delta: { content: 'B' } }], timings });
        });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('stops an explicit decision at a newline without truncating the next chat',async()=>{
        const session=new WllamaSession();
        for(const singleLine of [true,undefined]){
            await session.run({...options(),completion:{messages,...(singleLine && {singleLine})}});
        }
        expect(backend.complete.mock.calls.map(([request])=>request.stop)).toEqual([['\n'],undefined]);
        await session.close();
    });
    it('limits Nano to one line for exact field reads and keeps actual conditions intact', async () => {
        const session=new WllamaSession();
        for(const text of ['pending: inventory','budget: GBP 10000\ncondition: housing included']) {
            await session.run({...options(),url:location.origin+nanoModel.path,completion:{
                messages,tuning:{stopSequences:['END']},contextLimits:{fragments:[
                    {section:'working',text,fieldRead:true,required:true}
                ]}
            }});
        }
        expect(backend.complete.mock.calls.map(([request])=>request.stop)).toEqual([['END','\n'],['END']]);
        await session.close();
    });
    it('sends numeric fragment costs and prefix counts only during an inspected turn',async()=>{
        const session=new WllamaSession();
        reportHits(0,12);
        for(const inspectContext of [false,true]){
            const status=vi.fn();
            await session.run({...workspace(),status,completion:{messages,inspectContext,
                contextLimits:{fragments:[{section:'working',text:'Secret reference',required:true}]}}});
            const report=status.mock.calls.map(([value])=>value).filter(value=>/^(Prefix|Allocation|Fragment) /.test(value));
            if(!inspectContext)expect(report).toEqual([]);
            else{
                expect(report[0]).toMatch(/^Allocation [0-9,]+$/);
                expect(report[1]).toMatch(/^Fragment 0,2,[0-9]+,1$/);
                expect(report[2]).toBe('Prefix 12,17');
            }
        }
        await session.close();
    });
    it('applies browser-only sampling and thread limits without reusing a disabled prefix', async () => {
        const session=new WllamaSession();
        const tuning={browserThreads:3,browserTopK:8,browserMinP:0.15,reusePrefix:false,stopSequences:['END'],browserRepetitionPenalty:1.1};
        const entry={...workspace(),completion:{messages,tuning,generation:{temperature:0.4,topP:0.8,maxOutputTokens:147}}};
        await session.run(entry);
        await session.run(entry);
        expect(backend.load.mock.calls[0][1].n_threads).toBe(3);
        expect(backend.complete.mock.calls[1][0]).toMatchObject({temperature:0.4,top_p:0.8,
            top_k:8,min_p:0.15,stop:['END'],repeat_penalty:1.1,cache_prompt:false,max_tokens:147});
        await session.close();
    });
    it('releases model state before switching profiles even when the conversation ID stays the same', async () => {
        const session = new WllamaSession();
        for (const model of [nanoModel, nanoModel, miniModel, qwenModel, nanoModel]) {
            await session.run({ ...options(), url: location.origin + model.path, conversationId: 'A', thinking: true });
        }
        expect(backend.load.mock.calls.map(([url, params]) => [url, params.frontbase_cache])).toEqual([
            [location.origin + nanoModel.path, false], [location.origin + miniModel.path, false],
            [location.origin + qwenModel.path, true], [location.origin + nanoModel.path, false],
        ]);
        expect(backend.complete.mock.calls.map(([request]) => request.cache_prompt)).toEqual([false, true, false, false, false]);
        expect(backend.complete.mock.calls.map(([request]) => request.chat_template_kwargs.enable_thinking))
            .toEqual([false, false, false, true, false]);
        expect(backend.exit).toHaveBeenCalledTimes(3);
        expect(backend.restore).not.toHaveBeenCalled();
        await session.close();
    });

    it.each(['workspace', 'mirror'])('uses the cached Vision template and opens its own projector only on the first image (%s)', async source => {
        const session = new WllamaSession();
        const url = source === 'workspace' ? location.origin + visionModel.path : 'https://mirror.example/vl.gguf';
        const projectorUrl = source === 'workspace' ? location.origin + visionModel.projectorPath : 'https://mirror.example/mmproj.gguf';
        const content = 'List of tools: {{ tools }} <|tool_call_start|>'.padEnd(3836);
        const field = new Uint8Array(35 + content.length);
        field.set(new TextEncoder().encode('tokenizer.chat_template'));
        new DataView(field.buffer).setUint32(23, 8, true);
        new DataView(field.buffer).setBigUint64(27, BigInt(content.length), true);
        field.set(new TextEncoder().encode(content), 35);
        const decoder = { slice: vi.fn(() => ({ arrayBuffer: async () => field.buffer })) };
        const projector = { size: visionModel.projectorBytes };
        backend.cached.mockImplementation(async ({ url: asset }) => ({ open: async () => [asset === url ? decoder : projector] }));
        const turn = { ...options(), url, completion: { messages, model: visionModel.model, projectorUrl } };
        await session.run(turn);
        expect(backend.cached.mock.calls.map(([asset]) => asset)).toEqual([{ url }]);
        expect(decoder.slice).toHaveBeenCalledWith(2_375_056, 2_375_056 + field.length);
        expect(backend.loadFiles).toHaveBeenCalledWith([decoder], expect.objectContaining({
            frontbase_cache: false, chat_template: '{# LFM2.5 tool syntax: List of tools: [ #}' + content,
        }));
        const images = [{ role: 'user' as const, content: [{ type: 'image' as const, data: new ArrayBuffer(3) }] }];
        const image = { ...turn, messages: images, completion: { ...turn.completion, messages: images } };
        await session.run(image);
        await session.run(image);
        await session.run(turn);
        expect(backend.cached.mock.calls.map(([asset]) => asset)).toEqual([{ url }, { url }, { url: projectorUrl }]);
        expect(backend.loadFiles).toHaveBeenCalledTimes(2);
        expect(backend.loadFiles).toHaveBeenLastCalledWith([decoder, projector], expect.objectContaining({ mmproj_offload: false }));
        await session.run(workspace());
        expect(backend.load).toHaveBeenCalledWith(location.origin + qwenModel.path, expect.objectContaining({ frontbase_cache: true }));
        expect(backend.exit).toHaveBeenCalledTimes(2);
        await session.close();
    });

    it('rejects a mismatched model, an invalid Vision decoder and images on text profiles', async () => {
        const session = new WllamaSession();
        await expect(session.run({ ...workspace(), completion: { messages, model: nanoModel.model } })).rejects.toThrow('Mismatched');
        const image = { role: 'user' as const, content: [{ type: 'image' as const, data: new ArrayBuffer(1) }] };
        await expect(session.run({ ...options(), url: location.origin + miniModel.path, messages: [image],
            completion: { messages: [image], projectorUrl: location.origin + visionModel.projectorPath } })).rejects.toThrow('no vision');
        const decoder = { slice: () => ({ arrayBuffer: async () => new ArrayBuffer(1) }) };
        backend.cached.mockResolvedValue({ open: async () => [decoder] });
        await expect(session.run({ ...options(), url: location.origin + visionModel.path })).rejects.toThrow('Unexpected FrontAgent Vision');
        expect(backend.loadFiles).not.toHaveBeenCalled();
        expect(backend.load).not.toHaveBeenCalled();
        await session.close();
    });

    it('streams from the same resident model and exposes the native rates and effective thread count', async () => {
        const session = new WllamaSession();
        const render = vi.fn();
        const first = await session.run({ ...options(), render });
        const next = await session.run({ ...options(), cachePrompt: false });
        expect(render.mock.calls).toEqual([['A'], ['AB']]);
        expect(first).toMatchObject({ text: 'AB', warm: false, threads: 6, timings });
        expect(next.warm).toBe(true);
        expect(backend.complete.mock.calls[1][0].cache_prompt).toBe(false);
        expect(backend.load).toHaveBeenCalledOnce();
        expect(backend.load.mock.calls[0][1]).toMatchObject({ n_gpu_layers: 0, n_threads: 6, n_batch: 32, n_ubatch: 32, frontbase_cache: false });
        await session.close();
        await expect(session.run(options())).rejects.toMatchObject({ name: 'AbortError' });
        expect(backend.exit).toHaveBeenCalledOnce();
    });

    it('switches native snapshots only between their owning chats and evicts the oldest inactive one', async () => {
        const session = new WllamaSession();
        for (const conversationId of ['first', 'first', 'second', 'first', 'second', 'third', 'first']) {
            await session.run({ ...options(), conversationId });
        }
        expect(backend.load).toHaveBeenCalledOnce();
        expect(backend.complete.mock.calls.map(([request]) => request.cache_prompt)).toEqual([false, true, false, true, true, false, false]);
        expect(backend.restore).toHaveBeenCalledTimes(2);
        expect(backend.restore).toHaveBeenCalledWith(new Uint8Array([15, 6]), 0);
        await session.close();
    });

    it('saves the earliest confirmed prefix per chat, including after switching between slots and editing', async () => {
        const session = new WllamaSession();
        backend.restore.mockResolvedValue(2048);
        reportHits(0, 193, 275, 0, 410, 360, 126, 0);
        for (const conversationId of ['A', 'A', 'A', 'B', 'B', 'A', 'B', 'C']) {
            await session.run({ ...workspace(), conversationId });
        }
        expect(backend.load.mock.calls[0][1].frontbase_cache).toBe(true);
        expect(backend.save.mock.calls).toEqual([[0, 193], [0, 410], [0, 193], [0, 126]]);
        expect(backend.restore).toHaveBeenCalledTimes(2);
        await session.close();
    });

    it.each([0, undefined, NaN, 0.5, -1, 4095])('drops an earlier hint on a miss or invalid hit (%s)', async hit => {
        const session = new WllamaSession();
        reportHits(0, 184, hit, 0);
        for (const conversationId of ['A', 'A', 'A', 'B']) await session.run({ ...workspace(), conversationId });
        expect(backend.save.mock.calls).toEqual([[0]]);
        await session.close();
    });

    it('does not trust a reported hit after cold prefill or cache opt-out', async () => {
        const session = new WllamaSession();
        reportHits(152, 160, 190, 95, 0);
        for (const [i, conversationId] of ['A', 'A', 'A', 'B', 'C'].entries()) {
            await session.run({ ...workspace(), conversationId, cachePrompt: i !== 2 });
        }
        expect(backend.save.mock.calls).toEqual([[0], [0]]);
        await session.close();
    });

    it('falls back to cold prefill without restoring a hint on failed or incomplete slot restores', async () => {
        for (const failure of ['rejected', 'short']) {
            const session = new WllamaSession();
            if (failure === 'rejected') backend.restore.mockRejectedValueOnce(new Error('Invalid slot'));
            else backend.restore.mockResolvedValueOnce(30);
            reportHits(0, 193, 0, 250, 0);
            for (const conversationId of ['A', 'A', 'B', 'A', 'C']) await session.run({ ...workspace(), conversationId });
            expect(backend.complete.mock.calls.slice(-2)[0][0].cache_prompt).toBe(false);
            expect(backend.save.mock.calls.slice(-3)).toEqual([[0, 193], [0], [0]]);
            await session.close();
        }
    });

    it('keeps full snapshots for custom weights, other contexts and vision sessions', async () => {
        const image = { role: 'user' as const, content: [{ type: 'image' as const, data: new ArrayBuffer(1) }] };
        for (const config of [
            options(), { ...workspace(), context: 8192 }, { ...workspace(), context: 32768 },
            { ...workspace(), messages: [image], completion: { messages: [image], projectorUrl: '/projector.gguf' } },
        ]) {
            const session = new WllamaSession();
            reportHits(0, 185, 0);
            for (const conversationId of ['A', 'A', 'B']) await session.run({ ...config, conversationId });
            expect(backend.load.mock.calls.at(-1)?.[1].frontbase_cache).toBe(false);
            expect(backend.save).toHaveBeenLastCalledWith(0);
            await session.close();
        }
    });

    it('reloads after configuration changes or failed inference and retains the model on cancellation', async () => {
        const session = new WllamaSession();
        await session.run(options());
        backend.complete.mockRejectedValueOnce(new Error('native failure'));
        await expect(session.run({ ...options(), context: 8192 })).rejects.toThrow('native failure');
        expect(backend.exit).toHaveBeenCalledTimes(2);
        const controller = new AbortController();
        backend.complete.mockImplementationOnce(async () => controller.abort());
        await expect(session.run({ ...options(), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
        await session.run(options());
        expect(backend.load).toHaveBeenCalledTimes(3);
        await session.close();
    });

    it('drops an aborted slot without losing the other chat and explicitly forgets a released snapshot', async () => {
        const session = new WllamaSession();
        const ask = (conversationId: string) => session.run({ ...options(), conversationId });
        await ask('A');
        await ask('B');
        const controller = new AbortController();
        backend.complete.mockImplementationOnce(async () => controller.abort());
        await expect(session.run({ ...options(), conversationId: 'A', signal: controller.signal }))
            .rejects.toMatchObject({ name: 'AbortError' });
        await ask('B');
        await ask('A');
        await session.releaseConversation('B');
        await ask('B');
        expect(backend.complete.mock.calls.map(([request]) => request.cache_prompt))
            .toEqual([false, false, true, true, false, false]);
        expect(backend.load).toHaveBeenCalledOnce();
        await session.close();
    });

    it('discards an expired or aborted prefix without losing the other slot’s bound', async () => {
        const session = new WllamaSession();
        backend.restore.mockResolvedValue(1000);
        const ask = (conversationId: string) => session.run({ ...workspace(), conversationId });
        reportHits(0, 145, 0, 301);
        await ask('A');
        await ask('A');
        await ask('B');
        await ask('B');
        await session.releaseConversation('A');
        reportHits(0, 152);
        await ask('A');
        await ask('A');
        expect(backend.restore).not.toHaveBeenCalled();
        const controller = new AbortController();
        backend.complete.mockImplementationOnce(async () => controller.abort());
        await expect(session.run({ ...workspace(), conversationId: 'A', signal: controller.signal }))
            .rejects.toMatchObject({ name: 'AbortError' });
        reportHits(389, 0);
        await ask('B');
        await ask('A');
        expect(backend.restore).toHaveBeenCalledOnce();
        expect(backend.save.mock.calls).toEqual([[0, 145], [0, 301], [0, 301]]);
        expect(backend.complete.mock.calls.slice(-2).map(([request]) => request.cache_prompt)).toEqual([true, false]);
        await session.close();
    });

    it('uses the native single-thread fallback when cross-origin isolation is unavailable', async () => {
        vi.stubGlobal('crossOriginIsolated', false);
        backend.threads.mockReturnValue(1);
        const session = new WllamaSession();
        const result = await session.run(options());
        expect(result.threads).toBe(1);
        expect(backend.load.mock.calls[0][1].n_threads).toBe(1);
        await session.close();
    });
});
