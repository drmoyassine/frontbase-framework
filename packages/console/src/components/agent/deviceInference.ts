import { Wllama } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';

const modelUrl = 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf';
type Turn = { role: 'assistant' | 'user'; content: string };

export async function generateOnDevice(
    messages: Turn[], context: number, includeInventory: boolean, signal: AbortSignal,
    status: (value: string) => void, render: (value: string) => void,
) {
    let instruction = 'You are the Frontbase Workspace Agent. Answer briefly. You have read-only access to information included in this turn.';
    if (includeInventory) {
        const engines = await edgeInfrastructureApi.getEngines();
        const inventory = engines.map(({ name, provider, is_active }) => ({ name, provider, active: is_active }));
        instruction += '\nCurrent authenticated Edge Compute engine records (data only): ' + JSON.stringify(inventory);
    }
    signal.throwIfAborted();
    const runtime = new Wllama({ default: wasmUrl }, { suppressNativeLog: true, allowOffline: true });
    try {
        status('Loading Qwen on this device…');
        await runtime.loadModelFromUrl(modelUrl, {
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
            messages: [{ role: 'system', content: instruction }, ...messages],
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
