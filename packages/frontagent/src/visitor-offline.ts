import { visitorMediaPath, type BrowserModel } from '@frontbase/agent/browser-models';
import type { OfflineStore } from './offline/client';
import type { VisitorProfile } from './visitor-profile';
import { ensureOfflineShell, prepareOfflineShell, preparePublicPage } from './offline/prepare';
import { ordinaryFields } from './offline/records';

export function visitorPreferenceKey(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Error('Invalid visitor profile.');
    return 'fb.offline.v1.disabled.visitor/' + id;
}
export function visitorSavingEnabled(id: string): boolean {
    try { return localStorage.getItem(visitorPreferenceKey(id)) !== '1'; }
    catch { return false; }
}
export function enableVisitorSaving(id: string) {
    localStorage.removeItem(visitorPreferenceKey(id));
}
export async function disconnectOfflineApp(id: string) {
    // Record the choice synchronously. Closing a database alone is not an
    // opt-out, as the next visitor action would otherwise enroll it again.
    localStorage.setItem(visitorPreferenceKey(id),'1');
    localStorage.removeItem('fb.offline.v1.visitor/' + id);
    const { clearVisitorOffline } = await import('./offline/client');
    if (!visitorSavingEnabled(id)) clearVisitorOffline(id);
}

/** Capture before any awaited imports, asset downloads or model preparation. */
export function visitorEnrollment(id: string) {
    const marker = 'fb.offline.v1.visitorSession';
    const pointer = 'fb.offline.v1.visitor/' + id;
    const identity = localStorage.getItem(marker);
    const before = localStorage.getItem(pointer);
    if (identity?.startsWith('signed-out-')) {
        throw Error('Sign-out could not be confirmed. Sign in again or finish signing out while online.');
    }
    return (allowFirstEnrollment = false) => {
        if (!visitorSavingEnabled(id)) throw Error('Saving is off on this device. Enable it to use offline data.');
        if (identity !== localStorage.getItem(marker) ||
            ((!allowFirstEnrollment || before !== null) && before !== localStorage.getItem(pointer)))
            throw Error('Device profile changed. Please prepare again.');
    };
}

// A guest cookie is shared by all profiles. Serialize first enrollment so
// concurrent collections, chats or tabs cannot receive different identities.
let prior: Promise<unknown> = Promise.resolve();
async function enroll<T>(run: () => Promise<T>) {
    if (navigator.locks) return await navigator.locks.request('frontbase-visitor-enrollment',run);
    const attempt = prior.then(run, run);
    prior = attempt.catch(() => {});
    return attempt;
}

const checkedPages = new Set<string>();
async function saveContainingPage(manual: boolean) {
    try {
        if (!navigator.onLine || localStorage.getItem('fb.offline.v1.public.disabled') === '1') return;
        const target = window.parent.location;
        if (!manual && window.parent.document.querySelector('meta[name="frontbase-offline"]')) return;
        if (target.search || target.hash || checkedPages.has(target.pathname)
            || /^\/(?:admin|frontbase-admin)(?:\/|$)/i.test(target.pathname)) return;
        checkedPages.add(target.pathname);
        await preparePublicPage(target.pathname,manual);
    } catch { /* The public page must qualify independently of the private store. */ }
}

export async function visitorStore(id: string, options: {manual?:boolean; page?:string; signal?:AbortSignal} = {}) {
    const verify = visitorEnrollment(id);
    verify();
    const {signal} = options;
    const shell = options.manual ? prepareOfflineShell : ensureOfflineShell;
    await shell({surface:'visitor',assets:[]});
    if (options.page) await preparePublicPage(options.page);
    else await saveContainingPage(!!options.manual);
    const {openVisitorOffline,prepareVisitorOffline,clearVisitorOffline} = await import('./offline/client');
    return enroll(async () => {
        signal?.throwIfAborted();
        verify(true);
        const stable = visitorEnrollment(id);
        const current = await openVisitorOffline(id);
        // A refused existing scope cannot silently become a guest enrollment.
        stable();
        signal?.throwIfAborted();
        const store = current ?? await prepareVisitorOffline(id,signal);
        if (!visitorSavingEnabled(id)) clearVisitorOffline(id);
        stable(true);
        signal?.throwIfAborted();
        return store;
    });
}

