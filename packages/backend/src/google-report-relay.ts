/** Optional confidential Google reporting relay. Only enrolled installation
 * servers can begin a flow or redeem a grant. No public receiver enrollment. */
import {z} from 'zod';
import {timingSafeEqual} from '@frontbase/edge-infra';
import {checkedExternalUrl,guardedExternalFetch,type ApiFetch} from './api/external-http.js';
import type {SecretCipher} from './db/secret-cipher.js';
import type {OAuthRelayVault} from './provider-oauth-relay.js';

const base='/google-report';
const callback=base+'/callback';
const receiverCallback='/api/visitors/providers/google/callback';
const endpoint='https://oauth2.googleapis.com/token';
const provider='https://accounts.google.com/o/oauth2/v2/auth';
const prefix='https://www.googleapis.com/auth/';
const approved=['analytics.readonly','webmasters.readonly','analytics.edit','webmasters'].map(name=>prefix+name);
const writes=(scopes:string[])=>scopes.some(scope=>scope===prefix+'analytics.edit'||scope===prefix+'webmasters');
const equivalent=(a:string[],b:string[])=>a.length===b.length&&a.every(s=>b.includes(s));
const scopeList=z.array(z.string().refine(s=>approved.includes(s))).min(1).max(2)
    .refine(s=>new Set(s).size===s.length&&(!writes(s)||s.length===1));
const httpsOrigin=z.string().max(300).refine(value=>{
    try{return checkedExternalUrl(value).origin===value&&!value.includes('*');}catch{return false;}
});
const clientId=z.string().max(256).regex(/^[a-z0-9-]+\.apps\.googleusercontent\.com$/);
const receiverSecret=z.string().regex(/^[A-Za-z0-9_-]{43,128}$/).refine(s=>new Set(s).size>=12);
const credential=z.string().min(8).max(4096).regex(/^[!-~]+$/);
const tenant=z.string().min(1).max(256).regex(/^[!-~]+$/);
const state=z.string().regex(/^[\w-]{32,128}$/);
const challenge=z.string().regex(/^[\w-]{43}$/);
const code=z.string().min(1).max(2048).regex(/^[!-~]+$/);
const handle=z.string().max(16384).regex(/^g1\.[\w-]{40,}$/);
const prepare=z.object({tenant,state,challenge,scopes:scopeList}).strict();
const exchange=z.object({tenant,state,code,verifier:z.string().regex(/^[\w.~\-]{43,128}$/),scopes:scopeList}).strict();
const refresh=z.object({tenant,refresh:handle}).strict();
const routeState=z.string().max(4096).regex(/^s1\.[\w-]{40,}$/);
const bootstrap=z.object({clientId,state:routeState}).strict();
const result=z.object({token:credential,refresh:z.union([handle,z.literal('')]),scopes:scopeList}).strict();
const encoder=new TextEncoder();
const urlsafe=(value:string)=>value.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const digest=async(value:string)=>urlsafe(btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.digest('SHA-256',encoder.encode(value))))));
const refuse=():never=>{throw Error('google_relay_refused');};
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",'X-Frame-Options':'DENY'};

async function readJson(message:Request|Response):Promise<unknown>{
    const reader=message.body?.getReader();
    if(!reader)return refuse();
    let size=0,body='';
    const decoder=new TextDecoder('utf-8',{fatal:true});
    try{
        for(;;){
            const chunk=await reader.read();
            if(chunk.done)break;
            size+=chunk.value.byteLength;
            if(size>32768)return refuse();
            body+=decoder.decode(chunk.value,{stream:true});
        }
        return JSON.parse(body+decoder.decode());
    }finally{await reader.cancel().catch(()=>{});}
}

async function post(send:ApiFetch,url:string,body:BodyInit,auth?:string){
    const response=await guardedExternalFetch(send,url,{method:'POST',body,credentials:'omit',
        headers:auth?{'content-type':'application/json',authorization:'Bearer '+auth}:{'content-type':'application/x-www-form-urlencoded'}});
    if(response.status!==200){await response.body?.cancel().catch(()=>{});return refuse();}
    return readJson(response);
}

/** Keep transport errors, validation inputs and provider messages private. */
async function guarded<T>(run:()=>Promise<T>):Promise<T>{
    try{return await run();}catch{return refuse();}
}

type Grant=z.infer<typeof result>;
export interface GoogleReportRelayClient {
    readonly origin:string;
    readonly relayOrigin:string;
    prepare(input:z.infer<typeof prepare>):Promise<string>;
    exchange(input:z.infer<typeof exchange>):Promise<Grant>;
    refresh(input:z.infer<typeof refresh>):Promise<Grant>;
}

