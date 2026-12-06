// Node 22.18+. The fixture was generated with wllama 4.0.0, single-thread CPU,
// n_ctx=8192, createCompletion({prompt,max_tokens:4,temperature:0,logprobs:4}).
// GGUF SHA-256: bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517
// node test-parity.mjs model.gguf [oracle.json] [qwen35.wasm]
import assert from 'node:assert/strict';
import { open, readFile } from 'node:fs/promises';
import { readGguf, tensorBinding } from '../src/components/agent/zigGguf.ts';

const [modelPath, oraclePath = new URL('./oracle-qwen35.json', import.meta.url),
    wasmPath = new URL('./qwen35.wasm', import.meta.url)] = process.argv.slice(2);
if (!modelPath) throw new Error('Supply the path to the pinned Qwen3.5-0.8B Q4_K_M GGUF.');
const { instance } = await WebAssembly.instantiate(await readFile(wasmPath), {});
const engine = instance.exports;
const model = await open(modelPath);
try {
    const size = (await model.stat()).size;
    const header = Buffer.alloc(16 * 1024 * 1024);
    const headerRead = await model.read(header, 0, header.length, 0);
    const { dataStart, tensors } = readGguf(header.subarray(0, headerRead.bytesRead), size);
    const base = engine.reserve(size - dataStart);
    assert.ok(base > 0, 'could not reserve WASM model memory');
    const destination = new Uint8Array(engine.memory.buffer, base, size - dataStart);
    let copied = 0;
    while (copied < destination.length) {
        const { bytesRead } = await model.read(destination, copied, Math.min(1 << 22, destination.length - copied), dataStart + copied);
        assert.ok(bytesRead, 'truncated model weights');
        copied += bytesRead;
    }
    for (const tensor of tensors) {
        const binding = tensorBinding(tensor.name);
        assert.ok(binding, tensor.name);
        assert.equal(engine.registerTensor(...binding, base + tensor.offset - dataStart,
            tensor.type, tensor.dims[0], tensor.dims[1] ?? 1), 0, tensor.name);
    }
} finally {
    await model.close();
}

let steps = 0;
let topMatches = 0;
let worstDifference = 0;
const initialHeap = engine.memory.buffer.byteLength;
for (const sample of JSON.parse(await readFile(oraclePath, 'utf8'))) {
    assert.equal(engine.resetModel(8192), 0);
    const boundary = Math.ceil(sample.ids.length / 2);
    let next;
    for (const [i,id] of sample.ids.entries()) {
        next = engine.step(id, Number(i + 1 === sample.ids.length));
        assert.ok(next >= 0, 'failed prompt evaluation');
        if (steps === 0 && i === 0) {
            assert.equal(engine.memory.buffer.byteLength - initialHeap, 3 * 1024 * 1024,
                'the first 128 KV positions must grow the heap by exactly 3 MiB');
        }
        if (i + 1 === boundary) assert.equal(engine.savePromptState(), boundary);
    }
    const sequential = new Float32Array(engine.memory.buffer, engine.logitsPtr(), 248320).slice();
    // Replace the active live state with another chat before restoring the first.
    assert.equal(engine.selectCacheSlot(1), 0);
    assert.equal(engine.resetModel(8192), 0);
    assert.ok(engine.step(777, 0) >= 0);
    assert.equal(engine.savePromptState(), 1);
    const other = engine.step(778, 1);
    const otherLogits = new Float32Array(engine.memory.buffer, engine.logitsPtr(), 248320).slice();
    assert.equal(engine.selectCacheSlot(0), 0);
    assert.equal(engine.restorePromptState(), boundary);
    const suffix = sample.ids.slice(boundary);
    assert.ok(suffix.length > 0);
    new Uint32Array(engine.memory.buffer, engine.tokenBuffer(), 32).set(suffix);
    assert.equal(engine.prefill(suffix.length, 1), next);
    assert.deepEqual(new Float32Array(engine.memory.buffer,engine.logitsPtr(),248320),sequential,
        'checkpoint restore and batched suffix must match a cold run across all vocabulary logits');
    assert.equal(engine.selectCacheSlot(1), 0);
    assert.equal(engine.restorePromptState(), 1);
    assert.equal(engine.step(778, 1), other);
    assert.deepEqual(new Float32Array(engine.memory.buffer,engine.logitsPtr(),248320),otherLogits);
    engine.releaseCacheSlot(1);
    assert.equal(engine.restorePromptState(), -1);
    assert.equal(engine.selectCacheSlot(0), 0);
    assert.equal(engine.resetModel(8192), 0);
    assert.equal(engine.restorePromptState(), -1, 'reset invalidates the previous conversation');
    const prompt = new Uint32Array(engine.memory.buffer, engine.tokenBuffer(), 32);
    prompt.set(sample.ids);
    assert.equal(engine.prefill(sample.ids.length, 1), next, 'batch greedy result differs from step');
    assert.deepEqual(new Float32Array(engine.memory.buffer,engine.logitsPtr(),248320),sequential,
        'layer-batched prefill must produce identical next-token logits');
    const expected = sample.answer.logprobs.content;
    for (const [i, token] of expected.entries()) {
        const logits = new Float32Array(engine.memory.buffer, engine.logitsPtr(), 248320);
        const max = logits[next];
        let mass = 0;
        for (const logit of logits) mass += Math.exp(logit - max);
        const normalizer = max + Math.log(mass);
        for (const reference of token.top_logprobs) {
            const difference = Math.abs(logits[reference.id] - normalizer - reference.logprob);
            worstDifference = Math.max(worstDifference, difference);
        }
        console.log(JSON.stringify({ prompt: sample.prompt, step: i + 1, actual: next, reference: token.id }));
        steps++;
        if (next === token.id) topMatches++;
        // Use the same reference prefix on both engines even after a close tie.
        if (i + 1 < expected.length) next = engine.step(token.id, 1);
        assert.ok(next >= 0, 'failed decode');
    }
}
console.log(JSON.stringify({ steps, topMatches, worstTopFourLogprobDifference: worstDifference }));
assert.ok(steps > 0);
assert.equal(topMatches, steps, 'greedy token differs from reference');
