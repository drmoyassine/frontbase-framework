import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import type { MiniLMJob } from './miniLM';
import { createToolRanker, pooledEmbedding } from './miniLMRanking';

ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { mjs, wasm };
ort.env.logLevel = 'error';

async function loadRanker({encoder, tokenizer}: NonNullable<MiniLMJob['assets']>) {
    const parser = new Tokenizer(JSON.parse(new TextDecoder().decode(tokenizer)), {});
    const session = await ort.InferenceSession.create(new Uint8Array(encoder), { executionProviders: ['wasm'] });
    return createToolRanker(async text => {
        const ids = parser.encode(text, {add_special_tokens: true}).ids;
        if (!ids.length || ids.length > 128) throw new Error('MiniLM input outside retrieval budget');
        const tensor = (values: BigInt64Array) => new ort.Tensor('int64', values, [1, ids.length]);
        const inputs = {
            input_ids: tensor(BigInt64Array.from(ids, BigInt)),
            attention_mask: tensor(new BigInt64Array(ids.length).fill(1n)),
            token_type_ids: tensor(new BigInt64Array(ids.length)),
        };
        const output = await session.run(inputs);
        const hidden = output[session.outputNames[0]].data;
        if (!(hidden instanceof Float32Array)) throw new Error('Invalid MiniLM output');
        return pooledEmbedding(hidden, ids.length);
    });
}

let rank: ReturnType<typeof createToolRanker> | undefined;
self.onmessage = async ({ data }: MessageEvent<MiniLMJob>) => {
    try {
        if (!rank && data.assets) rank = await loadRanker(data.assets);
        if (!rank) throw new Error('Missing MiniLM assets');
        self.postMessage(await rank(data.query, data.tools));
    } catch {
        // The caller releases the worker and keeps its original tool catalog.
        self.postMessage([]);
    }
};
