import { renderHook, waitFor, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { emptyDirectoryConfiguration } from '@frontbase/edge-core/directory/configuration';
import { useIframeCanvas } from './useIframeCanvas';
import { fetchReRender, fetchBuilderRender } from '@/lib/builder/builderApi';
vi.mock('@/lib/builder/builderApi', () => ({ fetchReRender: vi.fn().mockResolvedValue({ html: '<p>Preview</p>' }), fetchBuilderRender: vi.fn().mockResolvedValue({ html: '<p>Preview</p>' }) }));
vi.mock('@/components/dashboard/menus/api', () => ({ menuPublicationRequest: vi.fn(async (_url: string, init: any) => ({ ok: true, json: async () => ({ layout: JSON.parse(String(init.body)).layout }) })) }));
import { restoredPreviewLocale } from '@/lib/offline-builder/previewLocale';
vi.mock('@/lib/offline-builder/previewLocale', () => ({ restoredPreviewLocale: vi.fn(async () => undefined), rememberPreviewLocale: vi.fn(async () => {}) }));
import { localPagesActive } from '@/lib/offline-builder/drafts';
import { renderOfflineDraft } from '@/lib/offline-builder/render';
import { useAuthStore } from '@/stores/auth';
vi.mock('@/lib/offline-builder/drafts', () => ({ localPagesActive: vi.fn(() => false) }));
vi.mock('@/lib/offline-builder/render', () => ({ renderOfflineDraft: vi.fn(async () => '<div>Offline</div>') }));
const config = emptyDirectoryConfiguration(); config.site.name = 'USA';
const page: any = { id: 'p', name: 'Owner title', slug: 'owner', layoutData: { root: { siteConfiguration: { version: 1, role: 'program' } }, content: [{ id: 'name', type: 'Text', props: { text: 'Original', siteBindings: { text: 'site.name' } } }] } };
afterEach(() => { cleanup(); vi.mocked(localPagesActive).mockReturnValue(false); vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe('shared canvas preview', () => {
    it('uses authenticated settings for the renderer without altering the authoring layout', async () => {
        const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ draft: { schemaVersion: 1, revision: 1, configuration: config } }) }); vi.stubGlobal('fetch', fetch);
        const before = JSON.stringify(page); const { result } = renderHook(() => useIframeCanvas(page));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(fetch.mock.calls[0][1].credentials).toBe('include');
        expect(vi.mocked(fetchReRender).mock.calls[0][0].layout.content[0].props?.text).toBe('USA');
        expect(JSON.stringify(page)).toBe(before);
    });
    it('fails closed when the authenticated configuration is unavailable', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false })); const { result } = renderHook(() => useIframeCanvas(page));
        await waitFor(() => expect(result.current.status).toBe('error')); expect(result.current.html).toBe('');
        expect(fetchReRender).not.toHaveBeenCalled(); expect(fetchBuilderRender).not.toHaveBeenCalled();
    });
    it('refreshes the shared revision on returning to the builder', async () => {
        let name = 'USA'; vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => ({ ok: true, json: async () => ({ draft: { schemaVersion: 1, revision: 2, configuration: { ...config, site: { ...config.site, name } } } }) })));
        const { result } = renderHook(() => useIframeCanvas(page)); await waitFor(() => expect(result.current.status).toBe('ready'));
        name = 'Hungary'; act(() => window.dispatchEvent(new Event('focus')));
        await waitFor(() => expect(vi.mocked(fetchReRender).mock.calls.at(-1)?.[0].layout.content[0].props?.text).toBe('Hungary'));
    });
    it('renders registered rows without saving a data snapshot in the authoring page',async()=>{
        const bound:any=structuredClone(page);bound.layoutData.content.push({id:'cards',type:'Repeater',props:{directoryQuery:{version:1,queryId:'directory.institution.list',params:{}}},children:[{id:'title',type:'Heading',props:{text:'Template',recordBindings:{text:'title'}}}]});
        const before=JSON.stringify(bound);
        vi.stubGlobal('fetch',vi.fn().mockImplementation(async(url)=>({ok:true,json:async()=>url.endsWith('/preview/')?{revision:2,queryId:'directory.institution.list',rows:[{title:'Connected College'}]}:{draft:{schemaVersion:1,revision:2,configuration:config}}})));
        const {result}=renderHook(()=>useIframeCanvas(bound));await waitFor(()=>expect(result.current.status).toBe('ready'));
        expect(vi.mocked(fetchReRender).mock.calls.at(-1)?.[0].layout.content[1].children?.[0].props?.text).toBe('Connected College');expect(JSON.stringify(bound)).toBe(before);
    });
    it('projects the current draft using the selected record URL and language', async () => {
        const layout = structuredClone(page.layoutData);
        const localized = { ...layout, content: [{ ...layout.content[0], props: { text: 'إعلان' } }] };
        const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ layout: localized, locale: 'ar' }) });
        vi.stubGlobal('fetch', fetcher);
        const { result } = renderHook(() => useIframeCanvas(page, undefined, false, undefined, '/ar/college/program/'));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(fetcher.mock.calls[0][0]).toBe('/api/frontend-edit/canvas-preview/');
        expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ pageId: page.id, path: '/ar/college/program/', layout });
        expect(vi.mocked(fetchReRender).mock.calls[0][0]).toMatchObject({ layout: localized, pageData: { locale: 'ar', direction: 'rtl' } });
        expect(page.layoutData).toEqual(layout);
    });
    it('clears a previously rendered canvas when the query becomes unavailable',async()=>{
        const bound:any=structuredClone(page);bound.layoutData.content.push({id:'cards',type:'Repeater',props:{directoryQuery:{version:1,queryId:'directory.institution.list',params:{}}},children:[]});let unavailable=false;
        vi.stubGlobal('fetch',vi.fn().mockImplementation(async(url)=>url.endsWith('/preview/')?{ok:!unavailable,json:async()=>({revision:2,queryId:'directory.institution.list',rows:[]})}:{ok:true,json:async()=>({draft:{schemaVersion:1,revision:2,configuration:config}})}));
        const {result}=renderHook(()=>useIframeCanvas(bound));await waitFor(()=>expect(result.current.status).toBe('ready'));unavailable=true;act(()=>window.dispatchEvent(new Event('focus')));
        await waitFor(()=>expect(result.current.status).toBe('error'));expect(result.current.html).toBe('');
    });
});

