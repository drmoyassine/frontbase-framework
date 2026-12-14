import { describe, it, expect, vi } from 'vitest';
import { clockTool, runAgentTurn } from '../../../../frontagent/src/tools';
import type { DeviceTurn } from './deviceRuntimeSessions';

describe('Frontagent tools', () => {
    const messages = [{role: 'user' as const, content: 'Which day?'}];
    it('keeps normal text-mode tools and clock context available on greetings', async () => {
        const turns = [{role: 'user' as const, content: 'Hi!'}];
        const generate = vi.fn(async (_turns: DeviceTurn[]) => {});
        await runAgentTurn(turns, [clockTool, {name:'extra', description:'Other', run:vi.fn()}],
            new AbortController().signal, generate, vi.fn(), vi.fn());
        const [system, user] = generate.mock.calls[0][0];
        expect(system.content).toContain('extra: Other');
        expect(user.content).toMatch(/^\[Device time: .+\]\nHi!$/);
    });
    it('grounds the built-in clock without teaching ordinary chat to emit a tool call', async () => {
        const signal = new AbortController().signal;
        const count = { role: 'user' as const, content: 'count to 10' };
        const date = { role: 'user' as const, content: 'What day is today?' };
        const generate = vi.fn(async (_turns: DeviceTurn[]) => {});
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
            await runAgentTurn([count], [clockTool], signal, generate, vi.fn(), vi.fn());
            const firstPrompt = generate.mock.calls[0][0][0].content;
            expect(firstPrompt).toContain(new Date().toString());
            expect(firstPrompt).toMatch(/count to 10$/);
            vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
            await runAgentTurn([count, date], [clockTool], signal, generate, vi.fn(), vi.fn());
            const followup = generate.mock.calls[1][0];
            expect(followup[0].content).toBe(firstPrompt);
            expect(followup[1].content).toContain(new Date().toString());
            expect(followup).toHaveLength(2);
            expect(count.content).toBe('count to 10');
            await runAgentTurn([date], [], signal, generate, vi.fn(), vi.fn());
            expect(generate.mock.calls[2][0]).toEqual([date]);
        } finally { vi.useRealTimers(); }
    });
    it.each(['</tool>', ''])('streams the grounded answer with closing delimiter %j', async closing => {
        const run = vi.fn(() => 'Sunday');
        const render = vi.fn();
        await runAgentTurn(messages, [{name:'local_date',description:'Date',run}], new AbortController().signal,
            async (history, write) => {
                if (history.at(-1)?.content.includes('Sunday')) { write('Sun'); write('Sunday'); }
                else { write('<to'); write('<tool>{"name":"local_date","args":{}}' + closing); }
            }, render, vi.fn());
        expect(run).toHaveBeenCalledTimes(1);
        expect(render.mock.calls.flat()).toEqual(['Sun','Sunday']);
    });
    it.each(['<to', '<tool>{"name":"local_date","args":{', '<tool>{"name":"local_date"} more'])
        ('keeps malformed tool output out of the transcript: %s', async output => {
            const run = vi.fn();
            const render = vi.fn();
            await expect(runAgentTurn(messages, [{name:'local_date',description:'Date',run}], new AbortController().signal,
                async (_, write) => write(output), render, vi.fn())).rejects.toThrow('tool request');
            expect(run).not.toHaveBeenCalled();
            expect(render).not.toHaveBeenCalled();
        });
    it('denies unknown tool names before dispatch', async () => {
        const run=vi.fn();
        await expect(runAgentTurn(messages,[{name:'clock',description:'Date',run}],new AbortController().signal,
            async (_,write)=>write('<tool>{"name":"constructor"}</tool>'),vi.fn(),vi.fn())).rejects.toThrow('unavailable');
        expect(run).not.toHaveBeenCalled();
    });
});
