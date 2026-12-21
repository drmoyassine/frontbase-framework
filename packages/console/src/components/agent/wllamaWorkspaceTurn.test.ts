import { describe, expect, it, vi } from 'vitest';
import { ContextBudgetError } from '@frontbase/agent/control-plane';
import { generateWllamaWorkspaceTurn } from './wllamaWorkspaceTurn';

function localFailure(error: Error) {
    const generate = vi.fn(async () => { throw error; });
    const render = vi.fn();
    const turn = generateWllamaWorkspaceTurn({
        session: { generate, close() {} },
        messages: [{ role: 'user', content: 'Describe the ocean.' }],
        context: 4096, url: 'https://example.test/model', signal: new AbortController().signal,
        status: vi.fn(), render, thinking: false, name: 'Test', system: 'Be brief.', tools: [],
    });
    return { turn, generate, render };
}

describe('browser inference failures across the workspace stream', () => {
    it.each(['protected', 'minimum', 'exchange', 'policy'] as const)('restores the %s preflight message after worker serialization', async reason => {
        const original = new ContextBudgetError(reason);
        const { turn, generate, render } = localFailure(new Error(original.message));
        await expect(turn).rejects.toMatchObject({ name: 'ContextBudgetError', message: original.message, reason });
        expect(generate).toHaveBeenCalledTimes(1);
        expect(render).not.toHaveBeenCalled();
    });

    it('withholds unknown upstream details even when prefixed by a known message', async () => {
        const { turn, generate, render } = localFailure(new Error(new ContextBudgetError().message + ' private detail'));
        await expect(turn).rejects.toMatchObject({ message: 'The browser model could not complete this reply.' });
        expect(generate).toHaveBeenCalledTimes(1);
        expect(render).not.toHaveBeenCalled();
    });
});
