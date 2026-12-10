import { Wllama, type ChatCompletionMessage, type ResultTimings } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';

import type { WllamaCompletion } from './wllamaCompletion';

type TurnOptions = {
    completion?: WllamaCompletion;
    url: string;
    context: number;
    thinking?: boolean;
    messages: ChatCompletionMessage[];
    signal: AbortSignal;
    threads?: number;
    batch?: number;
    maxTokens?: number;
    cachePrompt?: boolean;
    conversationId?: string;
    status?: (value: string) => void;
    render?: (text: string) => void;
};

/** One native slot and at most one inactive conversation snapshot, all in volatile memory. */
export class WllamaSession {
    private runtime?: Wllama;
    private configuration?: string;
    private projector?: string;
    private resident?: string;
    private snapshot?: { conversation: string; state: Uint8Array };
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

    releaseConversation(conversation: string) {
        this.pending = this.pending.then(() => {
            if (this.resident === conversation) this.resident = undefined;
            if (this.snapshot?.conversation === conversation) this.snapshot = undefined;
        });
        return this.pending;
    }

    private async release() {
        const runtime = this.runtime;
        this.runtime = undefined;
        this.configuration = undefined;
        this.projector = undefined;
        this.resident = undefined;
        this.snapshot = undefined;
        await runtime?.exit();
    }

    private async selectConversation(runtime: Wllama, conversation: string): Promise<boolean> {
        if (this.resident === conversation) return true;
        const restore = this.snapshot?.conversation === conversation ? this.snapshot : undefined;
        if (restore) this.snapshot = undefined;
        if (this.resident) {
            const previous = this.resident;
            this.snapshot = undefined;
            try {
                const state = await runtime.saveSlotState(0);
                this.snapshot = { conversation: previous, state };
            } catch {
                // A cold prefill remains valid when a browser cannot save native state.
            }
        }
        this.resident = undefined;
        if (restore) {
            try {
                await runtime.restoreSlotState(restore.state, 0);
                this.resident = conversation;
                return true;
            } catch {
                // The next request overwrites an unrestorable slot with cache_prompt:false.
            }
        }
        return false;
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
        const hasImages = options.messages.some(message => message.role === 'user'
            && Array.isArray(message.content) && message.content.some(part => part.type === 'image'));
        const projector = hasImages ? options.completion?.projectorUrl : this.projector;
        if (hasImages && !projector) throw new Error('This Qwen session has no vision projector.');
        const configuration = JSON.stringify([options.url, options.context, threads, batch, projector]);
        const warm = configuration === this.configuration;
        const conversation = options.conversationId ?? 'private';
        try {
            if (!warm) {
                await this.release();
                signal.throwIfAborted();
                this.runtime = new Wllama({ default: wasmUrl }, { suppressNativeLog: true, allowOffline: true });
                options.status?.('Loading Qwen on this device…');
                await this.runtime.loadModelFromUrl(projector ? { url: options.url, mmprojUrl: projector } : options.url, {
                    n_ctx: options.context, n_gpu_layers: 0, offload_kqv: false, token_embd_on_gpu: false, mmproj_offload: false,
                    n_parallel: 1, n_threads: threads, n_batch: batch, n_ubatch: batch,
                    warmup: false, ctx_shift: false, signal,
                    progressCallback: ({ loaded, total }) => {
                        if (total > 0 && !signal.aborted)
                            options.status?.('Loading Qwen · ' + Math.floor(loaded * 100 / total) + '%');
                    },
                });
                this.configuration = configuration;
                this.projector = projector;
            }
            signal.throwIfAborted();
            const runtime = this.runtime!;
            const canReuse = await this.selectConversation(runtime, conversation);
            signal.throwIfAborted();
            const activeThreads = runtime.getNumThreads();
            options.status?.(`Reading prompt on CPU · ${activeThreads} thread${activeThreads === 1 ? '' : 's'}`);
            let text = '';
            let timings: ResultTimings | undefined;
            await runtime.createChatCompletion({
                messages: options.messages, temperature: 0, max_tokens: options.maxTokens ?? 256,
                tools: options.completion?.tools, tool_choice: options.completion?.tool_choice,
                chat_template_kwargs: { enable_thinking: options.thinking === true }, cache_prompt: (options.cachePrompt ?? true) && canReuse,
                stream: true, abortSignal: signal,
                onData: chunk => {
                    if (signal.aborted) return;
                    if (chunk.timings) timings = chunk.timings;
                    const delta = chunk.choices[0]?.delta.content;
                    if (delta) text += delta;
                    if (options.completion) options.render?.(JSON.stringify(chunk));
                    else if (delta) options.render?.(text);
                },
            });
            signal.throwIfAborted();
            if (!options.completion && !text.trim()) throw new Error('Qwen finished without a text reply.');
            this.resident = conversation;
            const info = runtime.getLoadedContextInfo();
            return { text, threads: activeThreads, context: info.n_ctx, batch: info.n_batch,
                microBatch: info.n_ubatch, warm, timings };
        } catch (error) {
            // Native getResponse cancels and removes the pending request before it rejects.
            // Drop partially evaluated state without evicting an unrelated saved conversation.
            if (signal.aborted && this.configuration) {
                if (this.resident === conversation) this.resident = undefined;
                signal.throwIfAborted();
            }
            await this.release();
            signal.throwIfAborted();
            throw error;
        }
    }
}
