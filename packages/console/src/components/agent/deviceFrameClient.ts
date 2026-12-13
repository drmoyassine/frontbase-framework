import { onDeviceScopeRevoked } from './deviceScope';
import { createDeviceSession } from './deviceRuntimeSessions';
import type { DeviceRuntime } from './deviceInference';
import type { ZigTurn } from './zigTokenizer';
import type { WllamaCompletion } from './wllamaCompletion';

const frames = new Map<string, ReturnType<typeof newFrame>>();
const scopeSessions = new Map<string, Set<() => void>>();

function newFrame() {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'On-device language model';
    frame.allow = 'cross-origin-isolated';
    let finish!: (ready: boolean) => void;
    const ready = new Promise<boolean>(resolve => { finish = resolve; });
    frame.onload = () => finish(true);
    frame.onerror = () => finish(false);
    frame.src = import.meta.env.BASE_URL + 'device-inference.html';
    document.body.append(frame);
    return { frame, ready, remove() {
        finish(false);
        frame.onload = null;
        frame.onerror = null;
        frame.remove();
    } };
}

/** A shared inference frame outlives a chat so a remote chat can keep using its native host. */
export function invalidateDeviceFrameScope(scope: string) {
    for (const revoke of Array.from(scopeSessions.get(scope) ?? [])) revoke();
    scopeSessions.delete(scope);
    const entry = frames.get(scope);
    if (entry) {
        entry.frame.contentWindow?.postMessage({ type: 'frontbase-device-revoke', scope }, location.origin);
        entry.remove();
        frames.delete(scope);
    }
}

onDeviceScopeRevoked(invalidateDeviceFrameScope);

// Isolate just inference. The builder canvas and account OAuth popups retain their
// existing browsing context relationships.
export function createDeviceFrameSession(scope?: string) {
    let connection: Promise<MessagePort | undefined> | undefined;
    let disposeFrame: (() => void) | undefined;
    let fallback: ReturnType<typeof createDeviceSession> | undefined;
    let active: AbortController | undefined;
    let closed = false;
    function revoke() {
        closed = true;
        active?.abort();
        disconnect();
    }
    if (scope) {
        const sessions = scopeSessions.get(scope) ?? new Set();
        scopeSessions.set(scope, sessions);
        sessions.add(revoke);
    }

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
            const existing = scope && frames.get(scope);
            const entry = existing && existing.frame.isConnected ? existing : newFrame();
            if (scope) frames.set(scope, entry);
            const { frame } = entry;
            const handshake = new MessageChannel();
            let accepted = false;
            let disposed = false;
            const discard = () => {
                if (disposed) return;
                disposed = true;
                clearTimeout(timer);
                if (scope && accepted) handshake.port1.postMessage({ close: true });
                handshake.port1.close();
                handshake.port2.close();
                if (!scope) entry.remove();
                resolve(undefined);
            };
            const timer = setTimeout(discard, 15000);
            disposeFrame = discard;
            handshake.port1.onmessage = ({ data }) => {
                if (data?.ready !== true || data.isolated !== true) { discard(); return; }
                accepted = true;
                clearTimeout(timer);
                handshake.port1.onmessage = null;
                resolve(handshake.port1);
            };
            void entry.ready.then(ready => {
                if (disposed) return;
                if (!ready) {
                    if (scope && frames.get(scope) === entry) { frames.delete(scope); entry.remove(); }
                    discard();
                    return;
                }
                frame.contentWindow?.postMessage(scope ? { type: 'frontbase-device-connect', scope } : 'frontbase-device-connect', location.origin, [handshake.port2]);
            });
        });
        return connection;
    }

    return {
        async generate(engine: DeviceRuntime, messages: ZigTurn[], context: number, url: string,
            signal: AbortSignal, status: (value: string) => void, render: (value: string) => void, _conversationId?: string, completion?: WllamaCompletion) {
            signal.throwIfAborted();
            if (closed) throw new Error('Device session closed.');
            if (active) throw new Error('Device inference is busy.');
            const turn = new AbortController();
            active = turn;
            const running = AbortSignal.any([signal, turn.signal]);
            let reply: MessageChannel | undefined;
            let host: MessagePort | undefined;
            const turnId = crypto.randomUUID();
            let rejectAbort!: (reason: unknown) => void;
            const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
            const abort = () => {
                if (scope && host) {
                    // Send cancellation and the following turn over the same FIFO port.
                    host.postMessage({ cancel: turnId });
                } else {
                    reply?.port1.postMessage('abort');
                    disconnect();
                }
                if (active === turn) active = undefined;
                rejectAbort(running.reason);
            };
            running.addEventListener('abort', abort, { once: true });
            try {
                const port = await Promise.race([connect(), aborted]);
                running.throwIfAborted();
                if (!port) {
                    fallback ??= createDeviceSession();
                    const args: Parameters<typeof fallback.generate> = [engine, messages, context, url, running, status, render];
                    if (completion) args.push(undefined, completion);
                    await Promise.race([fallback.generate(...args), aborted]);
                    return;
                }
                host = port;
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
                    port.postMessage({ id: turnId, engine, messages, context, url, completion }, [reply!.port2]);
                });
                await Promise.race([completed, aborted]);
            } finally {
                running.removeEventListener('abort', abort);
                reply?.port1.close();
                if (active === turn) active = undefined;
            }
        },
        close() {
            if (scope) {
                const sessions = scopeSessions.get(scope);
                sessions?.delete(revoke);
                if (!sessions?.size) scopeSessions.delete(scope);
            }
            closed = true;
            active?.abort();
            disconnect();
        },
    };
}
