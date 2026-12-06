import { ACK, CLOSED, EPOCH, FAILED, JOB, ROWS, rowBoundary } from './zigLanes';
import type { LaneRequest } from './zigLanes';

self.onmessage = async ({ data }: MessageEvent<LaneRequest>) => {
    const { control, memory, module, lane, stackTop, threads } = data;
    try {
        const instance = await WebAssembly.instantiate(module, { env: { memory } });
        const exports = instance.exports as unknown as {
            __stack_pointer: WebAssembly.Global;
            computeRows(job: number, begin: number, end: number): void;
        };
        exports.__stack_pointer.value = stackTop;
        let seen = 0;
        self.postMessage({ ok: true });
        while (!Atomics.load(control, CLOSED)) {
            const epoch = Atomics.load(control, EPOCH);
            if (epoch === seen) {
                Atomics.wait(control, EPOCH, seen);
                continue;
            }
            if (Atomics.load(control, CLOSED)) break;
            const rows = Atomics.load(control, ROWS);
            exports.computeRows(Atomics.load(control, JOB), rowBoundary(rows, lane, threads), rowBoundary(rows, lane + 1, threads));
            seen = epoch;
            Atomics.store(control, ACK + lane, epoch);
            Atomics.notify(control, ACK + lane);
        }
    } catch (error) {
        Atomics.store(control, FAILED, lane);
        Atomics.store(control, ACK + lane, -1);
        Atomics.notify(control, ACK + lane);
        self.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
};
