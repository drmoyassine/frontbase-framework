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
    it('drops the online discovery assignment and its routing tag on device fallback',async()=>{
        const online={...first,routingTag:'current',discovery:true};
        vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json(online))
            .mockRejectedValueOnce(new TypeError('Disconnected')));
        const session=workspaceReader();
        expect((await session.read()).settings.discovery).toBe(true);
        const fallback=await session.read();
        expect(fallback.localOnly).toBe(true);
        expect(fallback.settings.discovery).toBeUndefined();
        expect(fallback.settings.routingTag).toBeUndefined();
        expect(fallback.settings.allowLinkedMemory).toBeUndefined();
    });

    it('rejects a changed guidance catalog before reading a body',async()=>{
        const {workspaceGuidance}=await import('./workspaceGuidance');
        const recipient={
            scope:{preset:'shared',tenant:'_root',workspace:'west',space:'library',audience:'team'},
            actor:{kind:'user',issuer:'frontbase',id:'u'},agent:{id:'workspace.u',revision:'3'},
        };
        const grant={recipient,labels:[{topic:'t',revision:1,stamp:'s',kind:'knowledge',
            qualifiers:[],appliesWhen:'kit collection'}],pool:'previous',skills:[]};
        const request=vi.fn().mockResolvedValueOnce(Response.json(grant))
            .mockResolvedValueOnce(Response.json({...grant,pool:'current'}));
        vi.stubGlobal('fetch',request);
        const signal=new AbortController().signal;
        const source=await workspaceGuidance('revision',signal);
        expect((await source!.catalog(signal)).length).toBe(1);
        await expect(source!.catalog(signal)).rejects.toThrow('changed');
        expect(request).toHaveBeenCalledTimes(2);
        for(const [,init] of request.mock.calls){
            expect(init.cache).toBe('no-store');
            expect(new Headers(init.headers).has('x-frontbase-guidance-read')).toBe(false);
        }
    });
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
