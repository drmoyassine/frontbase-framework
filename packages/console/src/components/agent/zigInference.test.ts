import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createZigSession } from './zigInference';
import { createDeviceSession } from './deviceRuntimeSessions';
import type { ZigEvent } from './zigRuntime';
import type { ZigRequest } from './zigWorker';

import standard from '../../../zig/qwen35.wasm?url';
import standardShared from '../../../zig/qwen35-smp.wasm?url';
import standardKernel from '../../../zig/qwen35-worker.wasm?url';
import relaxed from '../../../zig/qwen35-rdot.wasm?url';
import relaxedShared from '../../../zig/qwen35-smp-rdot.wasm?url';
import relaxedKernel from '../../../zig/qwen35-worker-rdot.wasm?url';

const { getModelOrDownload } = vi.hoisted(() => ({ getModelOrDownload: vi.fn() }));
vi.mock('../../../wllama/index.mjs', () => ({
    ModelManager: class { getModelOrDownload = getModelOrDownload; },
}));

class TestWorker {
    onmessage?: (event: { data: ZigEvent }) => void;
    postMessage = vi.fn<(request: ZigRequest) => void>();
    terminate = vi.fn();
    constructor() { workers.push(this); }
}
const workers: TestWorker[] = [];
const turns = [{ role: 'user' as const, content: 'Name the edge engine.' }];
const weights = new Blob(['fixture']);
const path = '/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf';

