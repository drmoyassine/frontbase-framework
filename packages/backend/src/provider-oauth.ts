/** Server-only provider connection protocol shared by setup and installed hosts. */
import { Hono } from 'hono';
import { timingSafeEqual } from '@frontbase/edge-infra';
export type OAuthProvider = 'cloudflare' | 'vercel' | 'supabase' | 'upstash' | 'kaggle';
export interface ProviderOAuthClient {
    provider: OAuthProvider; clientId: string; clientSecret?: string; ownerUsername?: string; integrationSlug?:string; integrationTeamSlug?:string;
    /** Exact registered callback; derived from the trusted host origin, never request headers. */
    redirectUri: string; scopes: string[];
}
export interface OAuthActor { tenant: string; subject: string; }
export interface OAuthPending extends OAuthActor {
    dashboard?:string;
    provider: OAuthProvider; verifier: string; expires: number; returnPath: string; accountId?: string;
}
export interface OAuthAuthorization {
    provider: OAuthProvider; accessToken: string; refreshToken?: string; expiresAt?: number;
    /** Server-probed optional capabilities; never accepted from a wizard snapshot. */
    management?: {email:string;apiKey:string};
    capabilities?: Array<'vectorize'>;
    scopes: string[]; accounts: Array<{id:string;name:string}>;
}
export interface ProviderOAuthStore {
    connections(actor:OAuthActor):Promise<Array<{id:string;provider:OAuthProvider;label:string;accountId:string;reconnectRequired:boolean;capabilities?:Array<'vectorize'>}>>;
    put(id: string, pending: OAuthPending): Promise<void>;
    /** Atomic one-use claim; include actor/provider/expiry in the storage predicate. */
    consume(id: string, actor: OAuthActor, provider: OAuthProvider, now: number): Promise<OAuthPending | null>;
    save(actor: OAuthActor, authorization: OAuthAuthorization, accountId?: string): Promise<string>;
}
export interface ProviderOAuthDeps {
    routes?:import('./dashboard-origins.js').DashboardRoutes;
    origin: string; clients: Partial<Record<OAuthProvider,ProviderOAuthClient>>;
    authorize(request: Request): Promise<OAuthActor | null>;
    store: ProviderOAuthStore; fetch: typeof fetch; now?: ()=>number;
}
const providers: OAuthProvider[] = ['cloudflare','vercel','supabase','upstash','kaggle'];
const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random=()=>encode(crypto.getRandomValues(new Uint8Array(32)));
const digest=async(raw:string)=>encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))));
const same=(a:string,b:string)=>timingSafeEqual(new TextEncoder().encode(a),new TextEncoder().encode(b));
export const endpoints={kaggle:{authorize:"https://www.kaggle.com/api/v1/oauth2/authorize",token:"https://www.kaggle.com/api/v1/oauth2/token"},upstash:{authorize:'https://auth.upstash.com/authorize',token:'https://auth.upstash.com/oauth/token'},cloudflare:{authorize:'https://dash.cloudflare.com/oauth2/auth',token:'https://dash.cloudflare.com/oauth2/token'},vercel:{authorize:'https://vercel.com/integrations/',token:'https://api.vercel.com/v2/oauth/access_token'},supabase:{authorize:'https://api.supabase.com/v1/oauth/authorize',token:'https://api.supabase.com/v1/oauth/token'}};
const base='/api/provider-oauth';
const safePath=(value:unknown):value is string=>typeof value==='string'&&value.startsWith('/')&&!value.startsWith('//')&&!/[\\\r\n#]/.test(value)&&new URL(value,'https://frontbase.invalid').origin==='https://frontbase.invalid';
/** Body and provider responses are bounded; provider errors/tokens never enter responses or logs. */
export async function json(response:Response,limit=65536):Promise<any>{
    const reader=response.body?.getReader();if(!reader)throw Error('oauth_refused');let length=0,text='';const decoder=new TextDecoder();
    try{for(;;){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>limit)throw Error('oauth_refused');text+=decoder.decode(part.value,{stream:true});}}finally{await reader.cancel().catch(()=>{});}
    if(!response.ok)throw Error('oauth_refused');return JSON.parse(text+decoder.decode());
}
function validClient(client:ProviderOAuthClient,origin:string){
    if(!providers.includes(client.provider)||!client.clientId||client.clientId.length>256||client.redirectUri!==origin+base+'/'+client.provider+'/callback'||!Array.isArray(client.scopes)||client.scopes.some(s=>!s||/\s/.test(s)))throw Error('invalid_oauth_configuration');
    if(client.provider==='kaggle' && (!/^org:[a-z0-9_-]+$/i.test(client.clientId) || !client.clientSecret || !/^[\w-]+$/.test(client.ownerUsername ?? "") || client.scopes.join(" ") !== "models.get:* kernels.get:* kernels.update:*"))throw Error("invalid_oauth_configuration");
    // Vercel deployment permissions use an Integration, not an OIDC identity token.
    if(client.provider==='vercel'&&(!client.clientSecret||!client.integrationSlug||!/^[a-z0-9-]{1,100}$/.test(client.integrationSlug)))throw Error('invalid_oauth_configuration');
    if(client.integrationTeamSlug!==undefined&&(client.provider!=='vercel'||!/^[a-z0-9-]{1,100}$/.test(client.integrationTeamSlug)))throw Error('invalid_oauth_configuration');
}
/** Static callback code. No provider text, ticket, state or return URL is shown on failure. */
export function oauthCallbackScript(ticketMode:boolean, messages:Record<string,string>={}, fallback='The provider connection could not be confirmed. Check the account before trying again.', installed=false){
    const errors={
        oauth_already_connected:'Cloudflare is already connected. Select the saved connection and choose Reconnect account.',
        oauth_account_mismatch:'The account did not match the saved connection. Choose the original account.',
        oauth_account_changed:'The saved credentials changed during authorization. Refresh the account before reconnecting.',
        oauth_account_removed:'This connection was removed. Refresh Connected Accounts.',
        oauth_add_pending:'Another connection is being saved. Refresh Connected Accounts.',
        oauth_operator_required:'Sign in to Frontbase again in this browser.',
        oauth_unconfigured:'This provider is not configured. Ask the operator to check the OAuth client.',
        ...messages,
    };
    return `const u=new URL(location.href),p=u.pathname.split('/').at(-2),args=u.searchParams;
history.replaceState(null,'',u.pathname);
const messages=${JSON.stringify(errors)},fallback=${JSON.stringify(fallback)};
const expired='This authorization expired or the browser session changed. Start again in the same tab and finish within 10 minutes.';
function fail(message){
 const el=document.getElementById('status');
 el.textContent=message;
 const help=document.createElement('p');
 help.textContent='Return to the original setup or Connected Accounts and start a fresh connection. Refreshing this page cannot retry the request.';
 el.after(help);
 if(${installed}){
  const link=document.createElement('a');
  link.href='/frontbase-admin/settings?tab=accounts';
  link.textContent='Return to Connected Accounts';
  help.after(link);
 }
}
async function finish(){
 if(args.has('error'))return fail(args.get('error')==='access_denied'?'Authorization was declined.':fallback);
 const body=${ticketMode?"{ticket:args.get('ticket')}":"{code:args.get('code'),state:args.get('state')}"};
 if(!Object.values(body).every(Boolean))return fail('The authorization details are missing or already used.');
 const res=await fetch('/api/provider-oauth/'+p+'/${ticketMode?'relay-finish':'finish'}',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const v=await res.json().catch(()=>null);
 if(!res.ok){
  if(typeof v?.error==='string'&&Object.hasOwn(messages,v.error))return fail(messages[v.error]);
  if(res.status===403||v?.error==='relay_refused'||v?.error==='oauth_session_expired')return fail(expired);
  return fail(fallback);
 }
 if(typeof v?.returnPath!=='string'||!v.returnPath.startsWith('/')||new URL(v.returnPath,location.origin).origin!==location.origin)return fail(fallback);
 location.replace(v.returnPath);
}
finish().catch(()=>fail('The connection was interrupted. Check your network and the saved account before retrying.'));`;
}
export function createProviderOAuth(deps:ProviderOAuthDeps){
    const origin=new URL(deps.origin),now=deps.now??Date.now;
    if(origin.origin!==deps.origin||(origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname))))throw Error('invalid_oauth_origin');
    for(const [provider,client] of Object.entries(deps.clients)){if(client?.provider!==provider)throw Error('invalid_oauth_configuration');validClient(client,deps.origin);}
    const app=new Hono();
    // Like the relay client, this app is mounted at root. Scope provider
    // origin and CSP checks to its own endpoints, including the callbacks.
    app.use(base+'/*',async(c,next)=>{c.header('Cache-Control','no-store');c.header('Referrer-Policy','no-referrer');c.header('X-Content-Type-Options','nosniff');c.header('X-Frame-Options','DENY');c.header('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");const caller=new URL(c.req.url).origin;if(caller!==deps.origin&&!deps.routes?.admitted(caller))return c.json({error:'oauth_refused'},403);return next();});
    // Returning through a same-origin POST restores Strict session cookies. Only an authorization
    // code visits the browser; access/refresh tokens are exchanged and persisted server-side.
    app.get(base+'/callback.js',c=>c.body(oauthCallbackScript(false),200,{'content-type':'text/javascript; charset=utf-8'}));
    app.get(base+'/:provider/callback',c=>{
        if(!providers.includes(c.req.param('provider') as OAuthProvider)||c.req.url.length>8192)return c.text('Connection unavailable',404);
        return c.html('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect provider</title></head><body><p id="status" role="status">Completing your connection…</p><script src="/api/provider-oauth/callback.js"></script></body></html>');
    });
    app.use(base+'/*',async(c,next)=>{
        const actor=await deps.authorize(c.req.raw);if(!actor?.tenant||!actor.subject)return c.json({error:'oauth_operator_required'},403);
        if(c.req.method==='POST'&&(c.req.header('origin')!==new URL(c.req.url).origin||c.req.header('content-type')?.split(';')[0]!=='application/json'))return c.json({error:'oauth_refused'},403);
        return next();
    });
    app.get(base+'/status',async c=>{const actor=await deps.authorize(c.req.raw);if(!actor)throw Error('oauth_refused');return c.json({providers:providers.map(provider=>({provider,available:!!deps.clients[provider]})),connections:await deps.store.connections(actor)});});
    app.post(base+'/:provider/start',async c=>{
        const provider=c.req.param('provider') as OAuthProvider,client=deps.clients[provider];if(!providers.includes(provider)||!client)return c.json({error:'oauth_unconfigured'},409);
        const input=await json(new Response(c.req.raw.body));if(!safePath(input.returnPath)||Object.keys(input).some(k=>!['returnPath','accountId'].includes(k))||(input.accountId!==undefined&&(typeof input.accountId!=='string'||input.accountId.length>256)))return c.json({error:'oauth_refused'},400);
        const actor=await deps.authorize(c.req.raw);if(!actor)throw Error('oauth_refused');
        const state=random(),verifier=random(),expires=now()+600000;
        const dashboard=new URL(c.req.url).origin;
        await deps.routes?.remember(actor.tenant,dashboard,base+'/'+provider+'/callback',state);
        await deps.store.put(await digest(state),{...actor,provider,verifier,expires,...(dashboard!==deps.origin&&{dashboard}),returnPath:input.returnPath,accountId:input.accountId});
        const cookie=(origin.protocol==='https:'?'__Host-':'')+'fb_oauth_'+provider;
        c.header('Set-Cookie',cookie+'='+state+'; Path=/; HttpOnly; '+(origin.protocol==='https:'?'Secure; ':'')+'SameSite=Lax; Max-Age=600');
        const url=new URL(provider!=='vercel'?endpoints[provider].authorize:client.integrationTeamSlug?'https://vercel.com/'+client.integrationTeamSlug+'/~/integrations/'+client.integrationSlug:endpoints.vercel.authorize+client.integrationSlug+'/new');
        if(provider==='upstash')url.searchParams.set('audience','upstash-api');
        url.searchParams.set('state',state);url.searchParams.set('redirect_uri',client.redirectUri);
        if(provider!=='vercel'){url.searchParams.set('client_id',client.clientId);url.searchParams.set('response_type','code');/* Supabase scopes are fixed at app registration; the authorize-time scope parameter is deprecated there. */if(client.scopes.length)url.searchParams.set('scope',client.scopes.join(' '));if(provider==='kaggle')url.searchParams.set('response_mode','query');
            else {url.searchParams.set('code_challenge',await digest(verifier));url.searchParams.set('code_challenge_method','S256');}}
        return c.json({url:url.href});
    });
    app.post(base+'/:provider/finish',async c=>{
        const provider=c.req.param('provider') as OAuthProvider,client=deps.clients[provider];if(!providers.includes(provider)||!client)return c.json({error:'oauth_unconfigured'},409);
        const input=await json(new Response(c.req.raw.body));if(Object.keys(input).sort().join(',')!=='code,state'||typeof input.state!=='string'||!/^[\w-]{43}$/.test(input.state)||typeof input.code!=='string'||!input.code||input.code.length>4096)return c.json({error:'oauth_refused'},400);
        const cookie=(origin.protocol==='https:'?'__Host-':'')+'fb_oauth_'+provider;
        const values=(c.req.header('cookie')??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookie+'='));
        if(values.length!==1||!same(values[0]!.slice(cookie.length+1),input.state))return c.json({error:'oauth_refused'},403);
        const actor=await deps.authorize(c.req.raw);if(!actor)throw Error('oauth_refused');
        const pending=await deps.store.consume(await digest(input.state),actor,provider,now());if(!pending||(pending.dashboard??deps.origin)!==new URL(c.req.url).origin)return c.json({error:'oauth_refused'},403);
        c.header('Set-Cookie',cookie+'=; Path=/; HttpOnly; '+(origin.protocol==='https:'?'Secure; ':'')+'SameSite=Lax; Max-Age=0');
        const params=new URLSearchParams({grant_type:'authorization_code',code:input.code,client_id:client.clientId,redirect_uri:client.redirectUri});
        if(provider!=='vercel' && provider!=='kaggle')params.set('code_verifier',pending.verifier);
        const exchangeHeaders = new Headers({'content-type':'application/x-www-form-urlencoded'});
        if(provider==='kaggle')exchangeHeaders.set('authorization','Basic '+btoa(client.ownerUsername+':'+client.clientSecret));
        else if(client.clientSecret)params.set('client_secret',client.clientSecret);
        const token=await json(await deps.fetch(endpoints[provider].token,{method:'POST',headers:exchangeHeaders,body:params.toString(),redirect:'manual',signal:AbortSignal.timeout(20000)}));
        if(typeof token.access_token!=='string'||!token.access_token||token.access_token.length>16384||(token.token_type&&token.token_type.toLowerCase()!=='bearer'))throw Error('oauth_refused');
        const headers={authorization:'Bearer '+token.access_token};let management:OAuthAuthorization['management'];let accounts:Array<{id:string;name:string}>;
        if(provider==='kaggle'){
            const identity = await json(await deps.fetch('https://www.kaggle.com/api/v1/oauth2/introspect',{
                method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:token.access_token}),
                redirect:'manual',signal:AbortSignal.timeout(15000)
            }));
            if(identity.active!==true || typeof identity.username!=='string' || !/^[\w-]{1,100}$/.test(identity.username)
                || !Number.isFinite(token.expires_in) || token.expires_in<=0 || typeof token.refresh_token!=='string'
                || !token.refresh_token || token.refresh_token.length>16384)throw Error('oauth_refused');
            accounts=[{id:identity.username,name:identity.username}];
        }else if(provider==='cloudflare'){
            const result=await json(await deps.fetch('https://api.cloudflare.com/client/v4/accounts?per_page=50',{headers,redirect:'manual',signal:AbortSignal.timeout(15000)}));
            if(result.success!==true||!Array.isArray(result.result))throw Error('oauth_refused');accounts=result.result.map((a:any)=>({id:a.id,name:a.name}));
        }else if(provider==='supabase'){
            // A management API call, not an identity-only response, proves usable authorization.
            // Projects carry both an id and the ref used by every other Management API path.
            const result=await json(await deps.fetch('https://api.supabase.com/v1/projects',{headers,redirect:'manual',signal:AbortSignal.timeout(15000)}));
            if(!Array.isArray(result))throw Error('oauth_refused');accounts=result.map((p:any)=>({id:String(p.ref??p.id),name:String(p.name)}));
        }else if(provider==='upstash'){
            const identity=await json(await deps.fetch('https://auth.upstash.com/userinfo',{headers,redirect:'manual',signal:AbortSignal.timeout(15000)}));
            if(typeof identity.email!=='string'||identity.email_verified!==true||identity.email.length>254||!/^\S+@\S+\.\S+$/.test(identity.email))throw Error('oauth_account_required');
            const key=await json(await deps.fetch('https://api.upstash.com/apikey',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({name:'Frontbase-'+crypto.randomUUID()}),redirect:'manual',signal:AbortSignal.timeout(15000)}));
            const apiKey=key.api_key??key.apikey;if(typeof apiKey!=='string'||!apiKey||apiKey.length>8192)throw Error('oauth_management_key_required');
            const bytes=new TextEncoder().encode(identity.email+':'+apiKey);let basic='';for(const byte of bytes)basic+=String.fromCharCode(byte);const verified=await json(await deps.fetch('https://api.upstash.com/v2/redis/databases',{headers:{authorization:'Basic '+btoa(basic)},redirect:'manual',signal:AbortSignal.timeout(15000)}));if(!Array.isArray(verified))throw Error('oauth_management_key_required');
            management={email:identity.email,apiKey};accounts=[{id:identity.email,name:identity.email}];
        }else{
            // A management API call, not an identity-only userinfo response, proves usable authorization.
            if(typeof token.team_id!=='string'||!/^team_[a-zA-Z0-9]+$/.test(token.team_id))throw Error('oauth_team_required');
            const result=await json(await deps.fetch('https://api.vercel.com/v2/teams/'+encodeURIComponent(token.team_id),{headers,redirect:'manual',signal:AbortSignal.timeout(15000)}));
            const team=result.team??result;if(team.id!==token.team_id||typeof team.name!=='string')throw Error('oauth_refused');accounts=[{id:team.id,name:team.name}];
        }
        if(!accounts.length||accounts.length>50||accounts.some(a=>typeof a.id!=='string'||!a.id||typeof a.name!=='string'))throw Error('oauth_refused');
        const scopes=typeof token.scope==='string'?token.scope.split(' ').filter(Boolean):[];
        const authorization:OAuthAuthorization={provider,accessToken:management?.apiKey??token.access_token,scopes,accounts,...(management?{management}:{})};
        if(provider!=='upstash'&&typeof token.refresh_token==='string'&&token.refresh_token.length<=16384)authorization.refreshToken=token.refresh_token;
        if(provider!=='upstash'&&Number.isFinite(token.expires_in)&&token.expires_in>0)authorization.expiresAt=now()+token.expires_in*1000;
        if(provider==='cloudflare'){
            // Same optional read probe as native build handoff. This is capability metadata,
            // never a substitute for provider enforcement of account/index mutation rights.
            try{const result=await json(await deps.fetch('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(accounts[0]!.id)+'/vectorize/v2/indexes?per_page=1',{headers,redirect:'manual',signal:AbortSignal.timeout(15000)}));if(result.success===true&&Array.isArray(result.result))authorization.capabilities=['vectorize'];}catch{/* optional permission is absent; other bindings remain usable */}
        }
        const accountId=await deps.store.save(actor,authorization,pending.accountId);
        return c.json({accountId,returnPath:pending.returnPath});
    });
    app.onError((error,c)=>c.json({error:['oauth_already_connected','oauth_add_pending','oauth_account_removed','oauth_account_changed','oauth_account_mismatch'].includes(error.message)?error.message:'oauth_connection_failed'},409));
    return app;
}
