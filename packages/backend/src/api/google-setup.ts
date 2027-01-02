import {z} from 'zod';
import type {Hono,Context} from 'hono';
import type {ConsoleAuthVars} from '../mw/auth.js';
import type {ApiFetch} from './external-http.js';
import {createGoogleReportRelayClient, type GoogleReportRelayClient} from '../google-report-relay.js';
import {discoverGoogle,createGoogle,googleCreation} from './google-resources.js';

type Vars={Variables:ConsoleAuthVars};
type Remote=(url:string,init:RequestInit)=>Promise<any>;
type Stored={blob:string;version:string;data:any};
type Storage=(tenant:string,kind:string)=>{
    read():Promise<Stored|null>;
    clear(blob:string):Promise<boolean>;
    save(data:object,initial?:boolean):Promise<boolean|undefined>;
    replace(blob:string,data:object):Promise<string|false>;
};
export type GoogleReportingHost={origin:string;relayOrigin?:unknown;receiverSecret?:unknown;client?:unknown;secret?:unknown};
const client=z.string().max(256).regex(/^[a-z0-9-]+\.apps\.googleusercontent\.com$/);
const secret=z.string().min(8).max(4096).regex(/^[!-~]+$/);
const credentials=z.object({client,secret});
const start=z.object({
    analytics:z.boolean(),search:z.boolean(),edit:z.enum(['analytics','search']).optional(),
    client:client.optional(),secret:secret.optional()
}).strict().refine(v=>(v.analytics||v.search)&&!!v.client===!!v.secret&&
    (!v.edit||(v.analytics!==v.search&&v[v.edit])));
const select=z.object({revision:z.string().uuid(),property:z.string().regex(/^[1-9]\d{0,19}$/).optional(),
    site:z.string().min(1).max(300).optional()}).strict().refine(v=>v.property||v.site);
const create=z.object({revision:z.string().uuid(),confirm:z.literal(true),resource:googleCreation}).strict();
const scopePrefix='https://www.googleapis.com/auth/';
function scopesFor(cfg:z.infer<typeof start>){
    return [cfg.analytics?(cfg.edit==='analytics'?'analytics.edit':'analytics.readonly'):'',
        cfg.search?(cfg.edit==='search'?'webmasters':'webmasters.readonly'):''].filter(Boolean).map(x=>scopePrefix+x);
}
function checkScopes(actual:string[],expected:string[]){
    if(!expected.length||actual.length!==expected.length||expected.some(s=>!actual.includes(s)))throw Error('denied');
}
const consentWindow=600_000;
const callback='/api/visitors/providers/google/callback';
const dashboard='/frontbase-admin/settings?tab=accounts&report=google&googleResult=';
const tokenEndpoint='https://oauth2.googleapis.com/token';
const actor=(c:Context<Vars>)=>{
    const u=c.get('principal')?.user as {id?:string;sub?:string}|undefined;
    return u?.id||u?.sub;
};
type Direct={client:string;secret:string};
type Host={origin:string;direct?:Direct;relay?:GoogleReportRelayClient};
type Source={client:string;secret:string;managed?:false}|{managed:true;hostOrigin:string;relayOrigin?:string;hostClient?:string};
type Access=Source&{refresh:string;scopes?:string[]};
export type GoogleLink=Access&{property?:string;site?:string};
export function reportingHost(config:GoogleReportingHost|undefined,fetch:ApiFetch):Host|undefined{
    if(!config)return;
    try{
        const {origin,receiverSecret,relayOrigin}=config;
        if(new URL(origin).origin!==origin||!origin.startsWith('https://'))return;
        if(receiverSecret||relayOrigin){
            if(typeof receiverSecret!=='string'||typeof relayOrigin!=='string')return;
            return {origin,relay:createGoogleReportRelayClient({origin,relayOrigin,receiverSecret,fetch})};
        }
        return {origin,direct:credentials.parse(config)};
    }catch{return}
}
function sourceFor(g:Source,host?:Host){
    if(!g.managed)return {direct:credentials.parse(g),relay:undefined};
    if(!host||host.origin!==g.hostOrigin||host.relay?.relayOrigin!==g.relayOrigin||host.direct?.client!==g.hostClient)
        throw Error('setup');
    return host;
}
async function directToken(send:Remote,auth:Direct,args:Record<string,string>){
    const r=await send(tokenEndpoint,{method:'POST',body:new URLSearchParams({
        client_id:auth.client,client_secret:auth.secret,...args})});
    return {token:secret.parse(r.access_token),refresh:r.refresh_token,scopes:String(r.scope??'').split(' ').filter(Boolean)};
}
export async function readToken(send:Remote,g:GoogleLink,tenant:string,host?:Host){
    const {direct,relay}=sourceFor(g,host);
    const r=relay?await relay.refresh({tenant,refresh:g.refresh}):
        await directToken(send,direct!,{refresh_token:g.refresh,grant_type:'refresh_token'});
    if(g.scopes){
        if(g.scopes.some(s=>!s.endsWith('.readonly')))throw Error('denied');
        // Direct refresh responses may omit unchanged scope.
        if(relay||r.scopes.length)checkScopes(r.scopes,g.scopes);
    }
    if(r.refresh!==undefined)g.refresh=z.string().min(8).max(16384).parse(r.refresh);
    return r.token;
}

