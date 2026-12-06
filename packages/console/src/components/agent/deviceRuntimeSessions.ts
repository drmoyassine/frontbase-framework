import { createZigSession } from './zigInference';
import type { ZigTurn } from './zigTokenizer';
import { WllamaSession } from './wllamaSession';

export type DeviceRuntime = 'wllama' | 'zig';
export type DeviceSession = {
    generate(engine: DeviceRuntime, messages: ZigTurn[], context: number, url: string,
        signal: AbortSignal, status: (value: string) => void, render: (text: string) => void, conversationId?: string): Promise<void>;
    releaseConversation?(id: string): Promise<void> | void;
    close(): Promise<void> | void;
};

export function createDeviceSession(): DeviceSession {
    let zig: ReturnType<typeof createZigSession> | undefined;
    let wllama: WllamaSession | undefined;
    const lifetime = new AbortController();
    const privateChat = crypto.randomUUID();
    return {
        async generate(engine, messages, context, url, signal, status, render, conversationId = privateChat) {
            const active = AbortSignal.any([signal, lifetime.signal]);
            active.throwIfAborted();
            if (engine === 'zig') {
                if (wllama) { await wllama.close(); wllama = undefined; }
                active.throwIfAborted();
                zig ??= createZigSession();
                await zig.generate(messages, context, url, active, status, render, { conversationId });
            } else {
                zig?.close();
                zig = undefined;
                wllama ??= new WllamaSession();
                await wllama.run({ url, context, messages, signal: active, status, render, conversationId });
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