describe('Zig Workspace Agent inference', () => {
    let session: ReturnType<typeof createZigSession>;
    beforeEach(() => {
        workers.length = 0;
        session = createZigSession();
        getModelOrDownload.mockReset().mockResolvedValue({ open: async () => [weights] });
        vi.stubGlobal('Worker', TestWorker);
    });
    afterEach(() => { session.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it('opens the shared model URL, forwards the selected context and streams accumulated text', async () => {
        const render = vi.fn();
        const signal = new AbortController().signal;
        const done = session.generate(turns, 32768, path, signal, vi.fn(), render);
        await vi.waitFor(() => expect(workers).toHaveLength(1));
        const worker = workers[0];
        expect(getModelOrDownload).toHaveBeenCalledWith({ url: new URL(path, location.origin).href }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ context: 32768, weights, messages: turns }));
        worker.onmessage!({ data: { kind: 'delta', text: 'Local' } });
        worker.onmessage!({ data: { kind: 'delta', text: ' Edge' } });
        expect(render.mock.calls).toEqual([['Local'], ['Local Edge']]);
        worker.onmessage!({ data: { kind: 'done', promptTokens: 24, generatedTokens: 2, decodeSteps: 1, prefillMs: 5, decodeMs: 2, threads: 1, cachedPromptTokens: 0, warm: false } });
        await expect(done).resolves.toMatchObject({ warm: false });
        const warm = session.generate(turns, 4096, path, signal, vi.fn(), render);
        expect(workers).toHaveLength(1);
        expect(getModelOrDownload).toHaveBeenCalledTimes(1);
        expect(worker.postMessage.mock.lastCall?.[0].weights).toBeUndefined();
        worker.onmessage!({ data: { kind: 'delta', text: 'New turn' } });
        worker.onmessage!({ data: { kind: 'done', promptTokens: 24, generatedTokens: 1, decodeSteps: 0, prefillMs: 5, decodeMs: 0, threads: 1, cachedPromptTokens: 0, warm: true } });
        await expect(warm).resolves.toMatchObject({ warm: true });
        expect(render).toHaveBeenLastCalledWith('New turn');
        expect(worker.terminate).not.toHaveBeenCalled();
        session.close();
        expect(worker.terminate).toHaveBeenCalledOnce();
    });

    it.each([true, false])('selects matching modules when relaxed dot support is %s', async supported => {
        const validate = vi.spyOn(WebAssembly, 'validate').mockReturnValue(supported);
        const selected = createZigSession();
        const result = selected.generate(turns, 4096, path, new AbortController().signal, vi.fn(), vi.fn());
        await vi.waitFor(() => expect(workers).toHaveLength(1));
        const [request] = workers[0].postMessage.mock.calls[0];
        const absolute = (asset: string) => new URL(asset, document.baseURI).href;
        expect(validate).toHaveBeenCalled();
        expect(request.wasmUrl).toBe(absolute(supported ? relaxed : standard));
        expect(request.assets?.sharedWasmUrl).toBe(absolute(supported ? relaxedShared : standardShared));
        expect(request.assets?.kernelWasmUrl).toBe(absolute(supported ? relaxedKernel : standardKernel));
        const closed = expect(result).rejects.toMatchObject({ name: 'AbortError' });
        selected.close();
        await closed;
    });

    it('switches the Zig runtime option in both directions on one resident worker', async () => {
        const device = createDeviceSession();
        try {
            for (const engine of ['zig', 'zig-fast-256', 'zig'] as const) {
                const done = device.generate(engine, turns, 4096, path, new AbortController().signal, vi.fn(), vi.fn());
                await vi.waitFor(() => expect(workers[0]?.postMessage.mock.lastCall?.[0].fast256).toBe(engine === 'zig-fast-256'));
                const worker = workers[0];
                worker.onmessage!({ data: { kind: 'delta', text: 'OK' } });
                worker.onmessage!({ data: { kind: 'done', promptTokens: 8, generatedTokens: 1, decodeSteps: 0, prefillMs: 1, decodeMs: 0, threads: 1, cachedPromptTokens: 0, warm: engine !== 'zig' } });
                await done;
            }
            expect(workers).toHaveLength(1);
            expect(getModelOrDownload).toHaveBeenCalledOnce();
            expect(workers[0].postMessage.mock.calls.map(([request]) => request.weights)).toEqual([weights, undefined, undefined]);
        } finally { device.close(); }
    });

    it('terminates the inference worker immediately when prefill is cancelled', async () => {
        const controller = new AbortController();
        const render = vi.fn();
        const done = session.generate(turns, 8192, path, controller.signal, vi.fn(), render);
        await vi.waitFor(() => expect(workers).toHaveLength(1));
        controller.abort();
        await expect(done).rejects.toMatchObject({ name: 'AbortError' });
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        expect(render).not.toHaveBeenCalled();
    });

    it('reports a model download failure before creating a worker', async () => {
        getModelOrDownload.mockRejectedValue(new Error('Model could not be downloaded.'));
        await expect(session.generate(turns, 8192, path, new AbortController().signal, vi.fn(), vi.fn()))
            .rejects.toThrow('Model could not be downloaded.');
        expect(workers).toHaveLength(0);
    });
    it('closes a pending turn, rejects overlapping turns and permits a fresh worker immediately', async () => {
        const controller = new AbortController();
        const first = session.generate(turns, 4096, path, controller.signal, vi.fn(), vi.fn());
        await vi.waitFor(() => expect(workers).toHaveLength(1));
        await expect(session.generate(turns, 4096, path, controller.signal, vi.fn(), vi.fn())).rejects.toThrow('already running');
        const closing = expect(first).rejects.toMatchObject({ name: 'AbortError' });
        session.close();
        const render = vi.fn();
        const second = session.generate(turns, 4096, path, controller.signal, vi.fn(), render);
        await closing;
        await vi.waitFor(() => expect(workers).toHaveLength(2));
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        const oldHandler = workers[0].onmessage;
        oldHandler?.({ data: { kind: 'delta', text: 'Old result' } });
        expect(render).not.toHaveBeenCalled();
        workers[1].onmessage!({ data: { kind: 'error', text: 'Backend error' } });
        await expect(second).rejects.toThrow('Backend error');
        expect(workers[1].terminate).toHaveBeenCalledOnce();
    });
});