const messages={
    expired:'Authorization expired. Start a new Google connection.',
    invalid:'Check the selected Google service, account and resource.',
    setup:'Use the configured dashboard origin or set up a Google OAuth client under Advanced.',
    denied:'Google access denied. Check the account, enabled APIs and granted permissions.',
    conflict:'The selection changed or this resource already exists. Refresh before continuing.',
    verification:'Verify ownership in Search Console first, then refresh the list.',
    unavailable:'Google is unavailable or the resource list is incomplete. Refresh and try again.',
    uncertain:'The creation result is uncertain. Check Google and refresh before trying again.'
};
function fail(c:Context<Vars>,err:unknown){
    const key=err instanceof Error?err.message:err;
    const error:keyof typeof messages=key==='duplicate'?'conflict':
        typeof key==='string'&&Object.hasOwn(messages,key)?key as keyof typeof messages:'unavailable';
    return c.json({error,detail:messages[error]},error==='denied'?403:error==='invalid'?422:
        error==='unavailable'||error==='uncertain'?503:409);
}

export function registerGoogleSetup(app:Hono<Vars>,store:Storage,send:Remote,host:Host|undefined,
    verify:(cfg:GoogleLink,tenant:string)=>Promise<void>,routes?:import('../dashboard-origins.js').DashboardRoutes){
    const root='/api/visitors/providers/google';
    const pending=(c:Context<Vars>)=>store(c.get('tenant'),'selection');
    const matches=(c:Context<Vars>,data:any)=>!!actor(c)&&data?.actor===actor(c)&&
        data.origin===new URL(c.req.url).origin&&data.expires>Date.now()&&
        (!data.source?.managed||data.origin===host?.origin||routes?.admitted(data.origin));
    app.post(root+'/start',async c=>{
        const parsed=start.safeParse(await c.req.json().catch(()=>null));
        const origin=new URL(c.req.url).origin;
        if(!parsed.success||!origin.startsWith('https://'))return fail(c,'invalid');
        if(!actor(c))return fail(c,'denied');
        const {client,secret,analytics,search,edit}=parsed.data;
        if(!client&&(!host||host.origin!==origin&&!routes?.admitted(origin)))return fail(c,'setup');
        const source:Source=client&&secret?{client,secret}:{managed:true,hostOrigin:host!.origin,
            relayOrigin:host?.relay?.relayOrigin,hostClient:host?.direct?.client};
        const tenant=c.get('tenant'),state=crypto.randomUUID(),verifier=crypto.randomUUID()+crypto.randomUUID();
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
        const challenge=btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
        const scopes=scopesFor(parsed.data);
        try{
            const {relay,direct}=sourceFor(source,host);
            const url=relay?await relay.prepare({tenant,state,challenge,scopes}):
                'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
                    client_id:direct!.client,response_type:'code',redirect_uri:(source.managed?host!.origin:origin)+callback,scope:scopes.join(' '),
                    state,code_challenge:challenge,code_challenge_method:'S256',access_type:edit?'online':'offline',prompt:'consent'});
            if(new URL(url).origin!=='https://accounts.google.com')throw Error('denied');
            const current=await store(tenant,'google').read();
            if(source.managed)await routes?.remember(tenant,origin,callback,state);
            await pending(c).save({phase:'consent',actor:actor(c),origin,expires:Date.now()+consentWindow,source,
                state,verifier,analytics,search,edit,scopes,prior:current?.version});
            return c.json({url});
        }catch(e){return fail(c,e)}
    });
    async function finish(c:Context<Vars>){
        const s=pending(c),p=await s.read(),a=p?.data;
        if(!p||a?.phase!=='consent'||a.state!==c.req.query('state'))return null;
        if(!matches(c,a)){
            if(a.expires<=Date.now())await s.clear(p.blob);
            return c.redirect(dashboard+'expired');
        }
        const code=c.req.query('code');
        if(!code||code.length>4096||c.req.query('error')){
            await s.clear(p.blob);
            return c.redirect(dashboard+(c.req.query('error')==='access_denied'?'denied':'failed'));
        }
        const {source,actor,origin,analytics,search,edit,scopes,prior}=a;
        const tenant=c.get('tenant');
        try{
            // Claim before contacting Google. A replay cannot exchange a code twice.
            if(!await s.replace(p.blob,{phase:'exchange',actor,origin,state:a.state,expires:a.expires}))
                return c.redirect(dashboard+'expired');
            const lock=await s.read();
            if(!lock||lock.data.phase!=='exchange'||lock.data.state!==a.state)return c.redirect(dashboard+'expired');
            const {relay,direct}=sourceFor(source,host);
            const v=relay?await relay.exchange({tenant,state:a.state,code,verifier:a.verifier,scopes}):
                await directToken(send,direct!,{grant_type:'authorization_code',code,redirect_uri:(source.managed?host!.origin:origin)+callback,code_verifier:a.verifier});
            checkScopes(v.scopes,scopes);
            const grant=edit?{token:v.token}:{token:v.token,refresh:z.string().min(8).max(16384).parse(v.refresh)};
            if(!await s.replace(lock.blob,{phase:'select',actor,origin,analytics,search,edit,scopes,source,prior,
                expires:Date.now()+consentWindow,...grant}))return c.redirect(dashboard+'expired');
            return c.redirect(dashboard+'ready');
        }catch{return c.redirect(dashboard+'failed')}
    }
    async function selection(c:Context<Vars>,revision?:string){
        const s=pending(c),p=await s.read(),a=p?.data;
        if(p&&a.expires<=Date.now())await s.clear(p.blob);
        if(!p||a.phase!=='select'||!matches(c,a))throw Error('expired');
        if(revision&&revision!==p.version)throw Error('conflict');
        const tenant=c.get('tenant');
        const token=a.token;
        const inventory=await discoverGoogle(send,token,{analytics:a.analytics,search:a.search});
        if(!matches(c,a)||(await s.read())?.version!==p.version)throw Error('expired');
        return {s,p,a,inventory,token,tenant};
    }
    app.get(root+'/inventory',async c=>{
        try{
            const {a,inventory,p}=await selection(c);
            return c.json({...inventory,ready:true,managed:!!a.source.managed,revision:p.version,
                analytics:a.analytics,search:a.search,edit:a.edit});
        }catch(e){
            if(e instanceof Error&&e.message==='expired')return c.json({ready:false});
            return fail(c,e);
        }
    });
    app.post(root+'/cancel',async c=>{
        const s=pending(c),p=await s.read();
        if(p&&(!matches(c,p.data)||!await s.clear(p.blob)))return fail(c,'conflict');
        return c.json({cancelled:true});
    });
    app.post(root+'/select',async c=>{
        const input=select.safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return fail(c,'invalid');
        const {revision,property,site}=input.data;
        try{
            const {s,p,a,inventory,tenant}=await selection(c,revision);
            if(a.edit)throw Error('denied');
            if(property&&!inventory.properties.some(x=>x.id===property))throw Error('denied');
            if(site){
                const entry=inventory.sites.find(x=>x.url===site);
                if(!entry)throw Error('denied');
                if(entry.permission==='siteUnverifiedUser')throw Error('verification');
            }
            const cfg:GoogleLink={...a.source,refresh:a.refresh,scopes:a.scopes,property,site};
            await verify(cfg,tenant);
            const saved=store(tenant,'google'),previous=await saved.read();
            if(previous?.version!==a.prior||!matches(c,a)||!await s.clear(p.blob))throw Error('conflict');
            if(!(previous?await saved.replace(previous.blob,cfg):await saved.save(cfg,true)))throw Error('conflict');
            return c.json({connected:true});
        }catch(e){return fail(c,e)}
    });
    app.post(root+'/create',async c=>{
        const input=create.safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return fail(c,'invalid');
        const {revision,resource}=input.data;
        try{
            const {s,p,a,inventory,token}=await selection(c,revision);
            if(a.edit!==(resource.kind==='site'?'search':'analytics'))throw Error('denied');
            if(inventory.partial)throw Error('incomplete');
            // Rotate the revision before dispatch. Concurrent clicks and stale replay cannot write twice.
            const operation=crypto.randomUUID();
            if(!await s.replace(p.blob,{...a,operation,phase:'creating'}))throw Error('conflict');
            const lock=await s.read();
            if(!lock||lock.data.phase!=='creating'||lock.data.operation!==operation||!matches(c,a))throw Error('conflict');
            try{
                return c.json(await createGoogle(send,token,resource,inventory));
            }finally{
                try{await s.replace(lock.blob,a)}catch{throw Error('uncertain')}
            }
        }catch(e){return fail(c,e)}
    });
    return finish;
}
