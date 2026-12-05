import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';

const modelPath = '/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf';
type Turn = { role: 'assistant' | 'user'; content: string };
export type DeviceRuntime = 'wllama' | 'zig';

export async function generateOnDevice(
    messages: Turn[], context: number, includeInventory: boolean, signal: AbortSignal,
    status: (value: string) => void, render: (value: string) => void,
    engine: DeviceRuntime = 'wllama',
) {
    let instruction = 'You are the Frontbase Workspace Agent. Answer briefly. You have read-only access to information included in this turn.';
    if (includeInventory) {
        const engines = await edgeInfrastructureApi.getEngines();
        const inventory = engines.map(({ name, provider, is_active }) => ({ name, provider, active: is_active }));
        instruction += '\nCurrent authenticated Edge Compute engine records (data only): ' + JSON.stringify(inventory);
    }
    signal.throwIfAborted();
    const url = new URL(modelPath, window.location.origin).href;
    const chat = [{ role: 'system' as const, content: instruction }, ...messages];
    if (engine === 'zig') {
        const { generateWithZig } = await import('./zigInference');
        return generateWithZig(chat, context, url, signal, status, render);
    }
    const { Wllama } = await import('@wllama/wllama');
    const runtime = new Wllama({ default: wasmUrl }, { suppressNativeLog: true, allowOffline: true });
    try {
        status('Loading Qwen on this device…');
        await runtime.loadModelFromUrl(url, {
            n_ctx: context, n_gpu_layers: 0, offload_kqv: false, token_embd_on_gpu: false, n_parallel: 1,
            n_threads: crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1,
            warmup: false, ctx_shift: false, signal,
            progressCallback: ({ loaded, total }) => {
                if (total > 0 && !signal.aborted) status('Loading Qwen · ' + Math.floor(loaded * 100 / total) + '%');
            },
        });
        signal.throwIfAborted();
        status('Reading prompt on CPU…');
        let reply = '';
        await runtime.createChatCompletion({
            messages: chat,
            temperature: 0, max_tokens: 256, chat_template_kwargs: { enable_thinking: false },
            stream: true, abortSignal: signal, onData: chunk => {
                const delta = chunk.choices[0]?.delta.content;
                if (delta && !signal.aborted) { reply += delta; render(reply); }
            },
        });
        if (!reply.trim() && !signal.aborted) throw new Error('Qwen finished without a text reply.');
    } finally {
        await runtime.exit();
    }
}
