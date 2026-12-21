import type { NoteVectorBatch } from '@frontbase/agent/browser-models';
import { openDatabase } from './database';
import { OfflineStore, type Page, type Change, type Codec } from './store';
export { OfflineStore };
export type { OfflineKind } from './store';

const encode = new TextEncoder();
const hex = (bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
function fromHex(s:string) {
    if(!s || s.length%2 || /[^0-9a-f]/.test(s))throw Error('Invalid offline device data.');
    return new Uint8Array(s.match(/../g)!.map(n=>parseInt(n,16)));
}
const validScope=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const keyFor=(surface:string)=>'fb.offline.v1.'+surface;
const workspace='workspace';
const disabledKey='fb.offline.v1.workspace.disabled';
let workspaceGeneration=0;
export const workspaceOfflineEnabled=()=>{
    try{return localStorage.getItem(disabledKey)!=='1'}catch{return false}
};
export const hasOfflinePassphrase=()=>!!pointer(workspace)?.wrapped;
export const workspaceDenied='frontbase:workspace-denied';
export const workspaceChange='frontbase:workspace-offline-changed';
function notifyWorkspace(){window.dispatchEvent(new Event(workspaceChange))}
const visitorIdentity='fb.offline.v1.visitorSession';
const visitor=(id:string)=>{
    if(!/^[a-f0-9-]{36}$/i.test(id))throw Error('Invalid public agent id.');
    return 'visitor/'+id;
};
interface Pointer { scope:string; salt?:string; wrapped?:string }
function pointer(surface:string):Pointer|undefined{
    try {
        const p=JSON.parse(localStorage.getItem(keyFor(surface))??'null');
        if(validScope(p?.scope))return p;
    }catch{/* Storage is optional until this device is prepared. */}
}
function binary(bytes:Uint8Array) {
    let data='';
    for(let i=0;i<bytes.length;i+=16384)data+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(data);
}
export function encryptedCodec(key:CryptoKey):Codec {
    return {
        async seal(context,value){
            const iv=crypto.getRandomValues(new Uint8Array(12));
            const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode.encode(context)},key,encode.encode(JSON.stringify(value)));
            return hex(iv)+binary(new Uint8Array(cipher));
        },
        async unseal(context,value){
            const iv=fromHex(value.slice(0,24));
            const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encode.encode(context)},key,
                Uint8Array.from(atob(value.slice(24)), c=>c.charCodeAt(0)));
            return JSON.parse(new TextDecoder().decode(plain));
        }
    };
}
async function wrappingKey(secret:string,salt:string){
    const raw=await crypto.subtle.importKey('raw',encode.encode(secret),'PBKDF2',false,['deriveKey']);
    return encryptedCodec(await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:fromHex(salt),iterations:600000},
        raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt']));
}