describe('record preview and offline continuity', () => {
    it('projects the authored Saved View binding without rewriting nested editor state', async () => {
        const mixed = structuredClone(page);
        const authored = { dataSourceId: 'source', tableName: 'programs', viewId: 'eligible', columnOrder: ['id', 'title'] };
        const binding = { ...authored, datasourceId: 'source', dataRequest: { fetchStrategy: 'proxy', url: '', body: {} } };
        const table = { id: 'summary', type: 'DataTable', props: { binding }, binding };
        mixed.layoutData.content.push({ id: 'wrap', type: 'Container', props: {}, children: [table] });
        const before = structuredClone(mixed);
        const post = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ layout: page.layoutData, locale: 'en' }) });
        vi.stubGlobal('fetch', post);
        const { result } = renderHook(() => useIframeCanvas(mixed, undefined, false, undefined, '/college/'));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        const sent = JSON.parse(post.mock.calls[0][1].body).layout.content[1].children[0];
        expect(sent.props.binding).toEqual(authored);
        expect(sent).not.toHaveProperty('binding');
        expect(mixed).toEqual(before);
    });

    it.each([['ar-KW', 'rtl'], ['en', 'ltr']])('retains only the %s language across offline edits', async (locale, direction) => {
        const projected = { ...page.layoutData, content: [{ id: 'private', type: 'Text', props: { text: 'Live value' } }] };
        const post = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ layout: projected, locale }) });
        vi.stubGlobal('fetch', post);
        // Route segment deliberately differs from locale. Only the server resolves the language.
        const { result, rerender } = renderHook(({ draft, path }) => useIframeCanvas(draft, undefined, false, undefined, path),
            { initialProps: { draft: page, path: '/college/' } });
        await waitFor(() => expect(result.current.status).toBe('ready'));
        vi.mocked(localPagesActive).mockReturnValue(true);
        const edit = structuredClone(page);
        edit.layoutData.content[0].props.text = 'Edited';
        rerender({ draft: edit, path: '/college/' });
        await waitFor(() => expect(renderOfflineDraft).toHaveBeenCalledTimes(1));
        expect(vi.mocked(renderOfflineDraft).mock.calls[0][0]).toMatchObject({
            layout: edit.layoutData, pageData: { locale, direction },
        });
        rerender({ draft: edit, path: '/another/' });
        await waitFor(() => expect(renderOfflineDraft).toHaveBeenCalledTimes(2));
        expect(vi.mocked(renderOfflineDraft).mock.calls[1][0]).not.toHaveProperty('pageData.locale');
        expect(post).toHaveBeenCalledTimes(1);
    });

    it('drops the previous language on workspace switch', async () => {
        const original = useAuthStore.getState().tenant;
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ layout: page.layoutData, locale: 'ar' }) }));
        const { result, unmount } = renderHook(() => useIframeCanvas(page, undefined, false, undefined, '/college/'));
        try {
            await waitFor(() => expect(result.current.status).toBe('ready'));
            vi.mocked(localPagesActive).mockReturnValue(true);
            act(() => useAuthStore.setState({ tenant: { id: 'other', name: 'Other', slug: 'other', plan: 'test', status: 'active' } }));
            await waitFor(() => expect(renderOfflineDraft).toHaveBeenCalledTimes(1));
            expect(vi.mocked(renderOfflineDraft).mock.calls[0][0]).not.toHaveProperty('pageData.locale');
        } finally {
            unmount();
            useAuthStore.setState({ tenant: original });
        }
    });

    it.each([['ar', 'rtl'], ['en', 'ltr']])('uses the same implicit origin on cold %s reopen', async (locale, direction) => {
        vi.mocked(localPagesActive).mockReturnValue(true);
        vi.mocked(restoredPreviewLocale).mockResolvedValueOnce(locale);
        const { result } = renderHook(() => useIframeCanvas(page, undefined, false, undefined, '/record/'));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(restoredPreviewLocale).toHaveBeenCalledWith(page.id, JSON.stringify([location.origin, '/record/']));
        expect(vi.mocked(renderOfflineDraft).mock.calls[0][0]).toMatchObject({pageData:{locale,direction}});
        expect(fetchReRender).not.toHaveBeenCalled();
    });
    it('does not infer locale from the pathname of an untagged ordinary page', async () => {
        vi.mocked(localPagesActive).mockReturnValue(true);
        const plain = { ...page, layoutData:{ ...page.layoutData, root:{} } };
        const { result } = renderHook(() => useIframeCanvas(plain, undefined, false, undefined, '/ar/'));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(restoredPreviewLocale).not.toHaveBeenCalled();
        expect(vi.mocked(renderOfflineDraft).mock.calls[0][0]).not.toHaveProperty('pageData.locale');
    });
    it('uses the authored locale for a fresh offline page without a live response', async () => {
        vi.mocked(localPagesActive).mockReturnValue(true);
        const draft = { ...page, layoutData: { ...page.layoutData, root: { localeNavigation: { locale: 'ar' } } } };
        const { result } = renderHook(() => useIframeCanvas(draft));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(vi.mocked(renderOfflineDraft).mock.calls[0][0]).toMatchObject({ pageData: { locale: 'ar', direction: 'rtl' } });
    });
});
