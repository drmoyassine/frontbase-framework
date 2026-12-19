import type { ChatCompletionParams } from '@wllama/wllama';

export type WllamaCompletion = Pick<ChatCompletionParams, 'messages' | 'tools' | 'tool_choice'> & {
    contextLimits?: import('@frontbase/agent/workspace-turn').WorkspaceBudget;
    /** Explicit host request for one machine-readable decision, never the chat default. */
    singleLine?: boolean;
    inspectContext?: boolean;
    tuning?: import('@frontbase/agent/control-plane').BrowserTuning;
    generation?: import('@frontbase/agent/control-plane').WorkspaceGeneration;
    model?: string;
    thinking?: boolean;
    projectorUrl?: string;
};

export function hasImageInput(messages: WllamaCompletion['messages']) {
    return messages.some(message => message.role === 'user'
        && Array.isArray(message.content) && message.content.some(part => part.type === 'image'));
}

export function isWllamaCompletion(value: unknown): value is WllamaCompletion {
    if (typeof value !== 'object' || value === null) return false;
    const { messages, tools } = value as Partial<WllamaCompletion>;
    return Array.isArray(messages) && messages.length > 0 && messages.every(message => {
        switch (message?.role) {
            case 'system':
                return typeof message.content === 'string';
            case 'user':
                return typeof message.content === 'string' || (Array.isArray(message.content)
                    && message.content.every(part => (part?.type === 'text' && typeof part.text === 'string')
                        || (part?.type === 'image' && part.data instanceof ArrayBuffer && part.data.byteLength <= 600_000)));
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

const imageUrl = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;

/** Convert AI SDK's OpenAI-compatible inline JPEG parts to the engine's byte representation. */
export function readWllamaCompletion(input: unknown): WllamaCompletion {
    const request = input as { messages?: { role: string; content: unknown }[] } | null;
    if (Array.isArray(request?.messages)) {
        for (const message of request.messages) {
            if (message?.role !== 'user' || !Array.isArray(message.content)) continue;
            message.content = message.content.map((part: { type?: string; image_url?: { url?: string } }) => {
                if (part?.type !== 'image_url') return part;
                const url = part.image_url?.url;
                const encoded = typeof url === 'string' && url.length <= 800_025 && imageUrl.exec(url)?.[1];
                if (!encoded) throw new Error('Unsupported model image.');
                return { type: 'image', data: Uint8Array.from(atob(encoded), char => char.charCodeAt(0)).buffer };
            });
        }
    }
    if (!isWllamaCompletion(input)) throw new Error('Invalid browser model completion request.');
    return input;
}
