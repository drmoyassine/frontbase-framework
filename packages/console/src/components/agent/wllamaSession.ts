import { Wllama, type ChatCompletionMessage, type ResultTimings } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';

type TurnOptions = {
    url: string;
    context: number;
    messages: ChatCompletionMessage[];
    signal: AbortSignal;
    threads?: number;
    batch?: number;
    maxTokens?: number;
    cachePrompt?: boolean;
    status?: (value: string) => void;
    render?: (text: string) => void;
};

/** Owns one model and one conversation's native prompt cache. */
export class WllamaSession {
    private runtime?: Wllama;
    private configuration?: string;
    private readonly lifetime = new AbortController();
    private pending: Promise<void> = Promise.resolve();

    run(options: TurnOptions) {
        const result = this.pending.then(() => this.generate(options));
        this.pending = result.then(() => {}, () => {});
        return result;
    }

    close() {
        this.lifetime.abort();
        return this.pending.then(() => this.release());
    }

    private async release() {
        const runtime = this.runtime;
        this.runtime = undefined;
        this.configuration = undefined;
        await runtime?.exit();
    }

    private async generate(options: TurnOptions) {
        const signal = AbortSignal.any([options.signal, this.lifetime.signal]);
        signal.throwIfAborted();
        const cores = navigator.hardwareConcurrency || 1;
        const threads = globalThis.crossOriginIsolated ? Math.min(options.threads ?? 6, cores) : 1;
        const batch = options.batch ?? 32;
        // Native startup probes a multi-token sequence for recurrent cache support.
        if (!Number.isInteger(batch) || batch < 32 || batch > options.context)
            throw new RangeError('wllama batch size must be between 32 tokens and the context window.');
        const configuration = JSON.stringify([options.url, options.context, threads, batch]);
        const warm = configuration === this.configuration;
        try {
            if (!warm) {
                await this.release();
                signal.throwIfAborted();
                this.runtime = new Wllama({ default: wasmUrl }, { suppressNativeLog: true, allowOffline: true });
                options.status?.('Loading Qwen on this device…');
                await this.runtime.loadModelFromUrl(options.url, {
                    n_ctx: options.context, n_gpu_layers: 0, offload_kqv: false, token_embd_on_gpu: false,
                    n_parallel: 1, n_threads: threads, n_batch: batch, n_ubatch: batch,
                    warmup: false, ctx_shift: false, signal,
                    progressCallback: ({ loaded, total }) => {
                        if (total > 0 && !signal.aborted)
                            options.status?.('Loading Qwen · ' + Math.floor(loaded * 100 / total) + '%');
                    },
                });
                this.configuration = configuration;
            }
            signal.throwIfAborted();
            const runtime = this.runtime!;
            const activeThreads = runtime.getNumThreads();
            options.status?.(`Reading prompt on CPU · ${activeThreads} thread${activeThreads === 1 ? '' : 's'}`);
            let text = '';
            let timings: ResultTimings | undefined;
            await runtime.createChatCompletion({
                messages: options.messages, temperature: 0, max_tokens: options.maxTokens ?? 256,
                chat_template_kwargs: { enable_thinking: false }, cache_prompt: options.cachePrompt ?? true,
                stream: true, abortSignal: signal,
                onData: chunk => {
                    if (signal.aborted) return;
                    if (chunk.timings) timings = chunk.timings;
                    const delta = chunk.choices[0]?.delta.content;
                    if (delta) { text += delta; options.render?.(text); }
                },
            });
            signal.throwIfAborted();
            if (!text.trim()) throw new Error('Qwen finished without a text reply.');
            const info = runtime.getLoadedContextInfo();
            return { text, threads: activeThreads, context: info.n_ctx, batch: info.n_batch,
                microBatch: info.n_ubatch, warm, timings };
        } catch (error) {
            // A cancelled or failed native turn can leave a partially filled slot.
            await this.release();
            signal.throwIfAborted();
            throw error;
        }
    }
}
