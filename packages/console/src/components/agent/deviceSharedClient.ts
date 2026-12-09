import workerUrl from './deviceSharedWorker.ts?sharedworker&url';
import { onDeviceScopeRevoked } from './deviceScope';
import { createDeviceSession, type DeviceRuntime, type DeviceSession } from './deviceRuntimeSessions';
import { createDeviceHost } from './deviceSharedHost';
import type { DeviceJob, ToBroker, ToClient } from './deviceSharedBroker';

type Listener = (event: Extract<ToClient, { type: 'result' }>['event']) => void;
class SharedWorkerUnavailable extends Error {}
const scoped = new Map<string, Set<() => void>>();

function track(scope: string, close: () => void) {
    const entries = scoped.get(scope) ?? new Set<() => void>();
    scoped.set(scope, entries);
    entries.add(close);
    return () => {
        entries.delete(close);
        if (!entries.size && scoped.get(scope) === entries) scoped.delete(scope);
    };
}

/** Revoke all active and retained host leases for the previous authenticated identity. */
export function invalidateSharedDeviceScope(scope: string) {
    for (const close of Array.from(scoped.get(scope) ?? [])) close();
}

onDeviceScopeRevoked(invalidateSharedDeviceScope);

function connect(engine: DeviceRuntime, scope: string) {
    const worker = new SharedWorker(workerUrl, { type: 'module', name: 'frontbase-device/' + engine + '/' + scope });
    const port = worker.port;
    const send = (message: ToBroker) => port.postMessage(message);
    const lockName = 'frontbase-device-port-' + crypto.randomUUID();
    let releaseLock: (() => void) | undefined;
    let host: ReturnType<typeof createDeviceHost> | undefined;
    let current: { request: number; listener: Listener } | undefined;
    let sequence = 0;
    let closed = false;
    let ready = false;
    let resolveReady!: () => void;
    let rejectReady!: (error: Error) => void;
    const handshake = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    const timeout = setTimeout(() => fail('Timed out connecting to the shared local model.'), 20_000);
    let detached = false;
    let resolveDrain!: () => void;
    const drain = new Promise<void>(resolve => { resolveDrain = resolve; });
    const untrack = track(scope, close);
    window.addEventListener('pagehide', close);

    function close() {
        if (closed) return;
        closed = true;
        untrack();
        window.removeEventListener('pagehide', close);
        resolveDrain();
        clearTimeout(timeout);
        // Release native memory before the surviving client's worker election.
        void host?.close().catch(() => {});
        host = undefined;
        try { send({ type: 'leave' }); } catch { /* the worker may already have stopped */ }
        releaseLock?.();
        port.close();
        current?.listener({ kind: 'error', text: 'The device connection closed.' });
        if (!ready) rejectReady(new Error('The device connection closed.'));
    }
    function fail(text: string) {
        if (closed) return;
        if (!ready) rejectReady(new SharedWorkerUnavailable(text));
        current?.listener({ kind: 'error', text });
        close();
    }
    worker.onerror = () => fail('The shared local model worker stopped.');
    port.onmessageerror = () => fail('Invalid response from the shared local model.');
    port.addEventListener('close', () => fail('The shared local model connection closed.'), { once: true });
    port.onmessage = ({ data }: MessageEvent<ToClient>) => {
        if (closed) return;
        if (data.type === 'ready') {
            ready = true;
            clearTimeout(timeout);
            resolveReady();
        } else if (data.type === 'host') {
            host ??= createDeviceHost(engine, send);
            host.receive(data);
        } else if (data.type === 'stop') host?.receive(data);
        else if (data.type === 'release') host?.receive(data);
        else if (data.type === 'drained') resolveDrain();
        else if (data.type === 'detached') close();
        else if (data.type === 'retire') {
            const native = host;
            host = undefined;
            const acknowledge = () => {
                if (!closed) send({ type: 'retired' });
            };
            void Promise.resolve(native?.close()).then(acknowledge, acknowledge);
        }
        else if (data.type === 'result' && current?.request === data.request) current.listener(data.event);
    };
    const open = () => { if (!closed) send({ type: 'open', engine }); };
    if (navigator.locks) {
        void navigator.locks.request(lockName, async () => {
            if (closed) return;
            const held = new Promise<void>(resolve => { releaseLock = resolve; });
            send({ type: 'open', engine, lock: lockName });
            await held;
        }).catch(open);
    } else open();

    return {
        close,
        detach() {
            if (!detached && !closed) {
                detached = true;
                current?.listener({ kind: 'error', text: 'The device chat closed.' });
                if (ready) send({ type: 'detach' });
                else close();
            }
            return drain;
        },
        get closed() { return closed; },
        async run(job: DeviceJob, signal: AbortSignal, status: (text: string) => void, render: (text: string) => void) {
            // Closing the chat also rejects the handshake. If a turn is cancelled during
            // startup it submits no work, while the connection remains usable.
            const request = ++sequence;
            await new Promise<void>((resolve, reject) => {
                const aborted = () => reject(signal.reason);
                signal.addEventListener('abort', aborted, { once: true });
                handshake.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
                if (signal.aborted) aborted();
            });
            signal.throwIfAborted();
            if (closed) throw new Error('The device connection closed.');
            await new Promise<void>((resolve, reject) => {
                const finish = (error?: unknown) => {
                    signal.removeEventListener('abort', aborted);
                    current = undefined;
                    if (error) reject(error); else resolve();
                };
                const aborted = () => {
                    try { send({ type: 'cancel', request }); }
                    finally { finish(signal.reason ?? new DOMException('Cancelled', 'AbortError')); }
                };
                current = { request, listener(event) {
                    if (event.kind === 'status') status(event.text);
                    else if (event.kind === 'reply') render(event.text);
                    else if (event.kind === 'error') finish(new Error(event.text));
                    else finish();
                }};
                signal.addEventListener('abort', aborted, { once: true });
                try { send({ type: 'run', request, job }); }
                catch (error) { finish(error); }
            });
        },
    };
}

