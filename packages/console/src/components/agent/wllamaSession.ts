import { contextSections, fitChatContext, ContextBudgetError, browserTuning, type BrowserTuning, workspaceSampling, type WorkspaceGeneration } from '@frontbase/agent/control-plane';
import { Wllama, type ChatCompletionMessage, type ResultTimings } from '../../../wllama/index.mjs';
import { modelStorage, needsCompatibilityRuntime, safeModelError, modelErrors } from './modelStorage';
import { Wllama as CompatibilityRuntime } from '@wllama/wllama';
import compatibilityUrl from '@wllama/wllama-compat/wasm/wllama.wasm?url';
import wasmUrl from '../../../wllama/wllama.wasm?url';

import { browserModel, browserModels, qwenModel } from '@frontbase/agent/browser-models';
import { hasImageInput, type WllamaCompletion } from './wllamaCompletion';
import { loadLiquidVision } from './wllamaVision';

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

type ConversationSlot = { conversation: string; sharedPrefixTokens?: number };

// Only the native runtime knows how many tokens matched after chat templating.
// Keep the earliest confirmed boundary across consecutive hits so later appended
// turns cannot push the saved anchor past a prefix that was useful for an edit.
function confirmedPrefix(previous: number | undefined, timings: ResultTimings | undefined) {
    if (!timings) return undefined;
    const { cache_n: cached, prompt_n: added } = timings;
    if (!Number.isSafeInteger(cached) || cached <= 0 || !Number.isSafeInteger(added)
        || added <= 0 || cached + added > 4096) return undefined;
    return Math.min(previous ?? cached, cached);
}

