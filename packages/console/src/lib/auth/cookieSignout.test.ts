import { afterEach, expect, it, vi } from 'vitest';
import { cookieSessionRevision, didCookieSignoutSince, publishCookieSignout, subscribeCookieSignouts } from './cookieSignout';
import { CookieAuthClient } from './CookieAuthClient';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/stores/auth', () => ({
    useAuthStore: { subscribe: vi.fn(), getState: vi.fn(), setState: vi.fn() },
}));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); window.localStorage.clear(); });

function dispatchStorage(key: string, newValue: string | null) {
    const event = new StorageEvent('storage', { key, newValue });
    // The project test setup replaces the native Storage object.
    Object.defineProperty(event, 'storageArea', { value: window.localStorage });
    window.dispatchEvent(event);
}

it('announces only the real account on deliberate logout and retains no credential or storage marker', async () => {
    const write = vi.spyOn(window.localStorage, 'setItem');
    const client = new CookieAuthClient({ apiBaseUrl: '', mode: 'cookie' });
    vi.mocked(useAuthStore.getState).mockReturnValue({
        user: { id: 'impersonated' }, _realUser: { id: 'owner' }, token: 'private-token',
    } as ReturnType<typeof useAuthStore.getState>);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const start = cookieSessionRevision();
    await client.logout();
    expect(write.mock.calls).toEqual([['frontbase:cookie-signout', 'owner']]);
    expect(window.localStorage.length).toBe(0);
    expect(didCookieSignoutSince('owner', start)).toBe(true);
    expect(didCookieSignoutSince('impersonated', start)).toBe(false);
});

it('revokes the matching account across projects and ignores unrelated changes, startup and other accounts', () => {
    let id: string | undefined;
    const clear = vi.fn();
    const stop = subscribeCookieSignouts(() => id, clear);
    expect(clear).not.toHaveBeenCalled();
    id = 'same-account';
    dispatchStorage('frontbase-auth', '{}');
    dispatchStorage('frontbase:cookie-signout', 'unrelated-account');
    dispatchStorage('frontbase:cookie-signout', null);
    expect(clear).not.toHaveBeenCalled();
    dispatchStorage('frontbase:cookie-signout', id);
    expect(clear).toHaveBeenCalledOnce();
    stop();
    dispatchStorage('frontbase:cookie-signout', id);
    expect(clear).toHaveBeenCalledOnce();
});

it('discards a delayed /me response across logout and permits subsequent server-authenticated sessions', async () => {
    const user = { id: 'racing-signout' };
    const client = new CookieAuthClient({ apiBaseUrl: '', mode: 'cookie' });
    let respond!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { respond = resolve; })));
    const stale = client.getSession();
    publishCookieSignout(user.id);
    respond(Response.json({ user }));
    expect((await stale).isAuthenticated).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ user })));
    expect((await client.getSession()).user).toEqual(user);
});

it('ignores a matching account sign-in already in flight during signout', async () => {
    const user = { id: 'password-race' };
    const client = new CookieAuthClient({ apiBaseUrl: '', mode: 'cookie' });
    let respond!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { respond = resolve; })));
    const stale = client.login({ email: 'example@example.test', password: 'fixture' });
    publishCookieSignout(user.id);
    respond(Response.json({ user }));
    expect((await stale).success).toBe(false);
    expect(useAuthStore.setState).not.toHaveBeenCalled();
});
