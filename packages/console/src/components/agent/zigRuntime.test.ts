import { describe, expect, it, vi } from 'vitest';
import { releaseZigConversation, runZigTurn } from './zigRuntime';
import type { ZigEvent } from './zigRuntime';

function fixture(ids: number[], predicted = [65, 66, 99]) {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 4 });
    const batches: number[][] = [];
    const logitsFlags: number[] = [];
    let index = 0;
    const backend = {
        memory, reserve: vi.fn(), registerTensor: vi.fn(), tokenBuffer: () => 0,
        setFastMode: vi.fn((_mode: number) => 0),
        selectCacheSlot: vi.fn((_id: number) => 0), releaseCacheSlot: vi.fn((_id: number) => {}),
        kvPageBytes: () => 3145728, kvReservedPages: () => 1, kvFreePages: () => 0,
        slotPages: (_id: number) => 0, slotPositions: (_id: number) => 0, slotCheckpoint: (_id: number) => 0,
        checkpointBufferBytes: () => 0, modelAllocationCount: () => 1, modelAllocationBytes: () => 100,
        savePromptState: vi.fn(() => -1), restorePromptState: vi.fn(() => -1),
        resetModel: vi.fn(() => { index = 0; return 0; }),
        prefill: (count: number, logits: number) => {
            logitsFlags.push(logits);
            batches.push(Array.from(new Uint32Array(memory.buffer, 0, count)));
            if (memory.buffer.byteLength < 3 * 65536) memory.grow(1);
            return logits ? predicted[index++] : 0;
        },
        step: vi.fn(() => predicted[index++]),
    };
    const tokenizer = { chat: () => ids, tokenBytes: (id: number) => id === 42 ? new TextEncoder().encode('</think>') : Uint8Array.of(id),
        reasoningEndTokens: () => [42, 10], endTokens: new Set([99]) };
    const events: ZigEvent[] = [];
    return { model: { backend, tokenizer, generationSuffixLength: 1 }, events, batches, logitsFlags };
}

