// One producer publishes a row range job. Each lane acknowledges the same epoch
// only after all its writes to WASM memory are complete.
export const MAX_LANES = 6;
export const EPOCH = 0;
export const JOB = 1;
export const ROWS = 2;
export const CLOSED = 3;
export const FAILED = 4;
export const ACK = 5;

export function newLaneControl() {
    return new Int32Array(new SharedArrayBuffer((ACK + MAX_LANES) * Int32Array.BYTES_PER_ELEMENT));
}

export function stopLanes(control: Int32Array) {
    Atomics.store(control, CLOSED, 1);
    // Changing the epoch as well as notifying prevents a lost wakeup on close.
    Atomics.add(control, EPOCH, 1);
    Atomics.notify(control, EPOCH);
}
export function rowBoundary(rows: number, lane: number, lanes: number) {
    return Math.floor(rows * lane / lanes);
}
export interface LaneRequest {
    module: WebAssembly.Module;
    memory: WebAssembly.Memory;
    control: Int32Array;
    stackTop: number;
    lane: number;
    threads: number;
}
