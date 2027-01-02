import type {DbRunner} from '@frontbase/edge-infra';
import type {SecretCipher} from './db/secret-cipher.js';

export type DashboardRoutes=ReturnType<typeof dashboardRoutes>;
const google='/api/visitors/providers/google/callback';
const pathPattern=/^\/api\/provider-oauth\/(cloudflare|supabase|vercel|upstash|kaggle)\/(relay-)?callback$/;
const lifetime=600000;
const valid=(o:string)=>{
    try{return o.startsWith('https://')&&!o.includes('*')&&new URL(o).origin===o}
    catch{return false}
};

// Only host-verified origins from installation configuration. No Host, Origin,
// forwarding header, tenant setting or callback argument can enroll an alias.
export function dashboardRoutes(db:DbRunner,cipher:SecretCipher,primary:string,aliases:readonly string[],clock:()=>number=Date.now){
    const names=new Set(aliases);
    const admitted=(o:string)=>o===primary||names.has(o);
    if(!valid(primary)||names.size>32||aliases.some(o=>!valid(o)))throw Error('invalid_dashboard_origins');
    const key=async (path:string,state:string)=>{
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([primary,path,state])));
        return 'oauth-route:'+Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
    };
    async function remember(tenant:string,origin:string,path:string,state:string){
        if(origin===primary)return;
        if(!admitted(origin)||!(path===google||pathPattern.test(path)))throw Error('oauth_refused');
        const id=await key(path,state),now=clock(),stamp=new Date(now).toISOString();
        const data=await cipher.encrypt(JSON.stringify({id,origin,tenant,expires:now+lifetime}));
        if(!cipher.isEncrypted(data))throw Error('oauth_vault_unavailable');
        await db.exec("DELETE FROM edge_resources WHERE tenant_slug=? AND kind='oauth_route' AND created_at<=?",[tenant,new Date(now-lifetime).toISOString()]);
        const rows=await db.query("INSERT INTO edge_resources(id,tenant_slug,kind,name,config,created_at,updated_at) SELECT ?,?,'oauth_route','dashboard',?,?,? WHERE (SELECT COUNT(*) FROM edge_resources WHERE tenant_slug=? AND kind='oauth_route')<64 RETURNING id",[id,tenant,data,stamp,stamp,tenant]);
        if(rows.length!==1)throw Error('oauth_attempt_limit');
    }
    // This unauthenticated redirect issues no session and redeems nothing.
    // The destination must still validate its own actor, cookie, state and PKCE.
    async function forward(url:URL){
        if(url.origin!==primary||!(url.pathname===google||pathPattern.test(url.pathname)))return;
        const relayed=url.pathname.endsWith('/relay-callback');
        const q=url.searchParams,field=relayed?'flow':'state',state=q.get(field);
        if(!state||!/^(?:[\w-]{43}|[a-f0-9-]{36})$/.test(state))return;
        const id=await key(url.pathname,state);
        const rows=await db.query("SELECT config, tenant_slug FROM edge_resources WHERE id=? AND kind='oauth_route'",[id]);
        if(!rows.length)return;
        const refuse=()=>new Response('Authorization expired. Reconnect from your dashboard.',{status:403,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
        const raw=String(rows[0]!.config);
        if(rows.length!==1||!cipher.isEncrypted(raw)||url.href.length>8192)return refuse();
        const a=JSON.parse(await cipher.decrypt(raw));
        if(a.id!==id||a.tenant!==rows[0]!.tenant_slug||!names.has(a.origin)||a.expires<=clock()||a.expires>clock()+lifetime)return refuse();
        const to=new URL(url.pathname,a.origin);
        for(const name of relayed?['ticket']:['state','code','error']){
            if(q.getAll(name).length>1)return refuse();
            const value=q.get(name);
            if(value)to.searchParams.set(name,name==='error'&&value!=='access_denied'?'failed':value);
        }
        if(q.getAll(field).length!==1|| (relayed?!/^[\w-]{43}$/.test(q.get('ticket')??''):q.has('code')===q.has('error')))return refuse();
        const taken=await db.query("DELETE FROM edge_resources WHERE id=? AND tenant_slug=? AND kind='oauth_route' AND config=? RETURNING id",[id,a.tenant,raw]);
        if(taken.length!==1)return refuse();
        return new Response(null,{status:303,headers:{Location:to.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    return {admitted,remember,forward};
}
