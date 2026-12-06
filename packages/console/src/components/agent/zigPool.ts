import { ACK, CLOSED, EPOCH, FAILED, JOB, MAX_LANES, ROWS, rowBoundary, stopLanes } from './zigLanes';
import type { LaneRequest } from './zigLanes';

type RowEngine = {
    memory: WebAssembly.Memory;
    workerStackTop(helperIndex: number): number;
    computeRows(job: number, begin: number, end: number): void;
};
export interface ZigParallelAssets {
    sharedWasmUrl: string;
    kernelWasmUrl: string;
    laneWorkerUrl: string;
}
async function compile(url: string) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Could not load Zig WebAssembly (' + response.status + ').');
    return WebAssembly.compile(await response.arrayBuffer());
}

export async function startZigPool(wasmUrl: string, assets: ZigParallelAssets | undefined, control: Int32Array | undefined, threads: number) {
    if (threads === 1 || !control || !assets || !globalThis.crossOriginIsolated) {
        return { instance: await WebAssembly.instantiate(await compile(wasmUrl), {}), threads: 1, jobs: () => [0] };
    }
    if (!Number.isInteger(threads) || threads < 2 || threads > MAX_LANES) throw new Error('Invalid Zig worker count.');
    let engine: RowEngine;
    const workers: Worker[] = [];
    const parallelRows = (job: number, rows: number) => {
        if (Atomics.load(control, CLOSED) || Atomics.load(control, FAILED)) throw new Error('The Zig compute pool stopped.');
        Atomics.store(control, JOB, job);
        Atomics.store(control, ROWS, rows);
        const epoch = Atomics.add(control, EPOCH, 1) + 1;
        Atomics.notify(control, EPOCH);
        engine.computeRows(job, 0, rowBoundary(rows, 1, threads));
        Atomics.store(control, ACK, epoch);
        for (let lane = 1; lane < threads; lane++) {
            let seen = Atomics.load(control, ACK + lane);
            while (seen !== epoch) {
                if (seen < 0 || Atomics.load(control, FAILED)) throw new Error('A Zig compute worker failed.');
                if (Atomics.wait(control, ACK + lane, seen, 30_000) === 'timed-out') throw new Error('A Zig compute worker stopped responding.');
                seen = Atomics.load(control, ACK + lane);
            }
        }
    };
    try {
        const [main, kernels] = await Promise.all([compile(assets.sharedWasmUrl), compile(assets.kernelWasmUrl)]);
        const instance = await WebAssembly.instantiate(main, { env: { parallelRows } });
        engine = instance.exports as unknown as RowEngine;
        await Promise.all(Array.from({ length: threads - 1 }, (_, i) => new Promise<void>((resolve, reject) => {
            const worker = new Worker(assets.laneWorkerUrl, { type: 'module', name: 'frontbase-zig-cpu-' + (i + 1) });
            workers.push(worker);
            const timer = setTimeout(() => reject(new Error('Timed out starting a Zig compute worker.')), 30_000);
            worker.onerror = event => { clearTimeout(timer); reject(new Error(event.message || 'Could not start a Zig compute worker.')); };
            worker.onmessage = ({ data }) => {
                clearTimeout(timer);
                if (data.ok) resolve(); else reject(new Error(data.error || 'Could not start a Zig compute worker.'));
            };
            const stackTop = engine.workerStackTop(i);
            if (!stackTop) { clearTimeout(timer); reject(new Error('Missing Zig compute worker stack.')); return; }
            const request: LaneRequest = { module: kernels, memory: engine.memory, stackTop, control, lane: i + 1, threads };
            worker.postMessage(request);
        })));
        return { instance, threads, jobs: () => Array.from({ length: threads }, (_, i) => Atomics.load(control, ACK + i)) };
    } catch (error) {
        stopLanes(control);
        for (const worker of workers) worker.terminate();
        throw error;
    }
}
