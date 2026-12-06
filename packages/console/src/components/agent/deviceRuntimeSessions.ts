import { createZigSession } from './zigInference';
import type { ZigTurn } from './zigTokenizer';
import { WllamaSession } from './wllamaSession';

export type DeviceRuntime = 'wllama' | 'zig' | 'zig-fast-256';
export type DeviceSession = {
    generate(engine: DeviceRuntime, messages: ZigTurn[], context: number, url: string,
        signal: AbortSignal, status: (value: string) => void, render: (text: string) => void): Promise<void>;
    close(): void;
};

export function createDeviceSession(): DeviceSession {
    let zig: ReturnType<typeof createZigSession> | undefined;
    let wllama: WllamaSession | undefined;
    const lifetime = new AbortController();
    return {
        async generate(engine, messages, context, url, signal, status, render) {
            const active = AbortSignal.any([signal, lifetime.signal]);
            active.throwIfAborted();
            if (engine === 'zig' || engine === 'zig-fast-256') {
                if (wllama) { await wllama.close(); wllama = undefined; }
                active.throwIfAborted();
                zig ??= createZigSession();
                await zig.generate(messages, context, url, active, status, render, { fast256: engine === 'zig-fast-256' });
            } else {
                zig?.close();
                zig = undefined;
                wllama ??= new WllamaSession();
                await wllama.run({ url, context, messages, signal: active, status, render });
            }
        },
        close() {
            lifetime.abort();
            zig?.close();
            void wllama?.close();
        },
    };
}
