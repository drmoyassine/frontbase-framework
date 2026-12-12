import { beforeEach, expect, it, vi } from 'vitest';
import { createDeviceHost } from './deviceSharedHost';
import type { ToClient } from './deviceSharedBroker';

const factory = vi.hoisted(() => vi.fn());
vi.mock('./deviceRuntimeSessions', () => ({ createDeviceSession: factory }));

const runtime = () => ({ generate: vi.fn(), releaseConversation: vi.fn(), close: vi.fn() });
const run: ToClient = {
    type: 'host', run: 1, conversation: 'remaining', queueWaitMs: 0,
    job: { context: 4096, url: '/model.gguf', messages: [{ role: 'user', content: 'hello' }] },
};

beforeEach(() => { factory.mockReset(); });

it('releases only the departing chat before serving the next borrower on the same runtime', async () => {
    const session = runtime();
    factory.mockReturnValue(session);
    let resolveRelease!: () => void;
    session.releaseConversation.mockReturnValue(new Promise<void>(resolve => { resolveRelease = resolve; }));
    const send = vi.fn();
    const host = createDeviceHost('wllama', send);
    host.receive({ type: 'release', conversation: 'departing' });
    host.receive(run);
    await Promise.resolve();
    expect(session.releaseConversation).toHaveBeenCalledWith('departing');
    expect(session.generate).not.toHaveBeenCalled();
    resolveRelease();
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'result', run: 1, event: { kind: 'done' } }));
    expect(session.generate.mock.calls[0][7]).toBe('remaining');
    expect(factory).toHaveBeenCalledOnce();
    expect(session.close).not.toHaveBeenCalled();
    await host.close();
});

it('still retires an unsafe runtime when native conversation release fails', async () => {
    const stale = runtime(), replacement = runtime();
    stale.releaseConversation.mockRejectedValue(new Error('Release failed'));
    factory.mockReturnValueOnce(stale).mockReturnValueOnce(replacement);
    const host = createDeviceHost('wllama', vi.fn());
    host.receive({ type: 'release', conversation: 'expired' });
    host.receive(run);
    await vi.waitFor(() => expect(replacement.generate).toHaveBeenCalledOnce());
    expect(stale.releaseConversation).toHaveBeenCalledWith('expired');
    expect(stale.close).toHaveBeenCalledOnce();
    expect(stale.generate).not.toHaveBeenCalled();
    await host.close();
});
