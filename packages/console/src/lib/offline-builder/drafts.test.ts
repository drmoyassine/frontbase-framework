import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Page } from '@/types/builder';
import { rememberPreviewLocale, restoredPreviewLocale } from './previewLocale';
import { offlineAuthChanged, mustLockWorkspace, setOfflineBuilderActive } from './mode';
import { assertAdminSessionRequest } from '@/lib/sessionRecovery';
import { createPage, getPages, updatePage } from '@/services/pages-api';
import { openWorkspaceOffline } from '../../../../frontagent/src/offline/client';
import { assertPublicationReady, createBuilderPage, pageRevision, reviewableDrafts, saveBuilderPage, isConnectionFailure, newOfflinePage, prepareBuilderOffline, preparedPages, probeBuilderSession, rememberOnlinePage,
    recordOfflineDraft, resolveDraft, syncBuilderDrafts, type BuilderStore } from './drafts';

vi.mock('@/services/pages-api', () => ({ getPages:vi.fn(), createPage:vi.fn(), updatePage:vi.fn() }));
vi.mock('@/sw/registerBuilderSw', () => ({ registerBuilderSw:async () => ({ok:true}) }));
vi.mock('../../../../frontagent/src/offline/client', () => ({
    hasWorkspaceOffline:()=>true, openWorkspaceOffline:vi.fn(), currentWorkspaceOffline:()=>store,
}));
const page: Page = {
    id:'one', name:'News', slug:'news', isPublic:false, isHomepage:false, createdAt:'a', updatedAt:'b',
    contentHash:'a'.repeat(64), layoutData:{root:{},content:[]},
};
const edited = {...page, title:'Offline'};
let store: BuilderStore;
let data: Map<string,unknown>;
let session: { id:string; role:string; tenant_slug:string };
const api = vi.mocked(getPages);
const update = vi.mocked(updatePage);
const create = vi.mocked(createPage);

beforeEach(async () => {
    vi.resetAllMocks();
    Object.defineProperty(navigator, 'locks', { configurable:true,value:{request:(_:unknown,fn:()=>unknown)=>fn()} });
    data = new Map();
    store = {
        scope:crypto.randomUUID(), verified:true,
        getLocal:async (key:string)=>structuredClone(data.get(key)),
        putLocal:async (key:string,value:unknown)=>{data.set(key,structuredClone(value));},
        removeLocal:async (key:string)=>{data.delete(key);},
        listLocal:async (prefix:string)=>[...data].filter(([key])=>key.startsWith(prefix)).map(([key,value])=>({key,value})),
    } as unknown as BuilderStore;
    session = {id:'a',tenant_slug:'workspace',role:'admin'};
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({user:session})));
    vi.mocked(openWorkspaceOffline).mockResolvedValue(store);
    api.mockResolvedValue([page]);
    await prepareBuilderOffline(store);
    expect(await preparedPages(store)).toEqual([page]);
});

