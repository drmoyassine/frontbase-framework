import { ModelManager } from '@wllama/wllama';
import wasmUrl from '../../../zig/qwen35.wasm?url';
import workerUrl from './zigWorker.ts?worker&url';
import type { ZigEvent } from './zigRuntime';
import type { ZigTurn } from './zigTokenizer';
import type { ZigRequest } from './zigWorker';

export async function generateWithZig(
    messages: ZigTurn[], context: number, modelUrl: string, signal: AbortSignal,
    status: (value: string) => void, render: (value: string) => void,
) {
    signal.throwIfAborted();
    status('Loading Qwen on this device…');
    // Use the same OPFS manager and URL as wllama. Only storage is shared.
    const manager = new ModelManager({ allowOffline: true });
    const model = await manager.getModelOrDownload({ url: new URL(modelUrl, location.origin).href }, {
        signal, progressCallback: ({ loaded, total }) => {
            if (total > 0 && !signal.aborted) status('Loading Qwen · ' + Math.floor(100 * loaded / total) + '%');
        },
    });
    const [weights] = await model.open();
    signal.throwIfAborted();
    const worker = new Worker(workerUrl, { type: 'module', name: 'frontbase-zig-cpu' });
    let abort = () => {};
    try {
        await new Promise<void>((resolve, reject) => {
            abort = () => reject(signal.reason ?? new DOMException('Generation stopped.', 'AbortError'));
            signal.addEventListener('abort', abort, { once: true });
            let reply = '';
            worker.onerror = event => reject(new Error(event.message || 'The Zig inference worker stopped.'));
            worker.onmessageerror = () => reject(new Error('Invalid Zig worker response.'));
            worker.onmessage = ({ data }: MessageEvent<ZigEvent>) => {
                if (signal.aborted) return;
                switch (data.kind) {
                    case 'status': status(data.text); break;
                    case 'delta': reply += data.text; render(reply); break;
                    case 'error': reject(new Error(data.text)); break;
                    case 'done':
                        if (reply.trim()) resolve();
                        else reject(new Error('Qwen finished without a text reply.'));
                        break;
                }
            };
            const request: ZigRequest = { wasmUrl: new URL(wasmUrl, document.baseURI).href, weights, messages, context, maxTokens: 256 };
            worker.postMessage(request);
        });
    } finally {
        signal.removeEventListener('abort', abort);
        worker.terminate();
    }
}
