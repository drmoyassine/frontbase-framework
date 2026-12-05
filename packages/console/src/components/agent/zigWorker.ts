import { runZigInference } from './zigRuntime';
import type { ZigTurn } from './zigTokenizer';

export interface ZigRequest {
    wasmUrl: string;
    weights: Blob;
    messages: ZigTurn[];
    context: number;
    maxTokens: number;
}

self.onmessage = async (event: MessageEvent<ZigRequest>) => {
    try {
        const { wasmUrl, weights, messages, context, maxTokens } = event.data;
        const response = await fetch(wasmUrl);
        if (!response.ok) throw new Error('Could not load the Zig WebAssembly module.');
        const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
        await runZigInference(instance, weights, messages, context, maxTokens, update => self.postMessage(update));
    } catch (error) {
        self.postMessage({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    }
};
