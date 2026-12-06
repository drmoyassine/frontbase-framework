import type { Hono } from 'hono';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { Phase2Store } from '../../db/phase2-store.js';
import {guardedExternalFetch, type CompatFetch} from '../external-http.js';
import {cloudflareConnection} from './workspace-models.js';

type App=Hono<{Variables:ConsoleAuthVars}>;
type Entry={time:string;message:string};
export function localLogBuffer(app:App) {
    const recent:{tenant:string;entry:Entry}[]=[];
    app.use('*',async (c,next)=>{
        const start=Date.now();
        await next();
        const tenant=c.get('tenant');
        if(tenant && c.get('principal')?.user && !c.req.path.endsWith('/runtime-logs')){
            // Store only the registered route template. Paths, query strings and headers can contain credentials.
            const route=c.req.matchedRoutes.filter(r=>r.path.startsWith('/api/') && !r.path.includes('*')).at(-1);
            if(route){
                recent.push({tenant,entry:{time:new Date().toISOString(),message:c.req.method+' '+route.path+' · '+c.res.status+' · '+(Date.now()-start)+' ms'}});
                if(recent.length>120)recent.shift();
            }
        }
    });
    return (tenant:string)=>recent.filter(r=>r.tenant===tenant).map(r=>r.entry);
}
export function registerLocalLogs(app:App,stores:(tenant:string)=>Phase2Store,fetcher:CompatFetch,recent:(t:string)=>Entry[]){
    app.get('/api/edge-engines/local-edge/runtime-logs',async c=>{
        const tenant=c.get('tenant'),local=recent(tenant),host=new URL(c.req.url).hostname;
        const role=c.get('principal')?.user?.role;
        c.header('Cache-Control','no-store');
        const fallback=(reason:string)=>c.json({entries:local,source:'Recent requests on this Worker isolate',notice:reason});
        if(tenant!=='_root' || !['owner','master_admin'].includes(role??''))return fallback('Account-wide Workers Logs require the root workspace owner.');
        const match=/^([a-z0-9-]+)\.([a-z0-9-]+)\.workers\.dev$/.exec(host);
        if(!match)return fallback('Open the workers.dev hostname to match the Worker to its Cloudflare account.');
        const store=stores(tenant);
        const accounts=(await store.listEdgeResources('provider')).filter(a=>a.provider==='cloudflare' && a.status==='active');
        for(const row of accounts.slice(0,8)){
            try{
                const cf=await cloudflareConnection(await store.getEdgeResourceConfig(String(row.id))??{},fetcher);
                const base='https://api.cloudflare.com/client/v4/accounts/'+cf.account+'/workers/';
                const headers={authorization:'Bearer '+cf.token,'content-type':'application/json'};
                const identity=await guardedExternalFetch(fetcher,base+'subdomain',{headers});
                if(!identity.ok || ((await identity.json()) as {result?:{subdomain:string}}).result?.subdomain!==match[2])continue;
                const to=Date.now();
                const res=await guardedExternalFetch(fetcher,base+'observability/telemetry/query',{method:'POST',headers,body:JSON.stringify({
                    queryId:'frontbase-runtime',view:'events',limit:60,timeframe:{from:to-3600000,to},
                    parameters:{datasets:['cloudflare-workers'],filters:[{key:'$metadata.service',operation:'eq',type:'string',value:match[1]}]}
                })});
                if(!res.ok)continue;
                const data=await res.json() as {result?:{events?:{events?:{timestamp:number;$metadata?:{service?:string;level?:string;type?:string};$workers?:{outcome?:string;scriptName?:string;event?:{response?:{status?:number}}}}[]}}};
                if(!Array.isArray(data.result?.events?.events))continue;
                const entries:Entry[]=[];
                for(const event of data.result.events.events){
                    if((event.$metadata?.service??event.$workers?.scriptName)!==match[1])continue;
                    const timestamp=new Date(event.timestamp);
                    if(!Number.isFinite(timestamp.getTime()))continue;
                    const fields=[event.$metadata?.level,event.$metadata?.type,event.$workers?.outcome,String(event.$workers?.event?.response?.status??'')];
                    entries.push({time:timestamp.toISOString(),message:fields.filter(s=>s && /^[\w.-]{1,40}$/.test(s)).join(' · ')||'Worker invocation'});
                }
                return c.json({entries:entries.sort((a,b)=>a.time.localeCompare(b.time)),source:'Cloudflare Workers Logs · last hour'});
            }catch{ /* Another connected account may own this Worker. */ }
        }
        return fallback('Cloudflare history requires a matching connected account with Workers Observability access.');
    });
}
