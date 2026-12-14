import {createClient,type SupabaseClient} from '@supabase/supabase-js';

const bindings = new WeakMap<SupabaseClient,string>();
export function createAppUserClient(provider:{type:string;url:string;publicKey:string;binding:string}):SupabaseClient{
    const url=new URL(provider.url);
    if(provider.type!=='supabase'||url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!provider.publicKey||provider.publicKey.startsWith('sb_secret_')||!/^[a-f0-9]{64}$/.test(provider.binding))throw Error('Authentication unavailable');
    const client=createClient(provider.url,provider.publicKey,{auth:{storageKey:`frontbase-app-user:${provider.binding}`,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    bindings.set(client,provider.binding);
    return client;
}
/** Only revocation hints live here. The server authenticates the cookie and
 * derives every data scope. No bearer token or raw user id enters localStorage. */
const visitorIdentity = 'fb.offline.v1.visitorSession';
const visitorPrefix = 'fb.offline.v1.visitor/';
function sessionHint() {
    try { return localStorage.getItem(visitorIdentity); } catch { return undefined; }
}
function disconnectVisitors(next?: string) {
    try {
        if (next && localStorage.getItem(visitorIdentity) === next) return;
        const keys: string[] = [];
        for (let i=0; i<localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(visitorPrefix)) keys.push(key);
        }
        for (const key of keys) localStorage.removeItem(key);
        // Also invalidate a pending setup on another tab with no pointer yet.
        localStorage.setItem(visitorIdentity, next ?? 'signed-out-' + crypto.randomUUID());
    } catch { /* A storage restriction must not prevent logging out. */ }
    window.dispatchEvent(new Event('frontbase:app-user-changed'));
}
async function identityHint(client: SupabaseClient, user: string) {
    const provider = bindings.get(client);
    if (!provider || !user || !globalThis.crypto?.subtle) return;
    const bytes = new TextEncoder().encode(JSON.stringify([provider,user]));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
}

/** Same-origin server bridge, explicitly using the VISITOR token rather than console auth. */
let pending:Promise<void>=Promise.resolve();
let logoutGeneration=0;
async function sendAppUserSession(token:string|null, generation:number, logout:string|undefined, hint?: {client:SupabaseClient;user:string}):Promise<void>{
    // Never issue a delayed DELETE against a newer login in another tab.
    if (!token && (generation !== logoutGeneration || logout !== sessionHint())) return;
    const response=await fetch('/api/app-users/session/',{method:token?'POST':'DELETE',credentials:'same-origin',...(token?{headers:{Authorization:'Bearer '+token}}:{})});
    if(!response.ok) {
        if (token && [401,403,409,410].includes(response.status)) disconnectVisitors();
        throw Error('Your application login could not be confirmed. Please try again.');
    }
    if (!token && logout && sessionHint() === logout) {
        // Only an acknowledged sign-out may resume anonymous enrollment.
        try { localStorage.setItem(visitorIdentity, 'guest-' + crypto.randomUUID()); } catch { /* Keep it locked. */ }
    }
    if (token && generation===logoutGeneration) {
        const identity=hint ? await identityHint(hint.client,hint.user).catch(()=>undefined) : undefined;
        if (generation===logoutGeneration) disconnectVisitors(identity ?? 'verified-' + crypto.randomUUID());
    }
}
export function syncAppUserSession(token:string|null, hint?: {client:SupabaseClient;user:string}):Promise<void>{
    if (!token) {
        ++logoutGeneration;
        // A failed DELETE while offline must still lock visitor data immediately.
        disconnectVisitors();
    }
    const generation=logoutGeneration;
    const logout=token ? undefined : sessionHint();
    const send=()=>sendAppUserSession(token,generation,logout,hint);
    pending=pending.catch(()=>{}).then(()=>navigator.locks
        ? navigator.locks.request('frontbase-app-user-bridge',send) : send());
    return pending;
}
export function safeAppRedirect(value:unknown):string{
    if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//'))return '/';
    try{const decoded=decodeURIComponent(value);return /[\\\x00-\x1f]/.test(decoded)||decoded.startsWith('//')||/^\/(api|frontbase-admin|frontbase-setup)(\/|$)/i.test(new URL(value,'https://app.invalid').pathname)?'/':value;}catch{return '/';}
}
