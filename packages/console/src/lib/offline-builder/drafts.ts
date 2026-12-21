import type { RecoveryIdentity } from '@/lib/sessionRecovery';
import type { Page } from '@/types/builder';
import { isAxiosError } from 'axios';
import { createPage, getPages, updatePage } from '@/services/pages-api';
import { registerBuilderSw } from '@/sw/registerBuilderSw';
import { hasWorkspaceOffline, openWorkspaceOffline } from '../../../../frontagent/src/offline/client';
import { offlineBuilderActive } from './mode';

export type BuilderStore = NonNullable<Awaited<ReturnType<typeof openWorkspaceOffline>>>;
export type DraftIdentity = { tenant: string; user: string };
type Snapshot = { account: DraftIdentity; pages: Page[] };
type Base = { hash?: string; updatedAt: string; settings: string };
export type Draft = {
    page: Page;
    revision: string;
    base?: Base;
    state: 'pending' | 'new' | 'conflict' | 'submitted' | 'sending';
    reason?: string;
};
const cacheKey = 'builder:pages:v1';
const pendingKey = 'builder:draft:';
export const changedEvent = 'frontbase:drafts-changed';
const changes = () => window.dispatchEvent(new Event(changedEvent));

export function isConnectionFailure(error: unknown) {
    // Never reinterpret an HTTP response (especially 401, 403 or 5xx) as offline.
    return isAxiosError(error) && !error.response && error.code === 'ERR_NETWORK';
}

export async function probeBuilderSession(expected?: RecoveryIdentity): Promise<DraftIdentity | 'offline' | 'denied' | 'unavailable'> {
    let response: Response;
    try {
        response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store',
            redirect: 'manual', signal: AbortSignal.timeout(8000) });
    } catch (error) {
        if (error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')) return 'offline';
        throw error;
    }
    if (response.status === 401 || response.status === 403) return 'denied';
    if (!response.ok) return 'unavailable';
    const { user } = await response.json();
    if (!user?.id || !user.tenant_slug || !['master','master_admin','owner','tenant_admin','admin'].includes(user.role))
        return 'denied';
    if (expected && (expected.id !== user.id || expected.tenant !== user.tenant_slug || expected.role !== user.role))
        return 'denied';
    return { tenant: user.tenant_slug, user: user.id };
}

const same = (a: DraftIdentity, b: DraftIdentity) => a.tenant === b.tenant && a.user === b.user;
async function lock<T>(store: BuilderStore, fn: () => Promise<T>): Promise<T> {
    // The shared DB serializes individual calls. Serialize the whole read/edit/write across tabs too.
    if (!navigator.locks) throw Error('This browser cannot safely coordinate offline drafts across tabs.');
    return await navigator.locks.request('frontbase-drafts-' + store.scope, fn);
}

async function snapshot(store: BuilderStore) {
    const saved = await store.getLocal<Snapshot>(cacheKey);
    if (!saved) throw Error('Prepare offline pages while connected first.');
    return saved;
}

// Bind auxiliary preview metadata only to a successfully prepared store.
const preparedOwners = new WeakMap<BuilderStore, DraftIdentity>();
export function preparedFor(store: BuilderStore, actor: DraftIdentity) {
    const owner = preparedOwners.get(store);
    return !!owner && store.verified && same(owner, actor);
}

export async function prepareBuilderOffline(store: BuilderStore) {
    if (!store.verified) throw Error('Verify the workspace before preparing offline pages.');
    const account = await probeBuilderSession();
    if (typeof account === 'string') throw Error('Sign in to prepare this workspace.');
    const worker = await registerBuilderSw();
    if (!worker.ok) throw Error('Could not install the offline builder renderer.');
    await lock(store, async () => {
        const pages = await getPages(false, account);
        const current = await openWorkspaceOffline();
        if (!current?.verified || store.scope !== current.scope) throw Error('The workspace changed during preparation.');
        await store.putLocal(cacheKey, { account, pages });
        preparedOwners.set(store,account);
    });
}

// Retain the base actually edited by this tab. A fresher snapshot from a second tab
// must not cause an earlier local edit to overwrite the newer server copy.
const seen = new Map<string, { base?: Base; revision?: string }>();
function settings(p: Page) {
    return JSON.stringify([p.name, p.slug, p.title, p.description, p.keywords, p.isPublic, p.isHomepage]);
}
const version = (p: Page): Base => ({ hash: p.contentHash, updatedAt: p.updatedAt, settings: settings(p) });
const draftKey = (store: BuilderStore, id: string) => store.scope + ':' + id;
// Save/Create returns a new canonical revision. Refresh only that page, leaving
// any pending local edits intact and refusing to cross a workspace switch.
export async function rememberOnlinePage(page: Page) {
    if (!hasWorkspaceOffline() || offlineBuilderActive()) return;
    const store = await openWorkspaceOffline();
    if (!store?.verified) return;
    await lock(store, async () => {
        const { account, pages } = await snapshot(store);
        if (await store.getLocal(pendingKey + page.id)) return;
        const current = await probeBuilderSession();
        if (typeof current !== 'object' || !same(account,current)) return;
        const position = pages.findIndex(item => item.id === page.id);
        if (position === -1) pages.push(page);
        else pages[position] = page;
        await store.putLocal(cacheKey, {account,pages});
        seen.set(draftKey(store, page.id), {base:version(page)});
    });
}

