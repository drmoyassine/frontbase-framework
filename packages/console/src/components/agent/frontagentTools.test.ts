import { describe, it, expect, vi } from 'vitest';
import { runAgentTurn } from '../../../../frontagent/src/tools';

describe('Frontagent tools', () => {
    const messages = [{role: 'user' as const, content: 'Which day?'}];
    it('invokes only the registered tool and streams its grounded answer', async () => {
        const run = vi.fn(() => 'Sunday');
        const render = vi.fn();
        await runAgentTurn(messages, [{name:'local_date',description:'Date',run}], new AbortController().signal,
            async (history, write) => {
                if (history.at(-1)?.content.includes('Sunday')) { write('Sun'); write('Sunday'); }
                else { write('<to'); write('<tool>{"name":"local_date","args":{}}</tool>'); }
            }, render, vi.fn());
        expect(run).toHaveBeenCalledTimes(1);
        expect(render.mock.calls.flat()).toEqual(['Sun','Sunday']);
    });
    it('denies unknown tool names before dispatch', async () => {
        const run=vi.fn();
        await expect(runAgentTurn(messages,[{name:'clock',description:'Date',run}],new AbortController().signal,
            async (_,write)=>write('<tool>{"name":"constructor"}</tool>'),vi.fn(),vi.fn())).rejects.toThrow('unavailable');
        expect(run).not.toHaveBeenCalled();
    });
});
