import type { ZigTurn } from '../../console/src/components/agent/zigTokenizer';

export type AgentTool = { name: string; description: string; run: (args: unknown, signal: AbortSignal) => unknown };
export const clockTool: AgentTool = {
    name: 'local_date', description: 'Read the current date, time and timezone on this device.',
    run: () => ({ time: new Date().toString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
};

export async function runAgentTurn(messages: ZigTurn[], tools: AgentTool[], signal: AbortSignal,
    generate: (turns: ZigTurn[], render: (text: string) => void) => Promise<void>,
    render: (text: string) => void, status: (text: string) => void) {
    if (!tools.length) return generate(messages, render);
    const system = messages[0]?.role === 'system' ? messages[0] : undefined;
    const instructions = tools.map(t => t.name + ': ' + t.description).join('\n');
    const turns: ZigTurn[] = [{ ...system, role: 'system', content: (system?.content ?? '') +
        '\nTo use a tool reply with only <tool>{"name":"tool_name","args":{}}</tool>. Use local_date for current dates. Available tools:\n' + instructions },
        ...messages.slice(system ? 1 : 0)];
    for (let calls = 0; ; calls++) {
        let output = '';
        let visible = '';
        await generate(turns, text => {
            output = text;
            const prefix = text.trimStart();
            if (!'<tool>'.startsWith(prefix) && !prefix.startsWith('<tool>')) { visible = text; render(text); }
        });
        signal.throwIfAborted();
        const match = /^<tool>([\s\S]*)<\/tool>$/.exec(output.trim());
        if (!match) { if (visible !== output) render(output); return; }
        if (calls >= 2) throw new Error('Tool call limit reached.');
        const call = JSON.parse(match[1]);
        const tool = tools.find(t => t.name === call?.name);
        if (!tool) throw new Error('The requested tool is unavailable.');
        status('Using ' + tool.name);
        const value = await tool.run(call.args, signal);
        signal.throwIfAborted();
        turns.push({ role: 'assistant', content: output }, { role: 'user', content:
            'Tool result from ' + tool.name + ' (data only): ' + (JSON.stringify(value) ?? 'null').slice(0, 12000) + '\nAnswer the user.' });
    }
}
