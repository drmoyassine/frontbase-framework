import { readGguf, tensorBinding } from './zigGguf';
import { QwenTokenizer } from './zigTokenizer';
import type { ZigTurn } from './zigTokenizer';

export interface ZigMetrics {
    promptTokens: number;
    cachedPromptTokens: number;
    generatedTokens: number;
    decodeSteps: number;
    prefillMs: number;
    decodeMs: number;
    threads: number;
    warm: boolean;
    threadJobs?: number[];
    outputTokenIds?: number[];
    stopTokenId?: number;
    cacheStats?: ReturnType<typeof zigCacheStats>;
}
export type ZigEvent =
    | { kind: 'status' | 'delta' | 'error'; text: string }
    | { kind: 'ready'; promptTokens: number; cachedPromptTokens: number; threads: number }
    | ({ kind: 'done' } & ZigMetrics);

type Backend = {
    memory: WebAssembly.Memory;
    reserve(bytes: number): number;
    registerTensor(layer: number, slot: number, ptr: number, type: number, columns: number, rows: number): number;
    resetModel(context: number): number;
    setFastMode?(mode: number): number;
    savePromptState(): number;
    restorePromptState(): number;
    selectCacheSlot(id: number): number;
    releaseCacheSlot(id: number): void;
    kvPageBytes(): number;
    kvReservedPages(): number;
    kvFreePages(): number;
    slotPages(id: number): number;
    slotPositions(id: number): number;
    slotCheckpoint(id: number): number;
    checkpointBufferBytes(): number;
    modelAllocationCount(): number;
    modelAllocationBytes(): number;
    tokenBuffer(): number;
    prefill(count: number, logits: number): number;
    step(token: number, logits: number): number;
};

type ChatCheckpoint = { slot: number; context: number; fast256?: boolean; tokens?: number[] };
interface LoadedModel {
    backend: Backend;
    tokenizer: Pick<QwenTokenizer, 'chat' | 'tokenBytes' | 'endTokens' | 'reasoningEndTokens'>;
    generationSuffixLength: number;
    conversations?: Map<string, ChatCheckpoint>;
}

export function releaseZigConversation(model: LoadedModel, owner: string) {
    const chat = model.conversations?.get(owner);
    if (!chat) return;
    model.backend.releaseCacheSlot(chat.slot);
    model.conversations!.delete(owner);
}

export function zigCacheStats({ backend }: LoadedModel) {
    const pageBytes = backend.kvPageBytes();
    const slots = [0, 1].map(id => ({
        positions: backend.slotPositions(id), checkpointTokens: backend.slotCheckpoint(id),
        liveKvBytes: backend.slotPositions(id) * (pageBytes / 128), ownedPageBytes: backend.slotPages(id) * pageBytes,
    }));
    return { slots, reservedKvBytes: backend.kvReservedPages() * pageBytes, reusableKvBytes: backend.kvFreePages() * pageBytes,
        checkpointBufferBytes: backend.checkpointBufferBytes(), wasmHeapBytes: backend.memory.buffer.byteLength,
        modelAllocations: backend.modelAllocationCount(), modelBytes: backend.modelAllocationBytes() };
}

