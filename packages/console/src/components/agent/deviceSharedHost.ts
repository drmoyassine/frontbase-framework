import { createDeviceSession } from './deviceRuntimeSessions';
import type { DeviceRuntime } from './deviceRuntimeSessions';
import type { ToBroker, ToClient } from './deviceSharedBroker';

export function createDeviceHost(engine: DeviceRuntime, send: (message: ToBroker) => void) {
    let session = createDeviceSession();
    let active: { run: number; controller: AbortController } | undefined;
    let closed = false;
    let releases: Promise<void> = Promise.resolve();

    async function execute(message: Extract<ToClient, { type: 'host' }>) {
        const result = (event: Extract<ToBroker, { type: 'result' }>['event']) => {
            if (!closed) send({ type: 'result', run: message.run, event });
        };
        if (active) { result({ kind: 'error', text: 'The local model host is busy.' }); return; }
        const controller = new AbortController();
        active = { run: message.run, controller };
        try {
            await releases;
            controller.signal.throwIfAborted();
            const { messages, context, url } = message.job;
            await session.generate(engine === 'zig' && message.job.fast256 ? 'zig-fast-256' : engine, messages, context, url, controller.signal,
                text => result({ kind: 'status', text }), text => result({ kind: 'reply', text }), message.conversation, message.job.completion);
            result({ kind: 'done' });
        } catch (error) {
            result({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
        } finally { active = undefined; }
    }
    return {
        receive(message: ToClient) {
            if (closed) return;
            if (message.type === 'host') void execute(message);
            else if (message.type === 'stop' && active?.run === message.run) active.controller.abort();
            else if (message.type === 'release') {
                releases = releases.then(async () => {
                    try { await session.releaseConversation?.(message.conversation, message.job.completion); }
                    catch {
                        // If native state cannot be dropped, replace that host's runtime before its next request.
                        const stale = session;
                        session = createDeviceSession();
                        await Promise.resolve().then(() => stale.close()).catch(() => {});
                    }
                });
            }
        },
        async close() {
            closed = true;
            active?.controller.abort();
            try { await releases; } finally { await session.close(); }
        },
    };
}
