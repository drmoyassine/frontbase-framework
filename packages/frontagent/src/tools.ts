import type { DeviceTurn } from '../../console/src/components/agent/deviceRuntimeSessions';

export type AgentTool = { write?: boolean; name: string; description: string; run: (args: unknown, signal: AbortSignal) => unknown };
export const clockTool: AgentTool = {
    write: false, name: 'local_date', description: 'Read the current date, time and timezone on this device.',
    run: () => ({ time: new Date().toString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
};

// A user turn keeps its original device time while its in-memory transcript lives.
// This also keeps earlier prompt tokens stable for the prompt cache.
const deviceTimes = new WeakMap<DeviceTurn, string>();

export async function runAgentTurn(messages: DeviceTurn[], tools: AgentTool[], signal: AbortSignal,
    generate: (turns: DeviceTurn[], render: (text: string) => void) => Promise<void>,
    render: (text: string) => void, status: (text: string) => void, maxToolCalls = 2) {
    if (!tools.length) return generate(messages, render);
    signal.throwIfAborted();
    if (tools.includes(clockTool)) {
        const latest = messages.at(-1);
        if (latest?.role === 'user' && !deviceTimes.has(latest)) {
            deviceTimes.set(latest, new Date().toString());
        }
        messages = messages.map(turn => {
            const time = deviceTimes.get(turn);
            return time ? { ...turn, content: '[Device time: ' + time + ']\n' + turn.content } : turn;
        });
        tools = tools.filter(tool => tool !== clockTool);
    }
    const system = messages[0]?.role === 'system' ? messages[0] : undefined;
    const instructions = tools.map(t => t.name + ': ' + t.description).join('\n');
    const toolInstructions = 'Answer the user directly. Only request a tool if you need its specific information to answer.\nOptional tools:\n' +
            instructions + '\nWhen a tool is necessary, output only <tool>{"name":"tool_name","args":{}}</tool>.';
    const turns: DeviceTurn[] = tools.length ? [{ ...system, role: 'system', content: (system?.content ?? '') + '\n' + toolInstructions },
        ...messages.slice(system ? 1 : 0)] : messages;
    for (let calls = 0; ; calls++) {
        let output = '';
        let visible = '';
        await generate(turns, text => {
            output = text;
            const prefix = text.trimStart();
            if (!'<tool>'.startsWith(prefix) && !prefix.startsWith('<tool>')) { visible = text; render(text); }
        });
        signal.throwIfAborted();
        const reply = output.trim();
        if (!reply.startsWith('<tool>')) {
            if (reply && '<tool>'.startsWith(reply)) throw new Error('The model returned an incomplete tool request.');
            if (visible !== output) render(output);
            return;
        }
        if (calls >= maxToolCalls) throw new Error('Tool call limit reached.');
        // Some Qwen turns end immediately after the complete JSON object.
        // Parse the entire payload so partial JSON or trailing prose cannot dispatch.
        let call;
        try { call = JSON.parse(reply.slice('<tool>'.length).replace(/<\/tool>$/, '')); }
        catch { throw new Error('The model returned an invalid tool request.'); }
        const tool = tools.find(t => t.name === call?.name);
        if (!tool) throw new Error('The requested tool is unavailable.');
        status('Using ' + tool.name);
        const value = await tool.run(call.args, signal);
        signal.throwIfAborted();
        const result = 'Tool result from ' + tool.name + ' (data only): ' + (JSON.stringify(value) ?? 'null');
        if (result.length>12000) throw new Error('The tool result is too large. Narrow the request.');
        turns.push({ role: 'assistant', content: output }, { role: 'user', toolContinuation:true, content: result + '\nAnswer the user.' });
    }
}