export async function preparedPages(store: BuilderStore, observeEdits = true): Promise<Page[]> {
    return lock(store, async () => {
        const data = await snapshot(store);
        const pages = new Map(data.pages.map(p => [p.id, p]));
        if (observeEdits) for (const p of data.pages) seen.set(draftKey(store, p.id), { base: version(p) });
        for (const {value} of await store.listLocal<Draft>(pendingKey)) {
            pages.set(value.page.id, value.page);
            if (observeEdits) seen.set(draftKey(store, value.page.id), { base: value.base, revision: value.revision });
        }
        return Array.from(pages.values());
    });
}

export async function offlinePageList() {
    return preparedPages(await currentBuilderStore());
}

export async function currentBuilderStore() {
    const store = hasWorkspaceOffline() && await openWorkspaceOffline();
    if (!store) throw Error('Unlock the prepared workspace to save offline changes.');
    return store;
}

// All changes to an existing draft run under the same cross-tab lock, including
// the server acknowledgement. A crash after dispatch leaves a non-replayable
// 'sending' record, which can still be matched to a successful server write.
class DraftStorageUnavailable extends Error {}

async function journal(store: BuilderStore, page: Page, source: Snapshot, options: {
    creating?: boolean; uncertain?: boolean; base?: Base; online?: boolean;
}) {
    const key = pendingKey + page.id;
    const old = await store.getLocal<Draft>(key);
    const observed = seen.get(draftKey(store, page.id));
    if (old?.revision !== observed?.revision) throw Error('This draft changed in another tab. Reopen the page before saving.');
    const cached = source.pages.find(p => p.id === page.id);
    const base = old?.base ?? options.base ?? observed?.base ?? (cached && version(cached));
    if (!options.creating && !old && (!base || base.hash !== page.contentHash))
        throw Error('The prepared page is out of date. Reopen the page before saving.');
    const item: Draft = {
        page:{...page,hasUnpublishedChanges:true}, revision:crypto.randomUUID(), base,
        state:old?.state ?? (options.uncertain ? 'submitted' : options.creating ? 'new' : options.online ? 'sending' : 'pending'),
        reason:old?.reason ?? (options.uncertain ? 'Creation was interrupted. Check the server before making another copy.' : undefined),
    };
    if (options.online && item.state === 'pending') item.state = 'sending';
    if (old?.state === 'sending') throw Error('Check the previous save before editing this draft.');
    try { await store.putLocal(key,item); }
    catch (error) {
        // With no earlier draft, a local quota failure can still use the regular
        // caller-initiated save. Never go around a pre-existing draft or conflict.
        if (!old && options.online) throw new DraftStorageUnavailable('Cannot cache the local draft.');
        throw error;
    }
    seen.set(draftKey(store,page.id),{base,revision:item.revision});
    return item;
}

export async function recordOfflineDraft(page: Page, creating = false, uncertain = false, actor?: DraftIdentity): Promise<Draft> {
    const store = await currentBuilderStore();
    return lock(store, async () => {
        const source = await snapshot(store);
        if (actor && !same(source.account,actor)) throw Error('Reopen the original workspace before editing.');
        const item = await journal(store,page,source,{creating,uncertain});
        changes();
        return item;
    });
}

type SaveResult = { saved?: Page; cacheMiss?: boolean; review?: boolean };
export const pageRevision = version;

