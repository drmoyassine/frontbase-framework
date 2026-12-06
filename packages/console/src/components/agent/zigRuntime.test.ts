import { describe, expect, it, vi } from 'vitest';
import { runZigTurn } from './zigRuntime';
import type { ZigEvent } from './zigRuntime';

function fixture(ids: number[], predicted = [65, 66, 99]) {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 4 });
    const batches: number[][] = [];
    const logitsFlags: number[] = [];
    let index = 0;
    const backend = {
        memory, reserve: vi.fn(), registerTensor: vi.fn(), tokenBuffer: () => 0,
        setFastMode: vi.fn((_mode: number) => 0),
        resetModel: vi.fn(() => { index = 0; return 0; }),
        prefill: (count: number, logits: number) => {
            logitsFlags.push(logits);
            batches.push(Array.from(new Uint32Array(memory.buffer, 0, count)));
            if (batches.length <= 2) memory.grow(1);
            return logits ? predicted[index++] : 0;
        },
        step: vi.fn(() => predicted[index++]),
    };
    const tokenizer = { chat: () => ids, tokenBytes: (id: number) => Uint8Array.of(id), endTokens: new Set([99]) };
    const events: ZigEvent[] = [];
    return { model: { backend, tokenizer }, events, batches, logitsFlags };
}

describe('Zig inference phases', () => {
    it('passes every prompt token once in batches, requesting logits at the last token only', () => {
        const ids = Array.from({ length: 65 }, (_, i) => i + 1);
        const { model, events, batches, logitsFlags } = fixture(ids);
        runZigTurn(model, [], 4096, 5, 6, true, e => events.push(e));
        expect(batches.map(ids => ids.length)).toEqual([32, 32, 1]);
        expect(batches.flat()).toEqual(ids);
        expect(logitsFlags).toEqual([0, 0, 1]);
        expect(events.filter(e => e.kind === 'delta')).toEqual([{ kind: 'delta', text: 'A' }, { kind: 'delta', text: 'B' }]);
        expect(events.at(-1)).toMatchObject({ kind: 'done', threads: 6, warm: true, promptTokens: 65, generatedTokens: 2, decodeSteps: 2 });
    });

    it('applies each arithmetic mode after resetting the warm sequence, before prefill', () => {
        const { model, events } = fixture([1]);
        const steps: string[] = [];
        const backend = model.backend;
        const original = backend.prefill;
        backend.resetModel.mockImplementation(() => { steps.push('reset'); return 0; });
        backend.setFastMode.mockImplementation(mode => { steps.push('mode ' + mode); return 0; });
        backend.prefill = (count, logits) => { steps.push('prefill'); return original(count, logits); };
        for (const fast of [false, true, false]) runZigTurn(model, [], 4096, 1, 1, true, e => events.push(e), fast);
        expect(steps).toEqual(['reset', 'mode 0', 'prefill', 'reset', 'mode 1', 'prefill', 'reset', 'mode 0', 'prefill']);
    });

    it('preserves ordinary inference on older modules and rejects an unsupported fast turn', () => {
        const { model } = fixture([1]);
        const legacy = { ...model, backend: { ...model.backend, setFastMode: undefined } };
        expect(() => runZigTurn(legacy, [], 4096, 1, 1, true, vi.fn())).not.toThrow();
        expect(() => runZigTurn(legacy, [], 4096, 1, 1, true, vi.fn(), true)).toThrow('256-value scaling');
    });

    it('starts a fresh sequence for every turn on the same model, including context switches', () => {
        const { model, events } = fixture([1]);
        for (const ctx of [4096, 32768]) runZigTurn(model, [], ctx, 1, 1, true, e => events.push(e));
        expect(model.backend.resetModel.mock.calls).toEqual([[4096], [32768]]);
        expect(events.flatMap(e => e.kind === 'delta' ? [e.text] : [])).toEqual(['A', 'A']);
        expect(events.at(-1)).toMatchObject({ generatedTokens: 1, decodeSteps: 0, decodeMs: 0 });
    });
});