export function createGoogleReportRelayClient(options:{
    origin:string;relayOrigin:string;receiverSecret:string;fetch:ApiFetch;
}):GoogleReportRelayClient{
    const {origin,relayOrigin,receiverSecret:secret,fetch:send}=options;
    if(!httpsOrigin.safeParse(origin).success||!httpsOrigin.safeParse(relayOrigin).success||
        origin===relayOrigin||!receiverSecret.safeParse(secret).success)throw Error('google_relay_config_invalid');
    const sendToRelay=(action:string,input:object)=>post(send,relayOrigin+base+'/'+action,JSON.stringify({origin,...input}),secret);
    return {
        origin,relayOrigin,
        prepare:input=>guarded(async()=>{
            const data=prepare.parse(input);
            const response=bootstrap.parse(await sendToRelay('prepare',data));
            // Build this locally. A transport response can never supply a redirect URL.
            return provider+'?'+new URLSearchParams({client_id:response.clientId,response_type:'code',
                redirect_uri:relayOrigin+callback,state:response.state,scope:data.scopes.join(' '),
                prompt:'consent',access_type:writes(data.scopes)?'online':'offline',
                code_challenge:data.challenge,code_challenge_method:'S256'});
        }),
        exchange:input=>guarded(async()=>{
            const data=exchange.parse(input);
            const grant=result.parse(await sendToRelay('exchange',data));
            if(!equivalent(data.scopes,grant.scopes)||writes(grant.scopes)!==(grant.refresh===''))return refuse();
            return grant;
        }),
        refresh:input=>guarded(async()=>{
            const grant=result.parse(await sendToRelay('refresh',refresh.parse(input)));
            if(writes(grant.scopes)||!grant.refresh)return refuse();
            return grant;
        }),
    };
}

const binding=z.object({relay:httpsOrigin,clientId,origin:httpsOrigin,receiver:challenge,tenant});
const flow=binding.extend({kind:z.literal('google.report.flow.v1'),state,challenge,scopes:scopeList,expires:z.number().int().positive()}).strict();
const saved=binding.extend({kind:z.literal('google.report.read.v1'),scopes:scopeList,refresh:credential}).strict();
const config=z.object({origin:httpsOrigin,clientId,clientSecret:credential,
    receivers:z.array(z.object({origin:httpsOrigin,secret:receiverSecret}).strict()).min(1).max(256)});
const providerGrant=z.object({access_token:credential,refresh_token:credential.optional(),
    token_type:z.string().regex(/^Bearer$/i),scope:z.string().max(1024)});
type Context=z.infer<typeof binding>;