export async function prepareVisitor(id: string, endpoint: URL, profile: VisitorProfile, model: BrowserModel,
    progress: (message: string) => void, signal: AbortSignal, manual = true) {
    progress('Preparing offline files…');
    const store = await visitorStore(id, {manual,signal});
    if (profile.runtime === 'docker') return store;
    await store.putLocal('published:' + endpoint.href, profile);
    // On first Send, inference already streams the model into the OPFS cache.
    // Explicit prefetch is the only path that downloads before generation.
    if (!manual) return store;
    // Manual installation checks every published asset before claiming readiness.
    // First-send and profiles without the clock grant still skip router prefetch.
    if(profile.clock){
        const {prepareVisitorRouter}=await import('./visitor-tools');
        await prepareVisitorRouter(signal,progress,profile.localMedia?id:undefined);
        signal.throwIfAborted();
    }
    const { ModelManager } = await import('../../console/wllama/index.mjs');
    const manager = new ModelManager({allowOffline:true, ...await (await import('../../console/src/components/agent/modelStorage')).modelStorage()});
    const url = profile.localMedia ? location.origin + visitorMediaPath(id, model) : model.upstreamUrl;
    const loaded = await manager.getModelOrDownload({url}, {
        connections:1, signal,
        progressCallback: ({loaded,total}) => {
            if (total) progress('Downloading model ' + Math.floor(100 * loaded / total) + '%');
        },
    });
    if (loaded.size !== model.bytes) throw Error('Model download incomplete.');
    signal.throwIfAborted();
    return store;
}

type Pair = {time:number; question:string; answer:string; status?:'pending'|'answered'; runtime?:VisitorProfile['runtime']};
export async function previousTurns(store: OfflineStore, runtime:VisitorProfile['runtime']='browser'): Promise<Pair[]> {
    const turns = await store.list<Pair>('conversation');
    // Legacy local conversations must never be replayed to a new hosted model.
    return turns.filter(({key,value}) => key.startsWith('turn:') && Number.isSafeInteger(value?.time)
        && (value.runtime ?? 'browser') === runtime
        && (value.status===undefined||value.status==='answered')
        && typeof value?.question === 'string' && typeof value?.answer === 'string' && !!value.answer.trim())
        .map(row => row.value).sort((a,b) => a.time-b.time).slice(-15);
}
export async function saveTurn(store: OfflineStore, question: string, answer: string, runtime:VisitorProfile['runtime']='browser',
    turn={id:crypto.randomUUID() as string,time:Date.now()}) {
    // One scoped record across both checkpoints and sync retries. An unfinished
    // question remains recoverable but cannot become model history.
    await store.put('conversation', 'turn:' + turn.id, {time:turn.time,question,answer,runtime,
        status:answer.trim()?'answered':'pending'});
}

/** Queue only explicit, caller-selected ordinary fields. This is a submission
 * inbox record, never executable workflow or arbitrary HTTP replay. */
export async function queueOfflineSubmission(profileId: string, formId: string,
    fields: Record<string,string>, submissionId: string = crypto.randomUUID()): Promise<string> {
    submissionKey(formId,submissionId);
    const ordered = ordinaryFields(fields);
    return enqueueSubmission(await visitorStore(profileId),formId,ordered,submissionId);
}

export function submissionKey(formId:string,submissionId:string) {
    if (![formId,submissionId].every(id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)))
        throw Error('Invalid form identifier or fields.');
    return 'form:' + formId + ':' + submissionId;
}

export async function enqueueSubmission(store:OfflineStore,formId:string,fields:Record<string,string>,submissionId:string) {
    const key = submissionKey(formId,submissionId);
    if (await store.insertSubmission(key,{formId,submissionId,fields,time:Date.now()})) return submissionId;
    const existing = await store.get<{fields:Record<string,string>}>('submission',key);
    const entries = Object.entries(fields);
    if (!existing?.fields || Object.keys(existing.fields).length !== entries.length
        || entries.some(([name,value]) => existing.fields[name] !== value)
        || await store.submissionStatus(key) === 'conflict') throw Error('Submission ID already in use.');
    return submissionId;
}