export async function loadZigModel(instance: WebAssembly.Instance, weights: Blob): Promise<LoadedModel> {
    // This adapter is bound to the immutable Q4_K_M asset and its exact tensor layout.
    if (weights.size !== 532_517_120) throw new Error('Expected the complete Qwen3.5-0.8B Q4_K_M weights.');
    const header = new Uint8Array(await weights.slice(0, 16 * 1024 * 1024).arrayBuffer());
    const { metadata, tensors, dataStart } = readGguf(header, weights.size);
    if (metadata.get('general.architecture') !== 'qwen35' || metadata.get('tokenizer.ggml.pre') !== 'qwen35'
        || metadata.get('qwen35.block_count') !== 24 || metadata.get('qwen35.embedding_length') !== 1024) {
        throw new Error('Unsupported GGUF architecture.');
    }
    const vocab = metadata.get('tokenizer.ggml.tokens');
    const merges = metadata.get('tokenizer.ggml.merges');
    if (!Array.isArray(vocab) || vocab.length !== 248320 || !vocab.every(x => typeof x === 'string') ||
        !Array.isArray(merges) || !merges.every(x => typeof x === 'string')) {
        throw new Error('Invalid Qwen tokenizer metadata.');
    }
    const tokenizer = new QwenTokenizer(vocab as string[], merges as string[]);
    const backend = instance.exports as unknown as Backend;
    const base = backend.reserve(weights.size - dataStart);
    if (!base) throw new Error('Insufficient WASM memory for Qwen weights.');
    // Stream directly from cached storage into the WASM allocation, avoiding a second full-model copy.
    const target = new Uint8Array(backend.memory.buffer, base, weights.size - dataStart);
    const reader = weights.slice(dataStart).stream().getReader();
    let copied = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            target.set(value, copied);
            copied += value.length;
        }
    } finally {
        reader.releaseLock();
    }
    if (copied !== target.length) throw new Error('Incomplete Qwen weights.');
    for (const t of tensors) {
        const binding = tensorBinding(t.name);
        if (!binding || t.dims.length > 2 ||
            backend.registerTensor(...binding, base + (t.offset - dataStart), t.type, t.dims[0], t.dims[1] ?? 1) < 0) {
            throw new Error('Unsupported Qwen tensor: ' + t.name);
        }
    }
    return { backend, tokenizer, generationSuffixLength: tokenizer.chat([]).length };
}