export function createGoogleReportRelay(options:z.infer<typeof config>&{
    cipher:SecretCipher;vault:OAuthRelayVault;fetch:ApiFetch;now?:()=>number;
}){
    const parsed=config.safeParse(options);
    if(!parsed.success)throw Error('google_relay_config_invalid');
    const {origin:relay,clientId:client,clientSecret,receivers}=parsed.data;
    const {cipher,vault,fetch:send,now=Date.now}=options;
    const enrolled=new Map(receivers.map(r=>[r.origin,r.secret]));
    const secrets=new Set(receivers.map(r=>r.secret));
    if(enrolled.size!==receivers.length||secrets.size!==receivers.length||enrolled.has(relay)||secrets.has(clientSecret))
        throw Error('google_relay_config_invalid');

    const context=async(origin:string,tenant:string):Promise<Context>=>{
        const secret=enrolled.get(origin);
        if(!secret)return refuse();
        return {relay,clientId:client,origin,tenant,receiver:await digest(secret)};
    };
    function matches(ctx:Context,current:Context){
        if(ctx.relay!==current.relay||ctx.clientId!==current.clientId||ctx.origin!==current.origin||
            ctx.tenant!==current.tenant||ctx.receiver!==current.receiver)return refuse();
    }
    async function seal(value:unknown){
        const raw=await cipher.encrypt(JSON.stringify(value));
        if(!cipher.isEncrypted(raw)||!raw.startsWith('enc:'))return refuse();
        return raw;
    }
    async function open(raw:string):Promise<unknown>{
        if(!cipher.isEncrypted(raw))return refuse();
        return JSON.parse(await cipher.decrypt(raw));
    }
    async function checkFlow(raw:string){
        const data=flow.parse(await open(raw));
        const time=now();
        if(data.expires<=time||data.expires>time+600000)return refuse();
        matches(data,await context(data.origin,data.tenant));
        return data;
    }
    const codeKey=async(ctx:Context,state:string,code:string)=>
        'ticket:google:'+await digest(JSON.stringify([ctx.origin,ctx.tenant,state,code]));

    async function callbackResponse(url:URL){
        const query=url.searchParams;
        if(url.href.length>8192||query.getAll('state').length!==1||query.getAll('code').length>1||
            query.getAll('error').length>1||query.has('code')===query.has('error'))return refuse();
        const route=routeState.parse(query.get('state'));
        const key='google:pending:'+await digest(route);
        const raw=await vault.get(key);
        if(!raw||'s1.'+urlsafe(raw.slice(4))!==route)return refuse();
        const data=await checkFlow(raw);
        const target=new URL(receiverCallback,data.origin);
        target.searchParams.set('state',data.state);
        const value=query.has('code')?code.parse(query.get('code')):null;
        if(!await vault.take(key,raw))return refuse();
        if(value){
            if(!await vault.insert(await codeKey(data,data.state,value),raw))return refuse();
            target.searchParams.set('code',value);
        }else target.searchParams.set('error','access_denied');
        return new Response(null,{status:303,headers:{...headers,Location:target.href}});
    }

    async function grant(ctx:Context,scopes:string[],params:Record<string,string>,prior?:string){
        const raw=await post(send,endpoint,new URLSearchParams({client_id:client,client_secret:clientSecret,...params}));
        const value=providerGrant.parse(raw);
        const granted=scopeList.parse(value.scope.split(' '));
        if(!equivalent(scopes,granted))return refuse();
        let refresh='';
        if(!writes(granted)){
            if(prior&&!value.refresh_token)refresh=prior;
            else{
                const token=credential.parse(value.refresh_token);
                const encrypted=await seal({...ctx,kind:'google.report.read.v1',scopes:granted,refresh:token});
                refresh=handle.parse('g1.'+urlsafe(encrypted.slice(4)));
            }
        }
        return Response.json({token:value.access_token,scopes:granted,refresh},{headers});
    }

    async function accept(request:Request){
        const url=new URL(request.url);
        if(url.origin!==relay)return refuse();
        if(request.method==='GET'&&url.pathname===callback)return callbackResponse(url);
        if(request.method!=='POST'||url.search||request.headers.has('origin')||request.headers.has('cookie')||
            request.headers.has('sec-fetch-site')||request.headers.get('content-type')?.split(';')[0]!=='application/json')return refuse();
        const body=await readJson(request);
        const {origin,tenant}=z.object({origin:httpsOrigin,tenant:binding.shape.tenant}).parse(body);
        const secret=enrolled.get(origin);
        if(!secret||!timingSafeEqual(encoder.encode(request.headers.get('authorization')??''),encoder.encode('Bearer '+secret)))return refuse();
        const ctx=await context(origin,tenant);
        if(url.pathname===base+'/prepare'){
            const input=prepare.extend({origin:httpsOrigin}).parse(body);
            await vault.purge();
            const raw=await seal({...ctx,...input,kind:'google.report.flow.v1',expires:now()+600000});
            const route=routeState.parse('s1.'+urlsafe(raw.slice(4)));
            if(!await vault.insert('google:pending:'+await digest(route),raw))return refuse();
            return Response.json({clientId:client,state:route},{headers});
        }
        if(url.pathname===base+'/exchange'){
            const input=exchange.extend({origin:httpsOrigin}).parse(body);
            const key=await codeKey(ctx,input.state,input.code);
            const raw=await vault.get(key);
            if(!raw)return refuse();
            const data=await checkFlow(raw);
            matches(data,ctx);
            if(data.state!==input.state||!equivalent(data.scopes,input.scopes)||
                await digest(input.verifier)!==data.challenge||!await vault.take(key,raw))return refuse();
            return grant(ctx,data.scopes,{grant_type:'authorization_code',code:input.code,
                redirect_uri:relay+callback,code_verifier:input.verifier});
        }
        if(url.pathname===base+'/refresh'){
            const input=refresh.extend({origin:httpsOrigin}).parse(body);
            const encoded=input.refresh.slice(3);
            const standard=encoded.replace(/-/g,'+').replace(/_/g,'/');
            const canonical=btoa(atob(standard));
            if(urlsafe(canonical)!==encoded)return refuse();
            const data=saved.parse(await open('enc:'+canonical));
            matches(data,ctx);
            if(writes(data.scopes))return refuse();
            return grant(ctx,data.scopes,{grant_type:'refresh_token',refresh_token:data.refresh},input.refresh);
        }
        return refuse();
    }
    return {async fetch(request:Request){
        try{return await accept(request);}
        catch{
            if(request.method==='GET')return new Response('Connection could not be confirmed. Start again in Connected Accounts.',{status:403,headers});
            return Response.json({error:'google_relay_refused'},{status:403,headers});
        }
    }};
}
