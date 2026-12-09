import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveVisitorProfile } from '../../../../frontagent/src/visitor-profile';
import { readWorkspaceTurnProfile, type WorkspaceAgentProfile } from './workspaceAgentProfile';

const first: WorkspaceAgentProfile = {
    profile: { name: 'Workspace Agent', systemPrompt: 'Published one', tools: ['local_date', 'pages_update'], skills: ['skill'] },
    defaultPrompt: 'Default',
    tools: [{ name: 'pages_update', label: 'Edit page', description: 'Writes content', write: true },
        { name: 'local_date', label: 'Date', description: 'Local clock', write: false }],
    skills: [{ id: 'skill', name: 'Editor', description: 'Use page editing tools' }],
};
const second = { ...first, profile: { ...first.profile!, systemPrompt: 'Published two' } };
const visitor = { name: 'Visitor', instructions: 'Published visitor persona', clock: false, runtime: 'browser' };
const endpoint = new URL('https://example.test/api/frontagent/visitor/555?tenant=workspace');

afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
});

function workspaceReader(cached?: WorkspaceAgentProfile) {
    return {
        read: (device = true, signal = new AbortController().signal) => readWorkspaceTurnProfile(
            () => cached, value => { cached = value; }, device, signal,
        ),
        snapshot: () => cached,
    };
}

describe('published workspace profile', () => {
    it('loads a new published revision on the next turn and limits fallback to device tools', async () => {
        const fetch = vi.fn()
            .mockResolvedValueOnce(Response.json(first))
            .mockResolvedValueOnce(Response.json(second))
            .mockResolvedValueOnce(new Response(null, { status: 503 }))
            .mockRejectedValueOnce(new TypeError('Network failed'));
        vi.stubGlobal('fetch', fetch);
        const state = workspaceReader();
        expect((await state.read()).settings.profile?.systemPrompt).toBe('Published one');
        expect((await state.read()).settings.profile?.systemPrompt).toBe('Published two');
        expect(await state.read()).toMatchObject({
            localOnly: true,
            settings: { profile: { systemPrompt: 'Published two', tools: ['local_date'], skills: [] },
                tools: [first.tools[1]], skills: [] },
        });
        await expect(state.read(false)).rejects.toThrow('temporarily unavailable');
        expect(fetch.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-store' });
        expect(state.snapshot()).toEqual(second);
    });

    it('clears a denied snapshot and never falls back after the next network failure', async () => {
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(new Response(null, { status: 403 }))
            .mockRejectedValueOnce(new TypeError('Network failed')));
        const state = workspaceReader(first);
        await expect(state.read()).rejects.toThrow('(403)');
        expect(state.snapshot()).toBeUndefined();
        await expect(state.read()).rejects.toThrow('temporarily unavailable');
    });

    it('does not restore cached settings for an aborted request', async () => {
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        const controller = new AbortController();
        controller.abort();
        await expect(workspaceReader(first).read(true, controller.signal)).rejects.toHaveProperty('name', 'AbortError');
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('published visitor profile', () => {
    it('picks up publication on reload, isolates tenants, and invalidates on removal', async () => {
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(Response.json(visitor))
            .mockResolvedValueOnce(Response.json({ ...visitor, instructions: 'Updated persona' }))
            .mockRejectedValueOnce(new TypeError('Offline'))
            .mockRejectedValueOnce(new TypeError('Offline'))
            .mockResolvedValueOnce(new Response(null, { status: 404 }))
            .mockRejectedValueOnce(new TypeError('Offline')));
        expect((await resolveVisitorProfile(endpoint)).fromCache).toBe(false);
        expect((await resolveVisitorProfile(endpoint)).value.instructions).toBe('Updated persona');
        expect(await resolveVisitorProfile(endpoint)).toEqual({ fromCache: true, value: { ...visitor, instructions: 'Updated persona' } });
        const differentTenant = new URL(endpoint);
        differentTenant.searchParams.set('tenant', 'other');
        await expect(resolveVisitorProfile(differentTenant)).rejects.toThrow('temporarily unavailable');
        await expect(resolveVisitorProfile(endpoint)).rejects.toThrow('(404)');
        await expect(resolveVisitorProfile(endpoint)).rejects.toThrow('temporarily unavailable');
    });

    it('removes the browser fallback if the published visitor is switched to Docker', async () => {
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(Response.json(visitor))
            .mockResolvedValueOnce(Response.json({ ...visitor, runtime: 'docker' }))
            .mockResolvedValueOnce(new Response(null, { status: 503 })));
        await resolveVisitorProfile(endpoint);
        expect((await resolveVisitorProfile(endpoint)).value.runtime).toBe('docker');
        await expect(resolveVisitorProfile(endpoint)).rejects.toThrow('temporarily unavailable');
    });
});
