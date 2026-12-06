import { loadZigModel, runZigTurn } from './zigRuntime';
import { startZigPool } from './zigPool';
import type { ZigParallelAssets } from './zigPool';
import type { ZigTurn } from './zigTokenizer';

export interface ZigRequest {
    wasmUrl: string;
    weights?: Blob;
    fast256?: boolean;
    messages: ZigTurn[];
    context: number;
    maxTokens: number;
    threads?: number;
    control?: Int32Array;
    assets?: ZigParallelAssets;
}
let model: Awaited<ReturnType<typeof loadZigModel>> | undefined;
let pool: Awaited<ReturnType<typeof startZigPool>>;
let busy = false;

self.onmessage = async ({ data }: MessageEvent<ZigRequest>) => {
    if (busy) { self.postMessage({ kind: 'error', text: 'A Zig response is already running.' }); return; }
    busy = true;
    try {
        const warm = Boolean(model);
        if (!model) {
            if (!data.weights) throw new Error('Missing Qwen weights for a new worker.');
            pool = await startZigPool(data.wasmUrl, data.assets, data.control, data.threads ?? 1);
            model = await loadZigModel(pool.instance, data.weights);
        }
        const before = pool.jobs();
        runZigTurn(model, data.messages, data.context, data.maxTokens, pool.threads, warm, update => {
            if (update.kind === 'ready') self.postMessage({ kind: 'status', text: 'Reading prompt on ' + pool.threads + ' CPU thread' + (pool.threads === 1 ? '…' : 's…') });
            if (update.kind === 'done') update.threadJobs = pool.jobs().map((n, i) => n - before[i]);
            self.postMessage(update);
        }, data.fast256);
    } catch (error) {
        self.postMessage({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
        busy = false;
    }
};
