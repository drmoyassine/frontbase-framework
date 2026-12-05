import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateWithZig } from './zigInference';
import type { ZigEvent } from './zigRuntime';
import type { ZigRequest } from './zigWorker';

const { getModelOrDownload } = vi.hoisted(() => ({ getModelOrDownload: vi.fn() }));
vi.mock('@wllama/wllama', () => ({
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
    beforeEach(() => {
        workers.length = 0;
        getModelOrDownload.mockReset().mockResolvedValue({ open: async () => [weights] });
        vi.stubGlobal('Worker', TestWorker);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('opens the shared model URL, forwards the selected context and streams accumulated text', async () => {
        const render = vi.fn();
        const signal = new AbortController().signal;
        const done = generateWithZig(turns, 32768, path, signal, vi.fn(), render);
        await vi.waitFor(() => expect(workers).toHaveLength(1));
        const worker = workers[0];
        expect(getModelOrDownload).toHaveBeenCalledWith({ url: new URL(path, location.origin).href }, expect.objectContaining({ signal }));
        expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ context: 32768, weights, messages: turns }));
        worker.onmessage!({ data: { kind: 'delta', text: 'Local' } });
        worker.onmessage!({ data: { kind: 'delta', text: ' Edge' } });
        expect(render.mock.calls).toEqual([['Local'], ['Local Edge']]);
        worker.onmessage!({ data: { kind: 'done', promptTokens: 24, generatedTokens: 2 } });
        await done;
        expect(worker.terminate).toHaveBeenCalledOnce();
    });

    it('terminates the inference worker immediately when prefill is cancelled', async () => {
        const controller = new AbortController();
        const render = vi.fn();
        const done = generateWithZig(turns, 8192, path, controller.signal, vi.fn(), render);
        await vi.waitFor(() => expect(workers).toHaveLength(1));
        controller.abort();
        await expect(done).rejects.toMatchObject({ name: 'AbortError' });
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        expect(render).not.toHaveBeenCalled();
    });

    it('reports a model download failure before creating a worker', async () => {
        getModelOrDownload.mockRejectedValue(new Error('Model could not be downloaded.'));
        await expect(generateWithZig(turns, 8192, path, new AbortController().signal, vi.fn(), vi.fn()))
            .rejects.toThrow('Model could not be downloaded.');
        expect(workers).toHaveLength(0);
    });
});
