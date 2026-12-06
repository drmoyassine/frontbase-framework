import { readGguf, tensorBinding } from './zigGguf';
import { QwenTokenizer } from './zigTokenizer';
import type { ZigTurn } from './zigTokenizer';

export interface ZigMetrics {
    promptTokens: number;
    generatedTokens: number;
    decodeSteps: number;
    prefillMs: number;
    decodeMs: number;
    threads: number;
    warm: boolean;
    threadJobs?: number[];
}
export type ZigEvent =
    | { kind: 'status' | 'delta' | 'error'; text: string }
    | { kind: 'ready'; promptTokens: number; threads: number }
    | ({ kind: 'done' } & ZigMetrics);

type Backend = {
    memory: WebAssembly.Memory;
    reserve(bytes: number): number;
    registerTensor(layer: number, slot: number, ptr: number, type: number, columns: number, rows: number): number;
    resetModel(context: number): number;
    setFastMode?(mode: number): number;
    tokenBuffer(): number;
    prefill(count: number, logits: number): number;
    step(token: number, logits: number): number;
};

interface LoadedModel {
    backend: Backend;
    tokenizer: Pick<QwenTokenizer, 'chat' | 'tokenBytes' | 'endTokens'>;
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
    return { backend, tokenizer };
}

export function runZigTurn(
    { backend, tokenizer }: LoadedModel, messages: ZigTurn[],
    context: number, maxTokens: number, threads: number, warm: boolean, send: (event: ZigEvent) => void,
    fast256 = false,
) {
    if (![4096, 8192, 32768].includes(context)) throw new Error('Unsupported context size.');
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 256) throw new Error('Unsupported generation limit.');
    const prompt = tokenizer.chat(messages);
    if (!prompt.length || prompt.length >= context) throw new Error('The prompt exceeds the selected context window.');
    if (backend.resetModel(context) < 0) throw new Error('Could not initialize the selected Zig context.');
    // An older module can still serve the original mode. Never silently run an opt-in fast turn on it.
    if (backend.setFastMode ? backend.setFastMode(Number(fast256)) !== 0 : fast256) {
        throw new Error('This Zig module cannot use the selected 256-value scaling mode.');
    }
    send({ kind: 'ready', promptTokens: prompt.length, threads });

    const start = performance.now();
    const buffer = backend.tokenBuffer();
    let next = -1;
    let lastUpdate = -Infinity;
    for (let position = 0; position < prompt.length; position += 32) {
        if (performance.now() - lastUpdate > 500) {
            send({ kind: 'status', text: 'Reading prompt on CPU · ' + position + '/' + prompt.length });
            lastUpdate = performance.now();
        }
        const count = Math.min(32, prompt.length - position);
        // KV allocation may grow memory during prefill. Reacquire the view each batch.
        new Uint32Array(backend.memory.buffer, buffer, count).set(prompt.slice(position, position + count));
        next = backend.prefill(count, Number(position + count === prompt.length));
        if (next < 0) throw new Error('Zig could not evaluate the input tokens.');
    }
    const prefillMs = performance.now() - start;
    const limit = Math.min(maxTokens, context - prompt.length);
    const decoder = new TextDecoder();
    let generatedTokens = 0;
    let decodeSteps = 0;
    let decodeMs = 0;
    while (generatedTokens < limit && !tokenizer.endTokens.has(next)) {
        const text = decoder.decode(tokenizer.tokenBytes(next), { stream: true });
        if (text) send({ kind: 'delta', text });
        generatedTokens++;
        if (generatedTokens < limit) {
            const begin = performance.now();
            next = backend.step(next, 1);
            decodeMs += performance.now() - begin;
            decodeSteps++;
            if (next < 0) throw new Error('Zig could not evaluate the generated token.');
        }
    }
    const tail = decoder.decode();
    if (tail) send({ kind: 'delta', text: tail });
    send({ kind: 'done', promptTokens: prompt.length, generatedTokens, decodeSteps, prefillMs, decodeMs, threads, warm });
}
