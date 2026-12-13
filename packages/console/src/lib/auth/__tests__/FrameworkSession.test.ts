import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';
import { createAuthClient, getAuthClient, resetAuthClient } from '../AuthClientFactory';

vi.mock('@/lib/edition', () => ({ isCloud: () => true }));

const master = { id: 'root', tenant_slug: '_root', role: 'master', is_master: true };
const owner = { id: 'owner', tenant_slug: 'demo', role: 'owner', is_master: false };

describe('framework cloud session in the dashboard', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_AUTH_PROVIDER', '');
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    resetAuthClient();
    useAuthStore.getState().cleanupAuthState();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('shares one session check, refreshes roles and ignores standalone clients', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ user: master }))
      .mockResolvedValueOnce(Response.json({ user: owner }))
      .mockResolvedValueOnce(Response.json({ user: owner }));
    const client = getAuthClient();
    expect(await Promise.all([client.verifySession(), client.verifySession()])).toEqual([true, true]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().user).toEqual(master);
    await createAuthClient().verifySession();
    expect(useAuthStore.getState().user).toEqual(master);
    await client.verifySession();
    expect(useAuthStore.getState()).toMatchObject({ user: owner, isAuthenticated: true });
  });

  it('ignores a delayed master session after logout', async () => {
    let deliver!: (response: Response) => void;
    vi.mocked(fetch)
      .mockImplementationOnce(() => new Promise<Response>(resolve => { deliver = resolve; }))
      .mockResolvedValueOnce(Response.json({}));
    const client = getAuthClient();
    const pending = client.verifySession();
    await client.logout();
    deliver(Response.json({ user: master }));
    expect(await pending).toBe(false);
    expect(useAuthStore.getState()).toMatchObject({ user: null, isAuthenticated: false });
  });
});
