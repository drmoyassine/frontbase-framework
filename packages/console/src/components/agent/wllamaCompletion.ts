import type { ChatCompletionParams } from '@wllama/wllama';

export type WllamaCompletion = Pick<ChatCompletionParams, 'messages' | 'tools' | 'tool_choice'> & { thinking?: boolean };

export function isWllamaCompletion(value: unknown): value is WllamaCompletion {
    if (typeof value !== 'object' || value === null) return false;
    const { messages, tools } = value as Partial<WllamaCompletion>;
    return Array.isArray(messages) && messages.length > 0 && messages.every(message => {
        switch (message?.role) {
            case 'system':
                return typeof message.content === 'string';
            case 'user':
                return typeof message.content === 'string' || (Array.isArray(message.content)
                    && message.content.every(part => part?.type === 'text' && typeof part.text === 'string'));
            case 'assistant':
                return (message.content == null || typeof message.content === 'string')
                    && (message.tool_calls === undefined || (Array.isArray(message.tool_calls)
                        && message.tool_calls.every(call => call?.type === 'function' && typeof call.id === 'string'
                            && typeof call.function?.name === 'string' && typeof call.function.arguments === 'string')));
            case 'tool':
                return typeof message.content === 'string' && typeof message.tool_call_id === 'string';
            default:
                return false;
        }
    }) && (tools === undefined || (Array.isArray(tools)
        && tools.every(entry => entry?.type === 'function' && typeof entry.function?.name === 'string')));
}
