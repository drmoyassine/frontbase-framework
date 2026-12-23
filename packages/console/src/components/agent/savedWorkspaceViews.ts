import { sanitizeViewPreferences, type GenerativeViewPreferences } from '@frontbase/ui-components';
import {currentWorkspaceOffline,type OfflineStore} from '../../../../frontagent/src/offline/client';

const prefix='agent-view:';
const surface='workspace';
export const viewsChanged='frontbase:saved-views-changed';
const channel='frontbase:refresh-saved-views';
type Snapshot={raw:string;binding?:never;prefs?:GenerativeViewPreferences};
type Metric={binding:'pages.total';raw?:never;prefs?:never};
type Definition=Snapshot|Metric;
type Identity={scope:string;agent:typeof surface;revision:string};
export type SavedView={title:string} & ((Definition & Identity)|(Snapshot & Partial<Record<keyof Identity,never>>));
export type ViewRow={key:string;value:SavedView};
export const viewName=(s:string)=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');

function validPrefsField(entry:Record<string,unknown>){
    if(!('prefs' in entry))return true;
    const raw=entry.prefs;
    const normalized=sanitizeViewPreferences(raw);
    if(!normalized || !raw || typeof raw!=='object' || Array.isArray(raw))return false;
    const rawKeys=Object.keys(raw).sort();
    const normKeys=Object.keys(normalized).sort();
    return rawKeys.length===normKeys.length && rawKeys.every((k,i)=>k===normKeys[i] &&
        (raw as Record<string,unknown>)[k]===(normalized as Record<string,unknown>)[k]);
}

export function validView(db:OfflineStore, entry:unknown):entry is SavedView {
    if(!entry || typeof entry!=='object')return false;
    const v=entry as Record<string,unknown>;
    if(typeof v.title!=='string'||!v.title.trim()||v.title.length>120)return false;
    const keys=Object.keys(v);
    const hasPrefs='prefs' in v;
    const snapshot=typeof v.raw==='string' && v.raw.length<=4096 && !('binding' in v);
    if(snapshot && !hasPrefs && keys.length===2)return true; // Existing snapshots are always inert.
    if(snapshot && hasPrefs && keys.length===3 && validPrefsField(v))return true;
    if(hasPrefs)return snapshot && keys.length===6 && !!db.scope && v.scope===db.scope && v.agent===surface &&
        typeof v.revision==='string' && !!v.revision && validPrefsField(v);
    return keys.length===5 && !!db.scope && v.scope===db.scope && v.agent===surface &&
        typeof v.revision==='string' && !!v.revision &&
        (snapshot || (v.binding==='pages.total' && !('raw' in v)));
}

// The original discovery cache also contains title-only records. They can
// identify a search result but cannot be opened as a binding.
export function searchableView(db:OfflineStore,v:unknown):v is {title:string}{
    return validView(db,v) || (!!v && typeof v==='object' && Object.keys(v).length===1 &&
        'title' in v && typeof v.title==='string');
}
export async function savedViews(db:OfflineStore):Promise<ViewRow[]>{
    const rows=await db.listLocal<unknown>(prefix);
    return rows.filter((row):row is ViewRow=>validView(db,row.value));
}

function same(db:OfflineStore,entry:unknown,expected:SavedView){
    return validView(db,entry) && entry.revision===expected.revision && entry.title===expected.title &&
        entry.raw===expected.raw && entry.binding===expected.binding &&
        JSON.stringify(entry.prefs??null)===JSON.stringify(expected.prefs??null);
}
export async function currentMetric(db:OfflineStore,key:string,title:string,revision:string){
    if(!key.startsWith(prefix)||currentWorkspaceOffline()!==db)return false;
    const item=await db.getLocal<unknown>(key);
    return currentWorkspaceOffline()===db && validView(db,item) && item.binding==='pages.total' &&
        item.title===title && item.revision===revision;
}

// Notifications carry no data or identifiers. Subscribers re-read their own store.
function notify(){
    window.dispatchEvent(new Event(viewsChanged));
    try{
        const bus=new BroadcastChannel(channel);
        bus.postMessage(null);
        bus.close();
    }catch{/* Same-tab notification still works without a cross-tab channel. */}
}
export function observeViews(change:()=>void){
    let bus:BroadcastChannel|undefined;
    try{bus=new BroadcastChannel(channel);bus.onmessage=change}catch{/* unavailable */}
    window.addEventListener(viewsChanged,change);
    return ()=>{bus?.close();window.removeEventListener(viewsChanged,change)};
}
type Change={create:Definition;title:string;prefs?:GenerativeViewPreferences|null}|{row:ViewRow;title:string|null;prefs?:GenerativeViewPreferences|null};
let pending=Promise.resolve();
export async function changeView(db:OfflineStore,change:Change){
    const guard=()=>{
        if(!db.scope || currentWorkspaceOffline()!==db)throw Error('Workspace changed. Reopen your saved views.');
    };
    guard();
    // Serialize duplicate checks and stale-write checks across tabs. The
    // lock covers the read, conflict decision and encrypted write.
    const save=async()=>{
        guard();
        const rows=await savedViews(db);
        guard();
        const row='row' in change?change.row:undefined;
        if(row && !same(db,rows.find(r=>r.key===row.key)?.value,row.value))
            throw Error('This view changed or was deleted. Reopen it before editing.');
        const title=change.title?.trim();
        if(change.title===null && row){
            await db.removeLocal(row.key);
        }else{
            if(!title || title.length>120)throw Error('Enter a title of up to 120 characters.');
            if(rows.some(r=>r.key!==row?.key && viewName(r.value.title)===viewName(title)))
                throw Error('Choose a different title. A saved view already uses this name.');
            const definition='create' in change?change.create:change.row.value;
            const isSnapshot='raw' in definition && typeof definition.raw==='string';
            const rawPrefs=change.prefs===undefined?definition.prefs:change.prefs??undefined;
            if(isSnapshot && change.prefs!=null && !sanitizeViewPreferences(change.prefs) && Object.keys(change.prefs).length>0)
                throw Error('Invalid view preferences.');
            const cleanPrefs=isSnapshot?sanitizeViewPreferences(rawPrefs):undefined;
            const base={...definition};
            delete base.prefs;
            const value={...base,...(cleanPrefs?{prefs:cleanPrefs}:{}),title,scope:db.scope,agent:surface,revision:crypto.randomUUID()};
            if(!validView(db,value))throw Error('Invalid saved view.');
            await db.putLocal(row?.key??prefix+crypto.randomUUID(),value);
        }
        guard();
        notify();
    };
    if(navigator.locks)return navigator.locks.request('fb-views:'+db.scope,save);
    // Non-shared fallback (e.g. an isolated document without Web Locks).
    const request=pending.then(save);
    pending=request.catch(()=>{});
    return request;
}