type Instance={store:OfflineStore; stop:()=>void};
const live=new Map<string,Instance>();
const opening=new Map<string,Promise<OfflineStore|null>>();
function close(surface:string){
    const inst=live.get(surface);
    if(inst){live.delete(surface);inst.stop();inst.store.close()}
    opening.delete(surface);
    if(inst && surface.startsWith('visitor/')) {
        // localStorage does not send a storage event to the tab that wrote it.
        window.dispatchEvent(new CustomEvent('frontbase:visitor-invalidated',{detail:surface}));
    }
}
function forget(surface:string){
    if(surface===workspace)workspaceGeneration++;
    close(surface);
    try {localStorage.removeItem(keyFor(surface))} catch {/* Device storage denied. */}
    if(surface===workspace)notifyWorkspace();
}
export function setWorkspaceOfflineEnabled(enabled:boolean){
    if(!enabled){
        localStorage.setItem(disabledKey,'1');
        forget(workspace);
    }else{
        localStorage.removeItem(disabledKey);
        notifyWorkspace();
    }
}
class Denied extends Error{}
async function exchange(surface:string,scope?:string,changes:Change[]=[],cursor?:string,noteVectors?:NoteVectorBatch):Promise<Page>{
    const res=await fetch('/api/offline/'+surface,{
        method:'POST',credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',
        headers:{'content-type':'application/json'},signal:AbortSignal.timeout(12000),
        body:JSON.stringify({scope,changes,cursor:cursor||undefined,noteVectors}),
    });
    if(!res.ok){
        if([401,403,404,409,410].includes(res.status))throw new Denied('Offline identity or permission changed. Sign in again.');
        throw Error('Sync unavailable (HTTP '+res.status+').');
    }
    const page:Page=await res.json();
    if(!validScope(page.scope) || (scope&&page.scope!==scope))throw new Denied('This device belongs to a different account.');
    return page;
}
async function connect(surface:string,p:Pointer,storageKey:string|undefined,verified:boolean){
    const current=live.get(surface)?.store;
    if(current?.scope===p.scope) return current;
    if(current)close(surface);
    if(surface===workspace && !validScope(storageKey))throw Error('Offline storage key unavailable.');
    const codec:Codec=storageKey?encryptedCodec(await crypto.subtle.importKey('raw',fromHex(storageKey),'AES-GCM',false,['encrypt','decrypt'])):
        {async seal(_,v){return JSON.stringify(v)},async unseal(_,v){return JSON.parse(v)}};
    const db=await openDatabase(p.scope);
    const store=new OfflineStore(p.scope,db,codec,async(changes,cursor,vectors)=>{
        try{
            if(pointer(surface)?.scope!==p.scope)throw new Denied('Device profile changed.');
            const page=await exchange(surface,p.scope,changes,cursor,vectors);
            if(pointer(surface)?.scope!==p.scope || live.get(surface)?.store!==store)throw new Denied('Device profile changed.');
            return page;
        } catch(err){
            if(err instanceof Denied && live.get(surface)?.store===store){
                // A stale response must not remove another tab's new enrollment.
                if(pointer(surface)?.scope===p.scope)forget(surface);
                else close(surface);
                if(surface===workspace)window.dispatchEvent(new Event(workspaceDenied));
            }
            throw err;
        }
    },()=>window.dispatchEvent(new Event('frontbase:offline-sync')),surface===workspace);
    store.verified=verified;
    const sync=()=>void store.sync().catch(()=>{});
    const isVisitor=surface.startsWith('visitor/');
    const changed=(event:StorageEvent)=>{
        if(!event.key || event.key===keyFor(surface) || (isVisitor && event.key===visitorIdentity)) {
            if(event.key===keyFor(surface) && pointer(surface)?.scope===p.scope)return;
            close(surface);
            if(surface===workspace)notifyWorkspace();
        }
    };
    const signedOut=()=>close(surface);
    if(isVisitor)window.addEventListener('frontbase:app-user-changed',signedOut);
    const timer=setInterval(()=>{if(!document.hidden)sync()},60000);
    window.addEventListener('online',sync);
    window.addEventListener('storage',changed);
    const stop=()=>{
        clearInterval(timer);window.removeEventListener('online',sync);window.removeEventListener('storage',changed);
        if(isVisitor)window.removeEventListener('frontbase:app-user-changed',signedOut);
    };
    if(pointer(surface)?.scope!==p.scope){stop();store.close();throw new Denied('Device profile changed.')}
    live.set(surface,{store,stop});
    return store;
}

async function prepare(surface:string,passphrase?:string,signal?:AbortSignal){
    const isVisitor=surface.startsWith('visitor/');
    const generation=workspaceGeneration;
    const original=pointer(surface);
    const previous=isVisitor?original?.scope:undefined;
    const identity=isVisitor?localStorage.getItem(visitorIdentity):null;
    // The origin may still have an HttpOnly session after an offline logout.
    // Replaying a stale DELETE here could instead sign out a newer account.
    if(identity?.startsWith('signed-out-'))throw new Denied('Sign-out could not be confirmed. Sign in again or finish signing out while online.');
    signal?.throwIfAborted();
    let page:Page;
    try{page=await exchange(surface)}
    catch(error){
        if(isVisitor && error instanceof Denied && previous && previous===pointer(surface)?.scope)forget(surface);
        throw error;
    }
    signal?.throwIfAborted();
    if(isVisitor) {
        if(localStorage.getItem('fb.offline.v1.disabled.'+surface)==='1')throw new Denied('Saving is off on this device.');
        if(identity!==localStorage.getItem(visitorIdentity)||previous!==pointer(surface)?.scope)throw new Denied('Device profile changed.');
        if(previous && previous!==page.scope){
            forget(surface);
            throw new Denied('Your account changed. Prepare this device again.');
        }
    }
    let p:Pointer={scope:page.scope};
    if(surface===workspace){
        if(!validScope(page.storageKey)||!workspaceOfflineEnabled())throw Error('Offline access requires an active workspace.');
        if(original && original.scope!==page.scope)throw new Denied('Workspace changed. Reopen this workspace.');
        // The default session has no persistent decryption key. Retain a previously wrapped key on refresh.
        if(passphrase!==undefined){
            if(passphrase.length<10)throw Error('Choose an offline passphrase of at least 10 characters.');
            p.salt=hex(crypto.getRandomValues(new Uint8Array(16)));
            p.wrapped=await (await wrappingKey(passphrase,p.salt)).seal(p.scope,page.storageKey);
        } else if(original)p=original;
        signal?.throwIfAborted();
        if(generation!==workspaceGeneration || !workspaceOfflineEnabled() ||
            JSON.stringify(pointer(surface))!==JSON.stringify(original))throw new Denied('Workspace changed while preparing.');
    }
    localStorage.setItem(keyFor(surface),JSON.stringify(p));
    // A chat may mount while the first database worker is still loading.
    // Share the in-flight connection with it instead of opening a second worker.
    const attempt=connect(surface,p,page.storageKey,true).finally(()=>{
        if(opening.get(surface)===attempt)opening.delete(surface);
    });
    opening.set(surface,attempt);
    const store=await attempt;
    await store.sync();
    if(surface===workspace)notifyWorkspace();
    return store;
}

