import { createZigSession } from './zigInference';
import type { ZigTurn } from './zigTokenizer';
import type { WllamaCompletion } from './wllamaCompletion';
import { WllamaSession } from './wllamaSession';

export type DeviceRuntime = 'wllama' | 'zig' | 'zig-fast-256';
export type DeviceSession = {
    generate(engine: DeviceRuntime, messages: ZigTurn[], context: number, url: string,
        signal: AbortSignal, status: (value: string) => void, render: (text: string) => void, conversationId?: string, completion?: WllamaCompletion): Promise<void>;
    releaseConversation?(id: string): Promise<void> | void;
    close(): Promise<void> | void;
};

export function createDeviceSession(): DeviceSession {
    let zig: ReturnType<typeof createZigSession> | undefined;
    let wllama: WllamaSession | undefined;
    const lifetime = new AbortController();
    const privateChat = crypto.randomUUID();
    return {
        async generate(engine, messages, context, url, signal, status, render, conversationId = privateChat, completion) {
            const active = AbortSignal.any([signal, lifetime.signal]);
            active.throwIfAborted();
            if (engine === 'zig' || engine === 'zig-fast-256') {
                if (wllama) { await wllama.close(); wllama = undefined; }
                active.throwIfAborted();
                zig ??= createZigSession();
                const metrics = await zig.generate(messages, context, url, active, status, render, { conversationId, ...(messages[0]?.thinking ? { maxTokens: 1024 } : {}), fast256: engine === 'zig-fast-256' });
                if (metrics) status('Context ' + (metrics.promptTokens + metrics.generatedTokens) + '/' + context);
            } else {
                zig?.close();
                zig = undefined;
                wllama ??= new WllamaSession();
                const result = await wllama.run({ url, context, messages: completion?.messages ?? messages, signal: active, status, render, conversationId, completion,
                    ...((completion?.thinking ?? messages[0]?.thinking) ? {thinking: true, maxTokens: 1024} : {}) });
                if (result?.timings) status('Context ' + (result.timings.prompt_n + result.timings.cache_n + result.timings.predicted_n) + '/' + context);
            }
        },
        async releaseConversation(id) {
            zig?.releaseConversation(id);
            await wllama?.releaseConversation(id);
        },
        async close() {
            lifetime.abort();
            zig?.close();
            await wllama?.close();
        },
    };
}
