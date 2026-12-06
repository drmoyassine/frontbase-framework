import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WllamaSession } from './wllamaSession';

const backend = vi.hoisted(() => ({
    load: vi.fn(), complete: vi.fn(), exit: vi.fn(), threads: vi.fn(), info: vi.fn(),
}));
vi.mock('@wllama/wllama', () => ({
    Wllama: class {
        loadModelFromUrl = backend.load; createChatCompletion = backend.complete; exit = backend.exit;
        getNumThreads = backend.threads; getLoadedContextInfo = backend.info;
    },
}));
const messages = [{ role: 'user' as const, content: 'what day is today?' }];
const options = () => ({ url: '/model.gguf', context: 4096, messages, signal: new AbortController().signal });
const timings = { prompt_n: 17, prompt_ms: 600, predicted_n: 3, predicted_ms: 200, cache_n: 0 };

describe('wllama chat session', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubGlobal('crossOriginIsolated', true);
        vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
        backend.threads.mockReturnValue(6);
        backend.info.mockReturnValue({ n_ctx: 4096, n_batch: 32, n_ubatch: 32 });
        backend.complete.mockImplementation(async ({ onData }) => {
            onData({ choices: [{ delta: { content: 'A' } }] });
            onData({ choices: [{ delta: { content: 'B' } }], timings });
        });
    });
    afterEach(() => vi.unstubAllGlobals());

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
        expect(backend.load.mock.calls[0][1]).toMatchObject({ n_gpu_layers: 0, n_threads: 6, n_batch: 32, n_ubatch: 32 });
        await session.close();
        await expect(session.run(options())).rejects.toMatchObject({ name: 'AbortError' });
        expect(backend.exit).toHaveBeenCalledOnce();
    });

    it('reloads after configuration changes, failed inference, and cancellation', async () => {
        const session = new WllamaSession();
        await session.run(options());
        backend.complete.mockRejectedValueOnce(new Error('native failure'));
        await expect(session.run({ ...options(), context: 8192 })).rejects.toThrow('native failure');
        expect(backend.exit).toHaveBeenCalledTimes(2);
        const controller = new AbortController();
        backend.complete.mockImplementationOnce(async () => controller.abort());
        await expect(session.run({ ...options(), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
        await session.run(options());
        expect(backend.load).toHaveBeenCalledTimes(4);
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