/** One client per chat; opening the panel alone does not start or load an engine. */
export function createSharedDeviceSession(scope: string): DeviceSession {
    if (!scope) return createDeviceSession();
    let connection: ReturnType<typeof connect> | undefined;
    let selected: DeviceRuntime | undefined;
    let fallback: DeviceSession | undefined;
    let active = false;
    let closed = false;
    function disconnect(force = false) {
        const drained = force ? connection?.close() : connection?.detach();
        connection = undefined;
        const local = fallback?.close();
        fallback = undefined;
        selected = undefined;
        return Promise.all([drained, local]).then(() => {});
    }
    function revoke() {
        closed = true;
        void disconnect(true);
        untrack();
        window.removeEventListener('pagehide', revoke);
    }
    const untrack = track(scope, revoke);
    window.addEventListener('pagehide', revoke);
    return {
        async generate(engine, messages, context, url, signal, status, render, conversationId, completion) {
            signal.throwIfAborted();
            if (closed) throw new Error('Device session closed.');
            if (active) throw new Error('Device inference is busy.');
            active = true;
            try {
                const hostEngine = engine === 'zig-fast-256' ? 'zig' : engine;
                if (selected !== hostEngine || connection?.closed) await disconnect();
                if (closed) throw new Error('Device session closed.');
                signal.throwIfAborted();
                selected = hostEngine;
                if (!connection && !fallback) {
                    if (typeof SharedWorker === 'function') {
                        try { connection = connect(hostEngine, scope); }
                        catch { fallback = createDeviceSession(); }
                    } else fallback = createDeviceSession();
                }
                if (fallback) {
                    await fallback.generate(engine, messages, context, url, signal, status, render, conversationId, completion);
                } else {
                    try {
                        await connection!.run({ messages, context, url, fast256: engine === 'zig-fast-256', completion }, signal, status, render);
                    } catch (error) {
                        if (!(error instanceof SharedWorkerUnavailable) || closed || signal.aborted) throw error;
                        // Handshake failed before sending the request. Retry once in this tab.
                        await disconnect();
                        if (closed) throw new Error('Device session closed.');
                        signal.throwIfAborted();
                        selected = hostEngine;
                        fallback = createDeviceSession();
                        await fallback.generate(engine, messages, context, url, signal, status, render, conversationId, completion);
                    }
                }
            } finally { active = false; }
        },
        close() {
            closed = true;
            untrack();
            window.removeEventListener('pagehide', revoke);
            return disconnect();
        },
    };
}