async function resume(surface:string) {
    const p=pointer(surface);
    if(!p)return null;
    let page:Page|undefined;
    try{page=await exchange(surface,p.scope)}
    catch(e){
        if(e instanceof Denied){if(pointer(surface)?.scope===p.scope)forget(surface);return null}
        if(surface===workspace || !(e instanceof TypeError || (e instanceof DOMException && e.name==='TimeoutError')))return null;
    }
    const store=await connect(surface,p,page?.storageKey,!!page);
    if(page)await store.sync().catch(()=>{});
    return live.get(surface)?.store??null;
}
function open(surface:string):Promise<OfflineStore|null> {
    const active=live.get(surface);
    if(active){
        if(pointer(surface)?.scope!==active.store.scope){
            close(surface);
            return Promise.resolve(null);
        }
        return Promise.resolve(active.store);
    }
    if(!pointer(surface))return Promise.resolve(null);
    if(surface.startsWith('visitor/') && localStorage.getItem(visitorIdentity)?.startsWith('signed-out-')){
        forget(surface);
        return Promise.resolve(null);
    }
    const pending=opening.get(surface);
    if(pending)return pending;
    const attempt=resume(surface).finally(()=>{if(opening.get(surface)===attempt)opening.delete(surface)});
    opening.set(surface,attempt);
    return attempt;
}
async function workspaceEnrollment(passphrase?:string,signal?:AbortSignal){
    const start=workspaceGeneration;
    const run=async()=>{
        signal?.throwIfAborted();
        if(start!==workspaceGeneration||!workspaceOfflineEnabled())throw new Denied('Workspace offline access disabled.');
        if(passphrase===undefined && pointer(workspace)){
            const store=await open(workspace);
            if (!store)throw new Denied('Session unavailable. Reconnect to the original workspace.');
            if(!store.verified)await store.sync();
            return store;
        }
        return prepare(workspace,passphrase,signal);
    };
    return await navigator.locks.request('frontbase:workspace-enrollment',run);
}
export const ensureWorkspaceOffline=(signal?:AbortSignal)=>workspaceEnrollment(undefined,signal);
export const prepareWorkspaceOffline=(passphrase:string,signal?:AbortSignal)=>workspaceEnrollment(passphrase,signal);
export const prepareVisitorOffline=(id:string,signal?:AbortSignal)=>prepare(visitor(id),undefined,signal);
export const currentWorkspaceOffline=()=>live.get(workspace)?.store;
export const openWorkspaceOffline=()=>open(workspace);
export const openVisitorOffline=(id:string)=>open(visitor(id));
export const hasWorkspaceOffline=()=>!!pointer(workspace);
export const clearWorkspaceOffline=()=>forget(workspace);
export const clearVisitorOffline=(id:string)=>forget(visitor(id));
export async function unlockWorkspaceOffline(passphrase:string){
    const p=pointer(workspace);
    if(!p?.salt||!p.wrapped)throw Error('Prepare this device while online first.');
    let secret:unknown;
    try{secret=await(await wrappingKey(passphrase,p.salt)).unseal(p.scope,p.wrapped)}
    catch{throw Error('Incorrect offline passphrase or damaged device data.')}
    if(!validScope(secret))throw Error('Invalid local key.');
    return connect(workspace,p,secret,false);
}
