import { createDeviceSession } from './deviceRuntimeSessions';
import { createSharedDeviceSession, invalidateSharedDeviceScope } from './deviceSharedClient';
import type { DeviceRuntime } from './deviceInference';
import type { ZigTurn } from './zigTokenizer';

type Request = { id?: string; engine: DeviceRuntime; messages: ZigTurn[]; context: number; url: string };

window.addEventListener('message', event => {
    if (window.parent === window || event.source !== window.parent || event.origin !== location.origin) return;
    if (event.data?.type === 'frontbase-device-revoke' && typeof event.data.scope === 'string') {
        invalidateSharedDeviceScope(event.data.scope);
        return;
    }
    if (!event.ports[0]) return;
    const scope = event.data?.type === 'frontbase-device-connect' ? event.data.scope : undefined;
    if (event.data !== 'frontbase-device-connect' && (typeof scope !== 'string' || !scope || scope.length > 1024)) return;
    const channel = event.ports[0];
    const session = scope ? createSharedDeviceSession(scope) : createDeviceSession();
    let active: AbortController | undefined;
    let activeId: string | undefined;
    let closed = false;
    function disconnect() {
        if (closed) return;
        closed = true;
        active?.abort();
        void session.close();
        channel.close();
        window.removeEventListener('pagehide', disconnect);
    }
    channel.addEventListener('close', disconnect, { once: true });
    channel.onmessage = async ({ data, ports }: MessageEvent<Request | { cancel: string } | { close: true }>) => {
        if ('close' in data) { disconnect(); return; }
        if ('cancel' in data) {
            if (activeId && data.cancel === activeId) active?.abort();
            return;
        }
        const response = ports[0];
        if (!response) return;
        try {
            if (active && !active.signal.aborted) throw new Error('Device inference is busy.');
            if (!['wllama', 'zig', 'zig-fast-256'].includes(data.engine) || ![4096, 8192, 32768].includes(data.context)
                || new URL(data.url, location.origin).href !== location.origin + '/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf')
                throw new Error('Invalid device inference configuration.');
            const controller = new AbortController();
            active = controller;
            activeId = data.id;
            response.onmessage = e => { if (e.data === 'abort') controller.abort(); };
            try {
                await session.generate(data.engine, data.messages, data.context, data.url, controller.signal,
                    text => response.postMessage({ kind: 'status', text }),
                    text => response.postMessage({ kind: 'reply', text }));
                response.postMessage({ kind: 'done' });
            } finally { if (active === controller) active = undefined; }
        } catch (error) {
            response.postMessage({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
        } finally { response.close(); }
    };
    window.addEventListener('pagehide', disconnect, { once: true });
    channel.postMessage({ ready: true, isolated: crossOriginIsolated });
});
