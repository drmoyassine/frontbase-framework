import { createDeviceSession } from './deviceRuntimeSessions';
import type { DeviceRuntime } from './deviceInference';
import type { ZigTurn } from './zigTokenizer';

// Isolate just inference. The builder canvas and account OAuth popups retain their
// existing browsing context relationships.
export function createDeviceFrameSession() {
    let connection: Promise<MessagePort | undefined> | undefined;
    let disposeFrame: (() => void) | undefined;
    let fallback: ReturnType<typeof createDeviceSession> | undefined;
    let active: AbortController | undefined;
    let closed = false;

    function disconnect() {
        disposeFrame?.();
        disposeFrame = undefined;
        connection = undefined;
        fallback?.close();
        fallback = undefined;
    }

    function connect() {
        if (connection) return connection;
        connection = new Promise<MessagePort | undefined>(resolve => {
            const frame = document.createElement('iframe');
            const handshake = new MessageChannel();
            frame.hidden = true;
            frame.title = 'On-device language model';
            frame.allow = 'cross-origin-isolated';
            const discard = () => {
                clearTimeout(timer);
                frame.onload = null;
                frame.onerror = null;
                handshake.port1.close();
                handshake.port2.close();
                frame.remove();
                resolve(undefined);
            };
            const timer = setTimeout(discard, 15000);
            disposeFrame = discard;
            handshake.port1.onmessage = ({ data }) => {
                if (data?.ready !== true || data.isolated !== true) { discard(); return; }
                clearTimeout(timer);
                handshake.port1.onmessage = null;
                resolve(handshake.port1);
            };
            frame.onload = () => {
                frame.onload = null;
                frame.contentWindow?.postMessage('frontbase-device-connect', location.origin, [handshake.port2]);
            };
            frame.onerror = discard;
            frame.src = import.meta.env.BASE_URL + 'device-inference.html';
            document.body.append(frame);
        });
        return connection;
    }

    return {
        async generate(engine: DeviceRuntime, messages: ZigTurn[], context: number, url: string,
            signal: AbortSignal, status: (value: string) => void, render: (value: string) => void) {
            signal.throwIfAborted();
            if (closed) throw new Error('Device session closed.');
            if (active) throw new Error('Device inference is busy.');
            const turn = new AbortController();
            active = turn;
            const running = AbortSignal.any([signal, turn.signal]);
            let reply: MessageChannel | undefined;
            let rejectAbort!: (reason: unknown) => void;
            const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
            const abort = () => {
                reply?.port1.postMessage('abort');
                // The native prefill may still be executing. Discard its frame so
                // that an immediate retry gets a new host and cannot see stale deltas.
                disconnect();
                if (active === turn) active = undefined;
                rejectAbort(running.reason);
            };
            running.addEventListener('abort', abort, { once: true });
            try {
                const port = await Promise.race([connect(), aborted]);
                running.throwIfAborted();
                if (!port) {
                    fallback ??= createDeviceSession();
                    await Promise.race([fallback.generate(engine, messages, context, url, running, status, render), aborted]);
                    return;
                }
                reply = new MessageChannel();
                const completed = new Promise<void>((resolve, reject) => {
                    reply!.port1.onmessageerror = () => reject(new Error('Invalid device inference response.'));
                    reply!.port1.onmessage = ({ data }) => {
                        if (running.aborted) return;
                        if (data.kind === 'status') status(data.text);
                        else if (data.kind === 'reply') render(data.text);
                        else if (data.kind === 'done') resolve();
                        else if (data.kind === 'error') reject(new Error(data.text));
                    };
                    port.postMessage({ engine, messages, context, url }, [reply!.port2]);
                });
                await Promise.race([completed, aborted]);
            } finally {
                running.removeEventListener('abort', abort);
                reply?.port1.close();
                if (active === turn) active = undefined;
            }
        },
        close() {
            closed = true;
            active?.abort();
            disconnect();
        },
    };
}