describe('offline workspace drafts',()=>{
    it('stores only route-scoped locale hints with the prepared owner and reads them after cold unlock', async()=>{
        const owner={user:'a',tenant:'workspace'};
        await rememberPreviewLocale(page.id,'/one/','ar',owner);
        await rememberPreviewLocale(page.id,'/two/','en',owner);
        await rememberPreviewLocale(page.id,'/one/','en',{...owner,user:'other'});
        await rememberPreviewLocale(page.id,'/one/','en',{...owner,tenant:'other'});
        expect(await restoredPreviewLocale(page.id,'/one/')).toBeUndefined();
        setOfflineBuilderActive(true);
        try {
            store.verified=false;
            await rememberPreviewLocale(page.id,'/one/','en',owner);
            expect(await restoredPreviewLocale(page.id,'/one/')).toBe('ar');
            expect(await restoredPreviewLocale(page.id,'/two/')).toBe('en');
            expect(await restoredPreviewLocale('other','/one/')).toBeUndefined();
            expect(await restoredPreviewLocale(page.id,'/ar/unknown/')).toBeUndefined();
            expect([...data.keys()].some(k=>k.includes('/one/'))).toBe(false);
            expect(await preparedPages(store)).toEqual([page]);
            expect(update).not.toHaveBeenCalled();
        } finally {setOfflineBuilderActive(false);}
    });
    it('bounds remembered routes per page and ignores invalid saved locales',async()=>{
        const owner={user:'a',tenant:'workspace'};
        for(let i=0;i<18;i++) await rememberPreviewLocale(page.id,String(i),'ar',owner);
        await rememberPreviewLocale(page.id,'18','<invalid>',owner);
        setOfflineBuilderActive(true);
        try {
            expect(await restoredPreviewLocale(page.id,'2')).toBeUndefined();
            expect(await restoredPreviewLocale(page.id,'3')).toBe('ar');
            expect(await restoredPreviewLocale(page.id,'18')).toBeUndefined();
        } finally {setOfflineBuilderActive(false);}
    });
    it('relocks a cold editor on impersonation entry, exit, role change and logout',()=>{
        const user={id:'a',tenant_slug:'workspace',role:'admin'};
        const auth=JSON.stringify({state:{user,isImpersonating:false,isAuthenticated:true}});
        const imp=JSON.stringify({state:{user,isImpersonating:true,isAuthenticated:true}});
        const changed=(oldValue:string,newValue:string|null)=>offlineAuthChanged({key:'frontbase-auth',oldValue,newValue});
        expect(changed(auth,auth)).toBe(false);
        expect(changed(auth,imp)).toBe(true);
        expect(changed(imp,auth)).toBe(true);
        expect(changed(auth,auth.replace('admin','viewer'))).toBe(true);
        expect(changed(auth,null)).toBe(true);
        expect(changed(auth,'malformed')).toBe(true);
    });
    it('locks on logout, account switch, tenant switch or impersonation',()=>{
        const signed = { isAuthenticated:true, isImpersonating:false, user:{id:'a',tenant_slug:'one'} };
        expect(mustLockWorkspace(signed,signed)).toBe(false);
        for (const change of [{isAuthenticated:false},{isImpersonating:true},{user:{id:'a',tenant_slug:'one',role:'viewer'}},{user:{id:'b',tenant_slug:'one'}},{user:{id:'a',tenant_slug:'two'}}])
            expect(mustLockWorkspace({...signed,...change},signed)).toBe(true);
    });
    it('rejects a replacement login before opening the workspace, including a different manager role', async()=>{
        const expected={id:'a',tenant:'workspace',role:'admin'};
        expect(await probeBuilderSession(expected)).toEqual({user:'a',tenant:'workspace'});
        for (const changed of [{id:'b'},{tenant_slug:'two'},{role:'owner'},{role:'viewer'}]) {
            session={id:'a',tenant_slug:'workspace',role:'admin',...changed};
            expect(await probeBuilderSession(expected)).toBe('denied');
        }
    });
    it('cannot use offline unlock to write to the dashboard',()=>{
        const path = location.pathname;
        try {
            location.pathname = '/frontbase-admin/pages';
            setOfflineBuilderActive(true);
            expect(()=>assertAdminSessionRequest('/api/pages/')).toThrow(/Reconnect/);
            expect(()=>assertAdminSessionRequest('/api/offline/workspace')).not.toThrow();
            expect(()=>assertAdminSessionRequest('/api/auth/me')).not.toThrow();
        } finally { setOfflineBuilderActive(false); location.pathname = path; }
    });
    it('refreshes the base after an online save but keeps pending drafts and refuses another identity',async()=>{
        const online={...page,title:'Saved online',updatedAt:'new'};
        await rememberOnlinePage(online);
        expect(await preparedPages(store)).toEqual([online]);
        session.id='other';
        await rememberOnlinePage(page);
        expect(await preparedPages(store)).toEqual([online]);
        session.id='a';
        await recordOfflineDraft(edited);
        await rememberOnlinePage(page);
        expect((await preparedPages(store))[0]?.title).toBe('Offline');
    });
    it('allows local unlock only on transport failure, never on HTTP denials', async()=>{
        for(const status of [401,403,404,429,500]) {
            vi.mocked(fetch).mockResolvedValueOnce(new Response('',{status}));
            expect(await probeBuilderSession()).toBe(status===401||status===403?'denied':'unavailable');
            expect(isConnectionFailure({isAxiosError:true,code:'ERR_NETWORK',response:{status}})).toBe(false);
        }
        vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
        expect(await probeBuilderSession()).toBe('offline');
        expect(isConnectionFailure({isAxiosError:true,code:'ERR_NETWORK'})).toBe(true);
    });
    it('keeps changes through reopen and conditionally pushes the latest draft once',async()=>{
        await recordOfflineDraft(edited);
        await recordOfflineDraft({...edited,title:'Latest'});
        expect((await preparedPages(store))[0]?.title).toBe('Latest');
        update.mockResolvedValue({...edited,title:'Latest',updatedAt:'d'});
        expect((await syncBuilderDrafts(store)).synced).toBe(1);
        expect(update).toHaveBeenCalledWith('one',expect.objectContaining({title:'Latest'}),page.contentHash,
            {tenant:'workspace',user:'a',updatedAt:'b'});
        expect((await syncBuilderDrafts(store)).synced).toBe(0);
        expect(update).toHaveBeenCalledTimes(1);
    });
    it('preserves both drafts on a remote title change with identical layout hash',async()=>{
        await recordOfflineDraft(edited);
        api.mockResolvedValue([{...page,title:'Server'}]);
        const review = (await syncBuilderDrafts(store)).remaining[0]!;
        expect(review.state).toBe('conflict');
        expect((await preparedPages(store))[0]?.title).toBe('Offline');
        expect(update).not.toHaveBeenCalled();
        await resolveDraft(store,review,'discard');
        expect((await preparedPages(store))[0]?.title).toBe('Server');
    });
    it('rejects a stale tab after a newer draft is already saved',async()=>{
        const item=await recordOfflineDraft(edited);
        await store.putLocal('builder:draft:one',{...item,revision:'different'});
        // Reading the latest catalog in agent chat must not advance this editor's revision.
        await preparedPages(store,false);
        await expect(recordOfflineDraft(page)).rejects.toThrow(/another tab/);
        await expect(resolveDraft(store,item,'discard')).rejects.toThrow(/newest/);
        expect((await preparedPages(store))[0]?.title).toBe('Offline');
    });
    it('rechecks the original tab role inside the sync lock before reading pages',async()=>{
        await recordOfflineDraft(edited);
        api.mockClear();
        session.role='owner';
        await expect(syncBuilderDrafts(store,{id:'a',tenant:'workspace',role:'admin'})).rejects.toThrow(/original/);
        expect(api).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });
    it('does not replay under another account or after a permission change',async()=>{
        await recordOfflineDraft(edited);
        session.id='b';
        await expect(syncBuilderDrafts(store)).rejects.toThrow(/original/);
        session.id='a';session.role='viewer';
        await expect(syncBuilderDrafts(store)).rejects.toThrow(/original/);
        expect(update).not.toHaveBeenCalled();
        expect((await preparedPages(store))[0]?.title).toBe('Offline');
    });
    it.each([403,409])('never replays an already attempted save after HTTP %i',async status=>{
        await recordOfflineDraft(edited);
        update.mockRejectedValueOnce({isAxiosError:true,response:{status}});
        if(status===403) await expect(syncBuilderDrafts(store)).rejects.toMatchObject({response:{status}});
        else await syncBuilderDrafts(store);
        expect((await syncBuilderDrafts(store)).remaining[0]?.state).toBe('conflict');
        expect((await preparedPages(store))[0]?.title).toBe('Offline');
        expect(update).toHaveBeenCalledTimes(1);
    });
    it('journals the edit before rechecking the account and sending the conditional PUT',async()=>{
        const confirmed={...edited,updatedAt:'c'};
        const actor={tenant:'workspace',user:'a'};
        const staged=()=>expect(data.get('builder:draft:one')).toMatchObject({page:{title:'Offline'},state:'sending'});
        vi.mocked(fetch).mockImplementationOnce(async()=>{ staged(); return Response.json({user:session}); });
        update.mockImplementationOnce(async()=>{ staged(); return confirmed; });
        expect(await saveBuilderPage(edited,actor,pageRevision(page))).toEqual({saved:confirmed});
        expect(update).toHaveBeenCalledWith('one',edited,page.contentHash,{...actor,updatedAt:'b'});
        expect(data.has('builder:draft:one')).toBe(false);
        expect(await preparedPages(store)).toEqual([confirmed]);
    });
    it('queues on a disconnected preflight and conditionally syncs exactly once',async()=>{
        vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
        expect(await saveBuilderPage(edited)).toEqual({});
        expect(update).not.toHaveBeenCalled();
        expect(await reviewableDrafts(store)).toEqual({remaining:[],waiting:true});
        expect(data.get('builder:draft:one')).toMatchObject({state:'pending'});
        update.mockResolvedValueOnce(edited);
        expect((await syncBuilderDrafts(store)).synced).toBe(1);
        await syncBuilderDrafts(store);
        expect(update).toHaveBeenCalledTimes(1);
    });
    it('never replays a refused save or dispatches under a changed identity',async()=>{
        session.id='another';
        await expect(saveBuilderPage(edited)).rejects.toThrow(/original/);
        session.id='a';
        expect((await syncBuilderDrafts(store)).remaining[0]?.state).toBe('conflict');
        expect(update).not.toHaveBeenCalled();
    });
    it('refuses a stale tab even when both saves are online',async()=>{
        await store.putLocal('builder:draft:one',{page:edited,revision:'other-tab',state:'pending'});
        await expect(saveBuilderPage(page)).rejects.toThrow(/another tab/);
        expect(update).not.toHaveBeenCalled();
    });
    it('leaves a newer local revision intact on a delayed acknowledgement',async()=>{
        update.mockImplementationOnce(async()=>{
            await store.putLocal('builder:draft:one',{page:edited,revision:'newer',state:'pending'});
            return edited;
        });
        expect(await saveBuilderPage(edited)).toEqual({saved:edited,cacheMiss:true});
        expect(data.get('builder:draft:one')).toMatchObject({revision:'newer'});
    });
    it('does not issue another PUT after losing the server response',async()=>{
        update.mockRejectedValueOnce({isAxiosError:true,code:'ERR_NETWORK'});
        await expect(saveBuilderPage(edited)).rejects.toMatchObject({code:'ERR_NETWORK'});
        expect(data.get('builder:draft:one')).toMatchObject({state:'sending'});
        api.mockResolvedValue([edited]);
        expect((await syncBuilderDrafts(store)).synced).toBe(1);
        expect(update).toHaveBeenCalledTimes(1);
    });
    it('uses the server response even if removing the journal entry fails',async()=>{
        vi.spyOn(store,'removeLocal').mockRejectedValueOnce(new Error('disk full'));
        update.mockResolvedValueOnce(edited);
        expect(await saveBuilderPage(edited)).toEqual({saved:edited,cacheMiss:true});
        expect(data.get('builder:draft:one')).toMatchObject({state:'sending'});
        api.mockResolvedValue([edited]);
        expect((await syncBuilderDrafts(store)).synced).toBe(1);
        expect(update).toHaveBeenCalledTimes(1);
    });
    it.each(['closed','full'])('still lets the user save online if the optional store is %s',async condition=>{
        if (condition==='closed') vi.mocked(openWorkspaceOffline).mockResolvedValueOnce(null);
        else vi.spyOn(store,'putLocal').mockRejectedValueOnce(new Error('disk full'));
        update.mockResolvedValueOnce(edited);
        const actor={tenant:'workspace',user:'a'};
        expect(await saveBuilderPage(edited,actor,pageRevision(page))).toEqual({saved:edited,cacheMiss:true});
        expect(update).toHaveBeenCalledWith('one',edited,page.contentHash,{...actor,updatedAt:'b'});
        expect(update).toHaveBeenCalledTimes(1);
    });
    it('makes a private local page when creation preflight is disconnected',async()=>{
        vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
        const result=await createBuilderPage({...page,slug:'new',isPublic:true,isHomepage:true});
        expect(result).toMatchObject({local:true,page:{isPublic:false,isHomepage:false}});
        expect(result.page.id).toMatch(/^local-/);
        expect((await syncBuilderDrafts(store)).remaining[0]?.state).toBe('new');
        expect(create).not.toHaveBeenCalled();
    });
    it('distinguishes an interrupted creation from an HTTP denial',async()=>{
        create.mockRejectedValueOnce({isAxiosError:true,response:{status:403}});
        await expect(createBuilderPage(page)).rejects.toMatchObject({response:{status:403}});
        expect(await store.listLocal('builder:draft:')).toHaveLength(0);
        create.mockRejectedValueOnce({isAxiosError:true,code:'ERR_NETWORK'});
        const {page:unknown}=await createBuilderPage({...page,slug:'fresh'});
        const entry=(await syncBuilderDrafts(store)).remaining[0]!;
        expect(entry).toMatchObject({state:'submitted',page:{id:unknown.id}});
        await expect(resolveDraft(store,entry,'copy','fresh')).rejects.toThrow(/Check the server/);
        expect(create).toHaveBeenCalledTimes(2);
    });
    it('blocks publication while an existing page has unacknowledged edits',async()=>{
        await recordOfflineDraft(edited);
        await expect(assertPublicationReady('one')).rejects.toThrow(/review/);
        await expect(assertPublicationReady('local-new')).rejects.toThrow(/Reconnect/);
        update.mockResolvedValueOnce(edited);
        await syncBuilderDrafts(store);
        await expect(assertPublicationReady('one')).resolves.toBeUndefined();
    });
    it('never retries uncertain creation or submits new pages automatically',async()=>{
        const added=await newOfflinePage({...page,slug:'fresh'});
        const entry=(await syncBuilderDrafts(store)).remaining[0]!;
        expect(entry.page.id).toBe(added.id);
        expect(create).not.toHaveBeenCalled();
        create.mockRejectedValueOnce(new TypeError('lost server response'));
        await expect(resolveDraft(store,entry,'copy','fresh')).rejects.toThrow();
        expect(create.mock.calls[0]?.[0]).toMatchObject({isPublic:false,isHomepage:false});
        const retry=(await syncBuilderDrafts(store)).remaining[0]!;
        expect(retry.state).toBe('submitted');
        await expect(resolveDraft(store,retry,'copy','fresh')).rejects.toThrow(/Check the server/);
        expect(create).toHaveBeenCalledTimes(1);
    });
});
