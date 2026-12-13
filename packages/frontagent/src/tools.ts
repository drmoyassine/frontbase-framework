import type { ZigTurn } from '../../console/src/components/agent/zigTokenizer';

export type AgentTool = { name: string; description: string; run: (args: unknown, signal: AbortSignal) => unknown };
export const clockTool: AgentTool = {
    name: 'local_date', description: 'Read the current date, time and timezone on this device.',
    run: () => ({ time: new Date().toString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
};

// Native tool descriptions and the text-mode clock prefix can turn a greeting
// into an unrelated action. Match the whole turn, never a greeting before a task.
export function isSocialTurn(turn?: { role: string; content: string; images?: readonly unknown[] }): boolean {
    return turn?.role === 'user' && !turn.images?.length && turn.content.length <= 96 &&
        /^(?:(?:hi+|hello+|hey+|hiya|howdy|good (?:morning|afternoon|evening))(?: there| frontagent| agent)?|thanks(?: a lot)?|thank you(?: very much)?|bye|goodbye)[\s!.,?👋🙂]*$/iu.test(turn.content.trim());
}

// A user turn keeps its original device time while its in-memory transcript lives.
// This also keeps earlier prompt tokens stable for both engines' prefix caches.
const deviceTimes = new WeakMap<ZigTurn, string>();

export async function runAgentTurn(messages: ZigTurn[], tools: AgentTool[], signal: AbortSignal,
    generate: (turns: ZigTurn[], render: (text: string) => void) => Promise<void>,
    render: (text: string) => void, status: (text: string) => void, maxToolCalls = 2) {
    if (!tools.length || isSocialTurn(messages.at(-1))) return generate(messages, render);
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
    const turns: ZigTurn[] = tools.length ? [{ ...system, role: 'system', content: (system?.content ?? '') + '\n' + toolInstructions },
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
        const result = 'Tool result from ' + tool.name + ' (data only): ' + (JSON.stringify(value) ?? 'null').slice(0, 12000);
        turns.push({ role: 'assistant', content: output }, { role: 'user', content: result + '\nAnswer the user.' });
    }
}