// A missing or unavailable optional store may fall back to the existing online
// API only before any write is sent. Never silently retry a server error.
export async function saveBuilderPage(page: Page, actor?: DraftIdentity, original?: Base): Promise<SaveResult> {
    const local = localPagesActive() || page.id.startsWith('local-');
    const direct = async (cacheMiss = false): Promise<SaveResult> => {
        if (local) throw Error('Unlock the prepared workspace to save offline changes.');
        const saved = await updatePage(page.id,page,page.contentHash,
            cacheMiss && actor && original?.hash && original.updatedAt ? {...actor,updatedAt:original.updatedAt} : undefined);
        return {saved,cacheMiss};
    };
    if (!hasWorkspaceOffline()) return direct();
    const store: BuilderStore | null = await openWorkspaceOffline().catch(()=>null);
    if (!store || !navigator.locks) return direct(true);
    return lock(store, async () => {
        const source = await store.getLocal<Snapshot>(cacheKey).catch(()=>undefined);
        if (!source) return direct(true);
        const { account, pages } = source;
        if (actor && !same(account,actor)) throw Error('Reopen the original workspace before editing.');
        const key = pendingKey + page.id;
        let item: Draft;
        try { item = await journal(store,page,source,{base:original,online:!local}); }
        catch (error) {
            if (!(error instanceof DraftStorageUnavailable)) throw error;
            const current = await probeBuilderSession();
            if (typeof current !== 'object' || !same(account,current) || await openWorkspaceOffline() !== store) throw error;
            const base = original ?? seen.get(draftKey(store,page.id))?.base;
            if (!base?.hash || !base.updatedAt) throw error;
            return {saved:await updatePage(page.id,page,base.hash,{...account,updatedAt:base.updatedAt}), cacheMiss:true};
        }
        if (item.state !== 'sending') {
            changes();
            return {review:item.state !== 'pending'};
        }
        const base = item.base;
        let saved: Page;
        try {
            const current = await probeBuilderSession();
            if (current === 'offline') {
                await store.putLocal(key,{...item,state:'pending'});
                changes();
                return {};
            }
            if (typeof current !== 'object' || !same(account,current) || await openWorkspaceOffline() !== store)
                throw Error('Sign in with the original workspace to save.');
            if (!base?.hash || !base.updatedAt) throw Error('The server page has no draft revision. Reload before saving.');
            saved = await updatePage(page.id,page,base.hash,{...account,updatedAt:base.updatedAt});
            if (!saved || saved.id !== page.id) throw Error('The server did not confirm this page.');
        } catch (error) {
            // Only a matching server read can acknowledge a lost response. HTTP
            // denials and conflicts must never become new background PUTs.
            if (!isConnectionFailure(error)) {
                await store.putLocal(key, conflict('Save was not confirmed. Review the server page before continuing.',item)).catch(()=>{});
            }
            changes();
            throw error;
        }
        try {
            if (await openWorkspaceOffline() !== store ||
                (await store.getLocal<Draft>(key))?.revision !== item.revision) return {saved,cacheMiss:true};
            const index = pages.findIndex(p=>p.id === page.id);
            if (index === -1) pages.push(saved);
            else pages[index] = saved;
            await store.putLocal(cacheKey,source);
            await store.removeLocal(key);
            seen.set(draftKey(store,page.id),{base:version(saved)});
            return {saved};
        } catch {
            // Server already committed. Keep the journal if the acknowledgement
            // could not be persisted. Reconciliation will never reissue this PUT.
            return {saved,cacheMiss:true};
        }
    });
}

type NewPage = Omit<Page,'id'|'createdAt'|'updatedAt'>;
export async function newOfflinePage(input: NewPage, uncertain = false, actor?: DraftIdentity) {
    const now = new Date().toISOString();
    const { page } = await recordOfflineDraft({ ...input, id: 'local-' + crypto.randomUUID(),
        isPublic:false, isHomepage: false, createdAt: now, updatedAt: now }, true, uncertain, actor);
    return page;
}

export async function createBuilderPage(input: NewPage, actor?: DraftIdentity) {
    if (localPagesActive()) return { page: await newOfflinePage(input,false,actor), local:true };
    const prepared = hasWorkspaceOffline();
    if (prepared) {
        const current = await probeBuilderSession();
        if (current === 'offline') return { page:await newOfflinePage(input,false,actor), local:true };
        if (typeof current !== 'object' || (actor && !same(actor,current))) throw Error('Verify the original workspace before creating pages.');
        actor = current;
    }
    try {
        return {page:await createPage(input,prepared ? actor : undefined), local:false};
    } catch (error) {
        if (!prepared || !isConnectionFailure(error)) throw error;
        return {page:await newOfflinePage(input,true,actor), local:true};
    }
}

async function verified(store: BuilderStore, expected?: RecoveryIdentity) {
    const current = await openWorkspaceOffline();
    if (!current?.verified || current.scope !== store.scope) throw Error('Reconnect with the original workspace to sync.');
    const { account } = await snapshot(store);
    const identity = await probeBuilderSession(expected);
    if (typeof identity === 'string' || !same(identity, account)) throw Error('Sign in with the original workspace to sync.');
    return account;
}

function conflict(reason: string, draft: Draft): Draft {
    return { ...draft, state: 'conflict', reason };
}

function editable(p: Page) {
    return { name:p.name, slug:p.slug, title:p.title, description:p.description, keywords:p.keywords, layoutData:p.layoutData };
}

