import { describe, it, expect, vi } from 'vitest';
import { clockTool, type AgentTool } from '../../../../frontagent/src/tools';
import type { DeviceTurn } from './deviceRuntimeSessions';

import { generateWllamaWorkspaceTurn } from './wllamaWorkspaceTurn';

function runAgentTurn(messages:{role:'user';content:string}[],tools:AgentTool[],signal:AbortSignal,
    generate:(turns:DeviceTurn[],write:(value:string)=>void)=>Promise<void>,
    render:(value:string)=>void,status:(value:string)=>void,passes=3){
    return generateWllamaWorkspaceTurn({session:{close(){},async generate(_,turns,_n,_url,_signal,_status,write){
        return generate(turns,write);
    }},messages,tools,signal,render,status,name:'Test',system:'Be helpful.',context:4096,
        url:'https://localhost/model',thinking:false,loop:{mode:'tools',toolCalling:'text',maxModelPasses:passes,maxToolSteps:2}});
}

describe('Frontagent tools', () => {
    const messages = [{role: 'user' as const, content: 'Which day?'}];
    it('offers the clock without adding a timestamp to unrelated text or changing history',async()=>{
        const turns=[{role:'user' as const,content:'Hi!'}];
        const generate=vi.fn(async (history:DeviceTurn[],write:(s:string)=>void)=>{
            expect(history[0].content).toContain('local_date:');
            expect(history[0].content).toContain('extra: Other');
            expect(history[1].content).toBe('Hi!');
            write('Hi!');
        });
        await runAgentTurn(turns,[clockTool,{name:'extra',description:'Other',run:vi.fn()}],
            new AbortController().signal,generate,vi.fn(),vi.fn());
        expect(generate).toHaveBeenCalledOnce();
        expect(turns[0].content).toBe('Hi!');
    });
    it('reserves the final pass for an answer and refuses a second call',async()=>{
        const run=vi.fn(()=> 'Sunday');
        await expect(runAgentTurn(messages,[{name:'local_date',description:'Date',run}],new AbortController().signal,
            async (_,write)=>write('<tool>{"name":"local_date","args":{}}</tool>'),vi.fn(),vi.fn(),2)).rejects.toThrow();
        expect(run).toHaveBeenCalledOnce();
    });
    it('does not start a final pass after cancellation',async()=>{
        const ac=new AbortController();
        const generate=vi.fn(async (_:DeviceTurn[],write:(v:string)=>void)=>write('<tool>{"name":"local_date","args":{}}</tool>'));
        await expect(runAgentTurn(messages,[{name:'local_date',description:'Date',run:()=>ac.abort()}],
            ac.signal,generate,vi.fn(),vi.fn())).rejects.toThrow();
        expect(generate).toHaveBeenCalledOnce();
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