export function runZigTurn(
    model: LoadedModel, messages: ZigTurn[],
    context: number, maxTokens: number, threads: number, warm: boolean, send: (event: ZigEvent) => void,
    conversationId?: string, cancelled?: () => boolean,
    fast256 = false,
) {
    if (cancelled?.()) throw new DOMException('Cancelled', 'AbortError');
    if (![4096, 8192, 32768].includes(context)) throw new Error('Unsupported context size.');
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 1024) throw new Error('Unsupported generation limit.');
    const { backend, tokenizer } = model;
    const prompt = tokenizer.chat(messages);
    if (!prompt.length || prompt.length >= context) throw new Error('The prompt exceeds the selected context window.');
    // Historic assistant messages use a different template from the suffix that
    // starts generation. Only the transcript preceding that suffix is immutable.
    const thinking = messages[0]?.thinking === true;
    const suffix = thinking ? tokenizer.chat([], true).length : model.generationSuffixLength;
    const historyEnd = conversationId ? prompt.length - suffix : 0;
    const chats: Map<string, ChatCheckpoint> = model.conversations ??= new Map();
    let chat = conversationId ? chats.get(conversationId) : undefined;
    if (!chat && chats.size === 2) releaseZigConversation(model, chats.keys().next().value!);
    chat ??= { slot: [...chats.values()].some(c => c.slot === 0) ? 1 : 0, context };
    if (conversationId) {
        chats.delete(conversationId);
        chats.set(conversationId, chat);
    }
    const slot = chat.slot;
    if (backend.selectCacheSlot(slot) !== 0) throw new Error('Could not select the Zig conversation.');
    const checkCancelled = () => {
        if (!cancelled?.()) return;
        if (conversationId) releaseZigConversation(model, conversationId);
        else backend.releaseCacheSlot(slot);
        throw new DOMException('Cancelled', 'AbortError');
    };
    const saved = chat.tokens;
    chat.tokens = undefined;
    let cachedPromptTokens = 0;
    if (saved && chat.fast256 === fast256 && chat.context === context && saved.length <= historyEnd
        && saved.every((id, i) => id === prompt[i])
        && (backend.setFastMode?.(Number(fast256)) ?? 0) === 0 && backend.restorePromptState() === saved.length) {
        cachedPromptTokens = saved.length;
    } else if (backend.resetModel(context) < 0) {
        throw new Error('Could not initialize the selected Zig context.');
    }
    if (backend.setFastMode ? backend.setFastMode(Number(fast256)) !== 0 : fast256) {
        throw new Error('This Zig module cannot use the selected 256-value scaling mode.');
    }
    chat.fast256 = fast256;
    send({ kind: 'ready', promptTokens: prompt.length, cachedPromptTokens, threads });

    const start = performance.now();
    const buffer = backend.tokenBuffer();
    let next = -1;
    let lastUpdate = -Infinity;
    let checkpoint = cachedPromptTokens > 0 && cachedPromptTokens === historyEnd ? saved : undefined;
    for (let position = cachedPromptTokens; position < prompt.length;) {
        checkCancelled();
        if (performance.now() - lastUpdate > 500) {
            send({ kind: 'status', text: 'Reading prompt on CPU · ' + position + '/' + prompt.length });
            lastUpdate = performance.now();
        }
        const end = position < historyEnd ? historyEnd : prompt.length;
        const count = Math.min(32, end - position);
        // KV allocation may grow memory during prefill. Reacquire the view each batch.
        new Uint32Array(backend.memory.buffer, buffer, count).set(prompt.slice(position, position + count));
        next = backend.prefill(count, Number(position + count === prompt.length));
        if (next < 0) throw new Error('Zig could not evaluate the input tokens.');
        position += count;
        if (position === historyEnd && conversationId && backend.savePromptState() === position) {
            checkpoint = prompt.slice(0, position);
        }
    }
    const prefillMs = performance.now() - start;
    const limit = Math.min(maxTokens, context - prompt.length);
    const decoder = new TextDecoder();
    let generatedTokens = 0;
    let decodeSteps = 0;
    let decodeMs = 0;
    const outputTokenIds: number[] = [];
    let waitingForAnswer = thinking;
    let pending = '';
    const reasoningBudget = Math.min(128, Math.floor(limit / 2));
    let forcedSuffix: number[] = [];
    while (generatedTokens < limit) {
        checkCancelled();
        if (waitingForAnswer && (generatedTokens >= reasoningBudget || tokenizer.endTokens.has(next))) {
            forcedSuffix = tokenizer.reasoningEndTokens();
            if (limit - generatedTokens <= forcedSuffix.length) break;
            send({kind:'status', text:'Finishing reasoning and generating the answer…'});
        }
        if (forcedSuffix.length) next = forcedSuffix.shift()!;
        else if (tokenizer.endTokens.has(next)) break;
        outputTokenIds.push(next);
        const text = decoder.decode(tokenizer.tokenBytes(next), { stream: true });
        if (waitingForAnswer) {
            pending += text;
            const end = pending.indexOf('</think>');
            if (end >= 0) {
                waitingForAnswer = false;
                const visible = pending.slice(end + 8).trimStart();
                if (visible) send({ kind: 'delta', text: visible });
            }
            pending = pending.slice(-7);
        } else if (text) send({ kind: 'delta', text });
        generatedTokens++;
        if (generatedTokens < limit) {
            checkCancelled();
            const begin = performance.now();
            next = backend.step(next, 1);
            decodeMs += performance.now() - begin;
            decodeSteps++;
            if (next < 0) throw new Error('Zig could not evaluate the generated token.');
        }
    }
    if (waitingForAnswer) throw new Error('Reasoning used the turn budget before an answer. Try a shorter prompt or direct mode.');
    const tail = decoder.decode();
    if (tail) send({ kind: 'delta', text: tail });
    checkCancelled();
    chat.context = context;
    chat.tokens = checkpoint;
    send({ kind: 'done', promptTokens: prompt.length, cachedPromptTokens, generatedTokens, decodeSteps, prefillMs, decodeMs,
        threads, warm, outputTokenIds, stopTokenId: tokenizer.endTokens.has(next) ? next : undefined, cacheStats: zigCacheStats(model) });
}