export async function reviewableDrafts(store: BuilderStore) {
    return lock(store, async () => {
        const all = (await store.listLocal<Draft>(pendingKey)).map(row => row.value);
        return {
            remaining: all.filter(item => item.state !== 'sending' && item.state !== 'pending'),
            waiting: all.some(item => item.state === 'pending' || item.state === 'sending'),
        };
    });
}

export async function syncBuilderDrafts(store: BuilderStore, expected?: RecoveryIdentity) {
    return lock(store, async () => {
        const account = await verified(store,expected);
        const pages = await getPages(false, account);
        const byId = new Map(pages.map(page => [page.id, page]));
        const remaining: Draft[] = [];
        const completed: string[] = [];
        for (const {key,value} of await store.listLocal<Draft>(pendingKey)) {
            const { base, page } = value;
            if (!base || (value.state !== 'pending' && value.state !== 'sending')) { remaining.push(value); continue; }
            const live = byId.get(page.id);
            let problem: Draft | undefined;
            if (!live) problem = conflict('The page was removed or is no longer available.', value);
            else if (page.isPublic !== live.isPublic || page.isHomepage !== live.isHomepage)
                problem = conflict('Review visibility and homepage settings online.', value);
            else if (JSON.stringify(editable(live)) === JSON.stringify(editable(page))) {
                // A previous save may have succeeded just before the connection dropped.
                completed.push(key);
                continue;
            } else if (value.state === 'sending') {
                problem = conflict('A previous save was interrupted. Review the server page before continuing.',value);
            } else if (!base.hash || !base.updatedAt || live.contentHash !== base.hash ||
                live.updatedAt !== base.updatedAt || settings(live) !== base.settings) {
                problem = conflict('The server draft changed since your last download.', value);
            } else {
                try {
                    await store.putLocal(key,{...value,state:'sending'});
                    const saved = await updatePage(page.id, editable(page), base.hash, { ...account, updatedAt: base.updatedAt });
                    if (!saved || saved.id !== page.id) throw Error('The server did not confirm this page.');
                    byId.set(page.id, saved);
                    completed.push(key);
                } catch (error) {
                    if (!isAxiosError(error) || ![400,404,409,422].includes(error.response?.status ?? 0)) throw error;
                    problem = conflict('The server could not apply this draft. Review it before continuing.', value);
                }
            }
            if (problem) {
                await store.putLocal(key, problem);
                remaining.push(problem);
            }
        }
        // Commit the fresh snapshot first. A failed local write leaves recoverable drafts.
        await store.putLocal(cacheKey, { account, pages: Array.from(byId.values()) });
        for (const key of completed) {
            await store.removeLocal(key);
            seen.delete(draftKey(store, key.slice(pendingKey.length)));
        }
        return { remaining, synced: completed.length };
    });
}

export async function resolveDraft(store: BuilderStore, draft: Draft, action: 'discard' | 'copy', slug = '') {
    await lock(store, async () => {
        const account = await verified(store);
        const key = pendingKey + draft.page.id;
        const current = await store.getLocal<Draft>(key);
        if (current?.revision !== draft.revision) throw Error('Reopen the draft to review the newest local changes.');
        const pages = await getPages(false, account);
        if (action === 'copy') {
            if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw Error('Use a short URL with lowercase letters, numbers and hyphens.');
            if (pages.some(p => p.slug === slug)) throw Error('That address is already taken. Check the existing page before creating a copy.');
            if (current.state === 'submitted' && current.page.slug === slug) throw Error('Check the server before trying a different address.');
            // The existing create endpoint does not support idempotency. An ambiguous
            // transport failure must never automatically submit a second creation.
            await store.putLocal(key, { ...current, state:'submitted', page:{...current.page, slug},
                reason:'The creation request may have reached the server. Check Pages before trying another address.' });
            const created = await createPage({ ...editable(current.page), slug, isPublic:false, isHomepage:false }, account);
            pages.push(created);
        }
        await store.putLocal(cacheKey, { account, pages });
        await store.removeLocal(key);
        seen.delete(draftKey(store, draft.page.id));
        changes();
    });
}

// Publishing the server copy while a newer draft is pending would publish
// the wrong layout. Publishing is always an explicit, connected operation.
export async function assertPublicationReady(pageId: string) {
    if (localPagesActive() || pageId.startsWith('local-'))
        throw Error('Reconnect and sync this draft before publishing.');
    if (!hasWorkspaceOffline()) return;
    const store = await openWorkspaceOffline();
    if (!store?.verified || await lock(store, async () => !!await store.getLocal(pendingKey + pageId)))
        throw Error('Sync or review this device’s draft before publishing.');
}

export function localPagesActive() {
    return offlineBuilderActive() || (typeof navigator !== 'undefined' && navigator.onLine === false && hasWorkspaceOffline());
}