describe('Zig inference phases', () => {
    it('reserves visible-answer tokens when reasoning does not end naturally', () => {
        const {model, events} = fixture([1], Array(16).fill(65));
        runZigTurn(model, [{role:'system',content:'test',thinking:true}],4096,10,1,true,e=>events.push(e));
        expect(events.filter(e=>e.kind==='delta').map(e=>e.text).join('')).toBe('\nAAA');
        expect(events.at(-1)).toMatchObject({generatedTokens:10});
    });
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
        for (const fast of [false, true, false]) runZigTurn(model, [], 4096, 1, 1, true, e => events.push(e), undefined, undefined, fast);
        expect(steps).toEqual(['reset', 'mode 0', 'prefill', 'reset', 'mode 1', 'prefill', 'reset', 'mode 0', 'prefill']);
    });

    it('preserves ordinary inference on older modules and rejects an unsupported fast turn', () => {
        const { model } = fixture([1]);
        const legacy = { ...model, backend: { ...model.backend, setFastMode: undefined } };
        expect(() => runZigTurn(legacy, [], 4096, 1, 1, true, vi.fn())).not.toThrow();
        expect(() => runZigTurn(legacy, [], 4096, 1, 1, true, vi.fn(), undefined, undefined, true)).toThrow('256-value scaling');
    });

    it('starts a fresh sequence for every turn on the same model, including context switches', () => {
        const { model, events } = fixture([1]);
        for (const ctx of [4096, 32768]) runZigTurn(model, [], ctx, 1, 1, true, e => events.push(e));
        expect(model.backend.resetModel.mock.calls).toEqual([[4096], [32768]]);
        expect(events.flatMap(e => e.kind === 'delta' ? [e.text] : [])).toEqual(['A', 'A']);
        expect(events.at(-1)).toMatchObject({ generatedTokens: 1, decodeSteps: 0, decodeMs: 0 });
    });

    it('reuses each chat across A/B/A and invalidates the prefix when its Zig arithmetic changes', () => {
        const {model,events} = fixture([10,11,12,98]);
        model.backend.savePromptState.mockReturnValue(3);
        model.backend.restorePromptState.mockReturnValue(3);
        for (const [owner, fast] of [['A',false], ['B',true], ['A',false], ['A',true], ['B',true]] as const) {
            runZigTurn(model, [], 4096, 1, 1, true, e => events.push(e), owner, undefined, fast);
        }
        expect(events.filter(e => e.kind === 'done').map(e => e.cachedPromptTokens)).toEqual([0,0,3,0,3]);
    });

    it('restores only the matching conversation prefix and re-evaluates the rendered assistant transcript', () => {
        const ids = [10, 11, 12, 98];
        const { model, events, batches } = fixture(ids, [65, 66, 67, 68, 69]);
        let saved = 0;
        model.backend.savePromptState.mockImplementation(() => saved = ids.length - 1);
        model.backend.restorePromptState.mockImplementation(() => saved);
        const turn = (owner: string, ctx = 4096) => {
            batches.length = 0;
            runZigTurn(model, [], ctx, 1, 1, true, e => events.push(e), owner);
            return batches.flat();
        };
        expect(turn('A')).toEqual([10, 11, 12, 98]);
        // The generation marker 98 is absent from the historical assistant turn;
        // token 65 was emitted at maxTokens=1 but the native model never stepped it.
        ids.splice(3, 1, 65, 20, 21, 98);
        expect(turn('A')).toEqual([65, 20, 21, 98]);
        expect(events.at(-1)).toMatchObject({ cachedPromptTokens: 3 });
        expect(turn('A')).toEqual([98]);
        expect(turn('B')).toEqual(ids);
        expect(events.at(-1)).toMatchObject({ cachedPromptTokens: 0 });
        ids[1] = 42;
        expect(turn('B')).toEqual(ids);
        expect(turn('B', 8192)).toEqual(ids);
        expect(model.backend.resetModel).toHaveBeenCalledTimes(4);
    });

    it('completes cold when a checkpoint will not fit, and never shares a damaged checkpoint', () => {
        const { model, events, batches } = fixture([1, 2, 98]);
        const turn = () => runZigTurn(model, [], 4096, 1, 1, true, e => events.push(e), 'A');
        turn();
        turn();
        expect(model.backend.restorePromptState).not.toHaveBeenCalled();
        model.backend.savePromptState.mockReturnValue(2);
        model.backend.restorePromptState.mockReturnValue(2);
        turn();
        expect(() => runZigTurn(model, [], 4096, 1, 1, true, e => {
            if (e.kind === 'delta') throw new Error('closed port');
        }, 'A')).toThrow('closed port');
        batches.length = 0;
        turn();
        expect(batches.flat()).toEqual([1, 2, 98]);
        expect(events.at(-1)).toMatchObject({ cachedPromptTokens: 0 });
    });

    it('resumes two interleaved owners, evicts the least recently used and forgets a closed chat', () => {
        const ids = [11, 98];
        const { model, events } = fixture(ids);
        let selected = 0;
        const saved = [0, 0];
        model.backend.selectCacheSlot.mockImplementation(id => { selected = id; return 0; });
        model.backend.releaseCacheSlot.mockImplementation(id => { saved[id] = 0; });
        model.backend.savePromptState.mockImplementation(() => saved[selected] = ids.length - 1);
        model.backend.restorePromptState.mockImplementation(() => saved[selected]);
        const turn = (owner: string, prefix: number[]) => {
            ids.splice(0, ids.length, ...prefix, 98);
            runZigTurn(model, [], 4096, 1, 1, true, e => events.push(e), owner);
            const done = events.at(-1);
            expect(done?.kind).toBe('done');
            return done?.kind === 'done' ? done.cachedPromptTokens : -1;
        };
        expect(turn('A', [11])).toBe(0);
        expect(turn('B', [21])).toBe(0);
        expect(turn('A', [11, 12])).toBe(1);
        expect(turn('B', [21, 22])).toBe(1);
        expect(turn('C', [31])).toBe(0);
        expect(turn('B', [21, 22, 23])).toBe(2);
        expect(turn('A', [11, 12])).toBe(0);
        releaseZigConversation(model, 'A');
        expect(turn('A', [11, 12, 13])).toBe(0);
        // A matching JS prefix must also have a valid native slot after eviction under memory pressure.
        saved[1] = 0;
        saved[0] = 0;
        expect(turn('B', [21, 22, 23])).toBe(0);
    });

    it('cancels between native calls while retaining the other owner and model', () => {
        const ids = [10, 98];
        const { model, events } = fixture(ids);
        model.backend.savePromptState.mockReturnValue(1);
        model.backend.restorePromptState.mockReturnValue(1);
        const emit = (event: ZigEvent) => events.push(event);
        runZigTurn(model, [], 4096, 1, 1, true, emit, 'B');
        let cancel = false;
        expect(() => runZigTurn(model, [], 4096, 2, 1, true, e => {
            if (e.kind === 'delta') cancel = true;
        }, 'A', () => cancel)).toThrow(expect.objectContaining({ name: 'AbortError' }));
        expect(model.backend.releaseCacheSlot).toHaveBeenCalledWith(1);
        runZigTurn(model, [], 4096, 1, 1, true, emit, 'B');
        expect(events.at(-1)).toMatchObject({ cachedPromptTokens: 1 });
        runZigTurn(model, [], 4096, 1, 1, true, emit, 'A');
        expect(events.at(-1)).toMatchObject({ cachedPromptTokens: 0 });
    });
});
