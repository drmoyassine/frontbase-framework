import { ModelManager } from '../../../wllama/index.mjs';
import wasmUrl from '../../../zig/qwen35.wasm?url';
import sharedWasm from '../../../zig/qwen35-smp.wasm?url';
import kernelWasm from '../../../zig/qwen35-worker.wasm?url';
import relaxedWasm from '../../../zig/qwen35-rdot.wasm?url';
import relaxedSharedWasm from '../../../zig/qwen35-smp-rdot.wasm?url';
import relaxedKernelWasm from '../../../zig/qwen35-worker-rdot.wasm?url';
import laneWorker from './zigLaneWorker.ts?worker&url';
import { newLaneControl, stopLanes } from './zigLanes';
import workerUrl from './zigWorker.ts?worker&url';
import type { ZigEvent, ZigMetrics } from './zigRuntime';
import type { ZigTurn } from './zigTokenizer';
import type { ZigRequest } from './zigWorker';

// (v128, v128, v128) -> v128 using i32x4.relaxed_dot_i8x16_i7x16_add_s.
// Probe the specific instruction before choosing a matching coordinator and helpers.
const byteDotProbe = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 1, 96, 3, 123, 123, 123, 1, 123,
    3, 2, 1, 0, 10, 13, 1, 11, 0,
    32, 0, 32, 1, 32, 2, 253, 147, 2, 11,
]);

export function createZigSession() {
    const modules = WebAssembly.validate(byteDotProbe)
        ? { single: relaxedWasm, shared: relaxedSharedWasm, kernel: relaxedKernelWasm }
        : { single: wasmUrl, shared: sharedWasm, kernel: kernelWasm };
    let worker: Worker | undefined;
    let modelKey = '';
    let control: Int32Array | undefined;
    let active: AbortController | undefined;
    let forceClose: (() => void) | undefined;

    function unload() {
        if (control) stopLanes(control);
        control = undefined;
        worker?.terminate();
        worker = undefined;
        modelKey = '';
    }
    function close() {
        active?.abort();
        forceClose?.();
        active = undefined;
        unload();
    }

    async function generate(
        messages: ZigTurn[], context: number, modelUrl: string, signal: AbortSignal,
        status: (value: string) => void, render: (value: string) => void,
        options: { threads?: number; maxTokens?: number; conversationId?: string; fast256?: boolean } = {},
    ): Promise<ZigMetrics> {
        signal.throwIfAborted();
        if (active) throw new Error('A Zig response is already running in this chat.');
        const threads = options.threads ?? Math.min(6, navigator.hardwareConcurrency || 1);
        if (!Number.isInteger(threads) || threads < 1 || threads > 6) throw new Error('Unsupported Zig thread count.');
        const url = new URL(modelUrl, location.origin).href;
        const key = url + '\n' + threads;
        if (modelKey !== key) unload();

        const controller = new AbortController();
        active = controller;
        const turnSignal = AbortSignal.any([signal, controller.signal]);
        let drainedCancellation = false;
        try {
            let weights: Blob | undefined;
            if (!worker) {
                status('Loading Qwen on this device…');
                const manager = new ModelManager({ allowOffline: true });
                const model = await manager.getModelOrDownload({ url }, {
                    signal: turnSignal, progressCallback: ({ loaded, total }) => {
                        if (total > 0 && !turnSignal.aborted) status('Loading Qwen · ' + Math.floor(100 * loaded / total) + '%');
                    },
                });
                [weights] = await model.open();
                turnSignal.throwIfAborted();
                worker = new Worker(workerUrl, { type: 'module', name: 'frontbase-zig-cpu' });
                modelKey = key;
                if (threads > 1 && globalThis.crossOriginIsolated && typeof SharedArrayBuffer === 'function') control = newLaneControl();
            }
            turnSignal.throwIfAborted();
            const current = worker;
            const result = await new Promise<ZigMetrics>((resolve, reject) => {
                // Shared cancellation is observed between native batches and decode steps.
                // Wait for the worker to drain so another chat can use the resident model.
                const cancellation = control ? new Int32Array(new SharedArrayBuffer(4)) : undefined;
                const abort = () => {
                    if (cancellation) Atomics.store(cancellation, 0, 1);
                    else finish(() => reject(turnSignal.reason));
                };
                forceClose = () => finish(() => reject(turnSignal.reason));
                turnSignal.addEventListener('abort', abort, { once: true });
                function finish(action: () => void) {
                    forceClose = undefined;
                    turnSignal.removeEventListener('abort', abort);
                    current.onmessage = current.onerror = current.onmessageerror = null;
                    action();
                }
                let reply = '';
                current.onerror = event => finish(() => reject(new Error(event.message || 'The Zig inference worker stopped.')));
                current.onmessageerror = () => finish(() => reject(new Error('Invalid Zig worker response.')));
                current.onmessage = ({ data }: MessageEvent<ZigEvent | {kind:'cancelled'|'released'}>) => {
                    if (data.kind === 'released') return;
                    if (data.kind === 'cancelled' || (turnSignal.aborted && data.kind === 'done')) {
                        drainedCancellation = true;
                        finish(() => reject(turnSignal.reason));
                        return;
                    }
                    if (turnSignal.aborted && data.kind !== 'error') return;
                    switch (data.kind) {
                        case 'status': status(data.text); break;
                        case 'delta': reply += data.text; render(reply); break;
                        case 'error': finish(() => reject(new Error(data.text))); break;
                        case 'done':
                            finish(() => {
                                if (reply.trim()) resolve(data);
                                else reject(new Error('Qwen finished without a text reply.'));
                            });
                            break;
                    }
                };
                const assetBase = typeof document === 'undefined' ? location.href : document.baseURI;
                const request: ZigRequest = {
                    wasmUrl: new URL(modules.single, assetBase).href,
                    control,
                    assets: {
                        sharedWasmUrl: new URL(modules.shared, assetBase).href,
                        kernelWasmUrl: new URL(modules.kernel, assetBase).href,
                        laneWorkerUrl: new URL(laneWorker, assetBase).href,
                    },
                    weights, messages, context, cancellation, fast256: options.fast256 ?? false, conversationId: options.conversationId, maxTokens: options.maxTokens ?? 256, threads,
                };
                try { current.postMessage(request); }
                catch (error) { finish(() => reject(error)); }
            });
            return result;
        } catch (error) {
            if (active === controller && !drainedCancellation) unload();
            throw error;
        } finally {
            if (active === controller) active = undefined;
        }
    }
    return {
        generate, close,
        releaseConversation(id: string) { worker?.postMessage({ release: id }); },
    };
}