/** One native slot and at most one inactive conversation snapshot, all in volatile memory. */
export class WllamaSession {
    private runtime?: Wllama;
    private configuration?: string;
    private projector?: string;
    private resident?: ConversationSlot;
    private snapshot?: { slot: ConversationSlot; state: Uint8Array };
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
            if (this.resident?.conversation === conversation) this.resident = undefined;
            if (this.snapshot?.slot.conversation === conversation) this.snapshot = undefined;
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
        if (this.resident?.conversation === conversation) return true;
        const restore = this.snapshot?.slot.conversation === conversation ? this.snapshot : undefined;
        if (restore) this.snapshot = undefined;
        if (this.resident) {
            const previous = this.resident;
            this.snapshot = undefined;
            try {
                const state = previous.sharedPrefixTokens
                    ? await runtime.saveSlotState(0, previous.sharedPrefixTokens)
                    : await runtime.saveSlotState(0);
                this.snapshot = { slot: previous, state };
            } catch {
                // A cold prefill remains valid when a browser cannot save native state.
            }
        }
        this.resident = undefined;
        if (restore) {
            try {
                const loaded = await runtime.restoreSlotState(restore.state, 0);
                if (!Number.isSafeInteger(loaded) || loaded < (restore.slot.sharedPrefixTokens ?? 1)) return false;
                this.resident = restore.slot;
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
        const tuning = browserTuning(options.completion?.tuning ?? (options.messages[0] as {tuning?: BrowserTuning} | undefined)?.tuning);
        const cores = navigator.hardwareConcurrency || 1;
        const threads = globalThis.crossOriginIsolated ? Math.min(options.threads ?? tuning.browserThreads ?? 6, cores) : 1;
        const batch = options.batch ?? 32;
        // Native startup probes a multi-token sequence for recurrent cache support.
        if (!Number.isInteger(batch) || batch < 32 || batch > options.context)
            throw new RangeError('wllama batch size must be between 32 tokens and the context window.');
        const pinned = browserModels.find(model => options.url === model.upstreamUrl
            || (typeof location !== 'undefined' && options.url === location.origin + model.path));
        const requested = options.completion?.model;
        const selected = pinned ?? (requested ? browserModel(requested) : undefined);
        if (requested && (!selected || requested !== selected.model)) throw new Error('Mismatched browser model.');
        const label = selected && selected.id !== 'qwen' ? selected.label : 'Qwen';
        const hasImages = hasImageInput(options.messages);
        const configuration = JSON.stringify([options.url, selected?.id, options.context, threads, batch]);
        // Keep vision warm for this decoder only. A shared host can switch
        // models between turns, even when the requesting tab does not.
        const projector = hasImages ? options.completion?.projectorUrl
            : this.configuration === configuration ? this.projector : undefined;
        if (hasImages && (!projector || (selected && !selected.projectorPath)))
            throw new Error('This browser model has no vision projector.');
        const compat = needsCompatibilityRuntime();
        const eligible = !compat && options.context === 4096 && !projector && typeof location !== 'undefined'
            && options.url === location.origin + qwenModel.path;
        const warm = configuration === this.configuration && projector === this.projector;
        const conversation = options.conversationId ?? 'private';
        try {
            if (!warm) {
                await this.release();
                signal.throwIfAborted();
                const storage = await modelStorage();
                signal.throwIfAborted();
                // The stock compatibility module uses load_req. Never pair it with
                // the custom load_fb1 bridge or fetch a fallback from a CDN.
                const Runtime = compat ? CompatibilityRuntime : Wllama;
                this.runtime = new Runtime({ default: compat ? compatibilityUrl : wasmUrl },
                    { suppressNativeLog: true, allowOffline: true, ...storage });
                this.runtime.setCompat(compat ? { wasm: compatibilityUrl } : null);
                options.status?.('Loading ' + label + ' on this device…');
                const params: NonNullable<Parameters<Wllama['loadModelFromUrl']>[1]> = {
                    // Keep the immutable same-origin weight download to one resumable stream.
                    connections: 1,
                    n_ctx: options.context, n_gpu_layers: 0, offload_kqv: false, token_embd_on_gpu: false, mmproj_offload: false,
                    n_parallel: 1, n_threads: threads, n_batch: batch, n_ubatch: batch,
                    frontbase_cache: eligible,
                    warmup: false, ctx_shift: false, signal,
                    progressCallback: ({ loaded, total }) => {
                        if (total > 0 && !signal.aborted)
                            options.status?.('Loading ' + label + ' · ' + Math.floor(loaded * 100 / total) + '%');
                    },
                };
                try {
                    if (selected?.id === 'vision') await loadLiquidVision(this.runtime, options.url, projector, params);
                    else await this.runtime.loadModelFromUrl(projector ? { url: options.url, mmprojUrl: projector } : options.url, params);
                } catch (error) {
                    signal.throwIfAborted();
                    throw safeModelError(error) ?? new Error(modelErrors.download);
                }
                this.configuration = configuration;
                this.projector = projector;
            }
            signal.throwIfAborted();
            const runtime = this.runtime!;
            const activeThreads = runtime.getNumThreads();
            options.status?.(`Reading prompt on CPU · ${activeThreads} thread${activeThreads === 1 ? '' : 's'}`);
            let text = '';
            let timings: ResultTimings | undefined;
            const sampling = workspaceSampling(options.completion?.generation ??
                (options.messages[0] as {generation?: WorkspaceGeneration} | undefined)?.generation);
            const output=sampling.maxOutputTokens ?? options.maxTokens ?? 256;
            const first=options.messages[0] as {contextLimits?: WllamaCompletion['contextLimits']} | undefined;
            const limits=options.completion?.contextLimits ?? first?.contextLimits;
            // Nano sometimes adds an invented condition in a second paragraph.
            // Only single-line lookups can safely stop at the first newline.
            const record=limits?.fragments?.length===1 ? limits.fragments[0] : undefined;
            const stops=[...(tuning.stopSequences ?? [])];
            const field=selected?.id==='nano' && record?.section==='working' && record.required && record.fieldRead &&
                !record.text.includes('\n');
            if((field || options.completion?.singleLine===true) && !options.completion?.tools?.length) stops.push('\n');
            const {messages,plan,measurement,fragmentCosts}=await fitChatContext(options.messages,{
                ...limits,window:Math.min(options.context,runtime.getLoadedContextInfo().n_ctx),output,
                modelId:selected?.model,template:pinned?.id==='nano'?'nano-text':undefined,
                tools:options.completion?.tools,signal,
                toolsActive:!!options.completion?.tools?.length && options.completion.tool_choice!=='none',
                countText:typeof runtime.tokenize==='function'
                    ? async text=>(await runtime.tokenize(text,{parseSpecial:false})).length : undefined,
            });
            options.status?.('Input '+plan.before+' → '+plan.used+' / '+plan.ceiling+' · '+measurement);
            if(options.completion?.inspectContext){
                // Fixed numeric fields only. No identifiers, inputs or excerpts cross the worker.
                options.status?.('Allocation '+[plan.window,plan.before,plan.used,plan.ceiling,plan.protectedTokens,
                    ...contextSections.flatMap(name=>{
                        const row=plan.sections.find(p=>p.section===name)!;
                        return [row.allocated,row.omitted];
                    })].join(','));
                limits?.fragments?.slice(0,32).forEach((item,i)=>{
                    options.status?.('Fragment '+[i,contextSections.indexOf(item.section),fragmentCosts[i],Number(!!item.required)].join(','));
                });
            }
            const canReuse=await this.selectConversation(runtime,conversation);
            const cachePrompt=(options.cachePrompt ?? tuning.reusePrefix ?? true) && canReuse;
            signal.throwIfAborted();
            await runtime.createChatCompletion({
                messages, temperature: sampling.temperature ?? 0,
                ...(tuning.browserTopK != null && { top_k: tuning.browserTopK }),
                ...(tuning.browserMinP != null && { min_p: tuning.browserMinP }),
                ...(stops.length && {stop:stops}),
                ...(tuning.browserRepetitionPenalty != null && { repeat_penalty: tuning.browserRepetitionPenalty }),
                ...(sampling.topP != null && {top_p:sampling.topP}),
                max_tokens: output,
                tools: options.completion?.tools, tool_choice: options.completion?.tool_choice,
                chat_template_kwargs: { enable_thinking: options.thinking === true && (!selected || selected.id === 'qwen') }, cache_prompt: cachePrompt,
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
            if (!options.completion && !text.trim()) throw new Error(label + ' finished without a text reply.');
            const sample=timings as ResultTimings|undefined;
            if(options.completion?.inspectContext && sample)
                options.status?.('Prefix '+sample.cache_n+','+sample.prompt_n);
            const info = runtime.getLoadedContextInfo();
            const compact = cachePrompt && eligible && info.n_ctx === 4096 && !info.has_image_input;
            this.resident = {
                conversation,
                sharedPrefixTokens: compact ? confirmedPrefix(this.resident?.sharedPrefixTokens, timings) : undefined,
            };
            return { text, threads: activeThreads, context: info.n_ctx, batch: info.n_batch,
                microBatch: info.n_ubatch, warm, timings, plan, measurement };
        } catch (error) {
            // Preflight has not selected or changed any conversation slot.
            if (error instanceof ContextBudgetError) throw error;
            // Native getResponse cancels and removes the pending request before it rejects.
            // Drop partially evaluated state without evicting an unrelated saved conversation.
            if (signal.aborted && this.configuration) {
                if (this.resident?.conversation === conversation) this.resident = undefined;
                signal.throwIfAborted();
            }
            await this.release();
            signal.throwIfAborted();
            throw error;
        }
    }
}
