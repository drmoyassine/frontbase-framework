import type { WllamaCompletion } from './wllamaCompletion';
import { WllamaSession } from './wllamaSession';

export type DeviceRuntime = 'wllama';
export type DeviceTurn = { role: 'system' | 'user' | 'assistant'; content: string; toolContinuation?: boolean; contextLimits?: WllamaCompletion['contextLimits']; tuning?: import('@frontbase/agent/control-plane').BrowserTuning; generation?: import('@frontbase/agent/control-plane').WorkspaceGeneration; thinking?: boolean };
export type DeviceSession = {
    generate(engine: DeviceRuntime, messages: DeviceTurn[], context: number, url: string,
        signal: AbortSignal, status: (value: string) => void, render: (text: string) => void, conversationId?: string, completion?: WllamaCompletion): Promise<void>;
    releaseConversation?(id: string): Promise<void> | void;
    close(): Promise<void> | void;
};

export function createDeviceSession(): DeviceSession {
    const wllama = new WllamaSession();
    const privateChat = crypto.randomUUID();
    return {
        async generate(engine, messages, context, url, signal, status, render, conversationId = privateChat, completion) {
            signal.throwIfAborted();
            if (engine !== 'wllama') throw new Error('Unsupported browser runtime.');
            const result = await wllama.run({ url, context, messages: completion?.messages ?? messages, signal, status, render, conversationId, completion,
                ...((completion?.thinking ?? messages[0]?.thinking) ? { thinking: true, maxTokens: 1024 } : {}) });
            if (result?.timings) status('Context ' + (result.timings.prompt_n + result.timings.cache_n + result.timings.predicted_n) + '/' + context);
        },
        releaseConversation: id => wllama.releaseConversation(id),
        close: () => wllama.close(),
    };
}
