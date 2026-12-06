import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageChannel as NativeChannel } from 'node:worker_threads';
import { createDeviceFrameSession } from './deviceFrameClient';
import { revokeDeviceScope } from './deviceScope';

const direct = vi.hoisted(() => ({ generate: vi.fn(), close: vi.fn() }));
vi.mock('./deviceRuntimeSessions', () => ({ createDeviceSession: () => direct }));

function submit(session: ReturnType<typeof createDeviceFrameSession>, signal: AbortSignal, render = vi.fn()) {
    return session.generate('wllama', [{ role: 'user', content: 'ping' }], 4096, '/model.gguf', signal, vi.fn(), render);
}

function accept(frame: HTMLIFrameElement, isolated = true) {
    const connected = new Promise<MessagePort>(resolve => {
        vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((message: unknown, origin?: string | WindowPostMessageOptions, transfer?: Transferable[]) => {
            expect(origin).toBe(location.origin);
            if ((message as { type?: string })?.type === 'frontbase-device-revoke') return;
            const host = transfer![0] as MessagePort;
            host.postMessage({ ready: true, isolated });
            resolve(host);
        });
    });
    frame.dispatchEvent(new Event('load'));
    return connected;
}

const frame = () => document.querySelector('iframe')!;

describe('device inference frame', () => {
    beforeEach(() => {
        vi.stubGlobal('MessageChannel', NativeChannel);
        direct.generate.mockReset();
        direct.close.mockReset();
    });
    afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

    it('aborts a pending handshake immediately and reconnects on the next turn', async () => {
        const session = createDeviceFrameSession();
        const controller = new AbortController();
        const pending = submit(session, controller.signal);
        expect(frame()).toBeTruthy();
        controller.abort();
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        expect(frame()).toBeNull();
        expect(direct.generate).not.toHaveBeenCalled();
        const render = vi.fn();
        const next = submit(session, new AbortController().signal, render);
        const host = await accept(frame());
        host.onmessage = event => {
            event.ports[0].postMessage({ kind: 'reply', text: 'pong' });
            event.ports[0].postMessage({ kind: 'done' });
            event.ports[0].close();
        };
        await next;
        expect(render).toHaveBeenCalledWith('pong');
        session.close();
        host.close();
    });

    it.each([true, false])('preserves the selected fast mode with frame isolation %s', async isolated => {
        const session = createDeviceFrameSession();
        direct.generate.mockResolvedValue(undefined);
        const signal = new AbortController().signal;
        const messages = [{ role: 'user' as const, content: 'ping' }];
        const status = vi.fn(), render = vi.fn();
        const done = session.generate('zig-fast-256', messages, 4096, '/model.gguf', signal, status, render);
        const host = await accept(frame(), isolated);
        try {
            if (isolated) {
                const request = await new Promise<MessageEvent>(resolve => { host.onmessage = resolve; });
                expect(request.data.engine).toBe('zig-fast-256');
                request.ports[0].postMessage({ kind: 'done' });
                request.ports[0].close();
            }
            await done;
            if (!isolated) expect(direct.generate).toHaveBeenCalledWith('zig-fast-256', messages, 4096, '/model.gguf', expect.anything(), status, render);
        } finally { session.close(); host.close(); }
    });

    it('retains a shared host and orders cancellation before a retry', async () => {
        const session = createDeviceFrameSession('workspace');
        const controller = new AbortController();
        const first = submit(session, controller.signal);
        const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
        const originalFrame = frame();
        const host = await accept(originalFrame);
        const events: {id?: string; cancel?: string}[] = [];
        host.onmessage = event => {
            events.push(event.data);
            if (events.length === 3) event.ports[0].postMessage({ kind: 'done' });
            event.ports[0]?.close();
        };
        await vi.waitFor(() => expect(events).toHaveLength(1));
        controller.abort();
        const retry = submit(session, new AbortController().signal);
        await rejected;
        await retry;
        expect(frame()).toBe(originalFrame);
        expect(events[1].cancel).toBe(events[0].id);
        expect(events[2].id).not.toBe(events[0].id);
        session.close();
        host.close();
    });

    it('discards the executing frame on abort so an immediate retry gets a fresh host', async () => {
        const session = createDeviceFrameSession();
        const controller = new AbortController();
        const first = submit(session, controller.signal);
        const oldFrame = frame();
        const oldHost = await accept(oldFrame);
        const oldReply = await new Promise<MessagePort>(resolve => { oldHost.onmessage = e => resolve(e.ports[0]); });
        controller.abort();
        const next = submit(session, new AbortController().signal);
        expect(frame()).not.toBe(oldFrame);
        await expect(first).rejects.toMatchObject({ name: 'AbortError' });
        const newHost = await accept(frame());
        newHost.onmessage = e => { e.ports[0].postMessage({ kind: 'done' }); e.ports[0].close(); };
        await next;
        session.close();
        oldReply.close(); oldHost.close(); newHost.close();
    });

    it('keeps one isolated host shell across closed chats until its authenticated scope is invalidated', async () => {
        const first = createDeviceFrameSession('user-one/project');
        const initial = submit(first, new AbortController().signal);
        const shared = frame();
        const host = await accept(shared);
        host.onmessage = event => {
            event.ports[0]?.postMessage({ kind: 'done' });
            event.ports[0]?.close();
        };
        await initial;
        first.close();
        expect(frame()).toBe(shared);

        const second = createDeviceFrameSession('user-one/project');
        const next = submit(second, new AbortController().signal);
        const peer = await accept(shared);
        peer.onmessage = event => {
            event.ports[0]?.postMessage({ kind: 'done' });
            event.ports[0]?.close();
        };
        await next;
        expect(document.querySelectorAll('iframe')).toHaveLength(1);
        revokeDeviceScope('user-one/project');
        expect(frame()).toBeNull();
        await expect(submit(second, new AbortController().signal)).rejects.toThrow('closed');
        host.close();
        peer.close();
    });

    it('cancels and closes the single-thread fallback exactly once, even during an unfinished turn', async () => {
        const session = createDeviceFrameSession();
        const controller = new AbortController();
        direct.generate.mockImplementation(() => new Promise<void>(() => {}));
        const running = submit(session, controller.signal);
        const host = await accept(frame(), false);
        await vi.waitFor(() => expect(direct.generate).toHaveBeenCalledOnce());
        session.close();
        session.close();
        await expect(running).rejects.toMatchObject({ name: 'AbortError' });
        expect(direct.close).toHaveBeenCalledOnce();
        expect(frame()).toBeNull();
        host.close();
    });
});
