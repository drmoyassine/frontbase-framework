import type { Hono } from 'hono';
import { acquireRelease,centralCatalog,type MarketplaceHost } from './central-marketplace.js';
import type {SecretCipher} from '../db/secret-cipher.js';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod/v4';
import type { DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../mw/auth.js';
import type { Phase2Store } from '../db/phase2-store.js';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import { engineCapExceeded, planLimitsForCaller, principalRole } from './plans/gates.js';

const slug = z.string().regex(/^[a-z][a-z0-9-]{1,47}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const packageSpec = z.strictObject({
    id:slug, title:z.string().min(1).max(100), version:z.string().regex(/^\d+\.\d+\.\d+$/),
    url:z.string().url().startsWith('https://'), sha256:digest,
});
const command = z.discriminatedUnion('action', [
    z.strictObject({ action:z.literal('deploy'), provider:z.union([z.uuid(),z.literal('local')]), id:slug, sha256:digest, central:z.literal('yes').optional() }),
    z.strictObject({ action:z.literal('remove'), server:z.uuid() }),
]);
const route = '/api/mcp-servers/marketplace/edge';
const scriptName = (id:string) => 'fb-mcp-' + id;
const gateway = `import server from './package.mjs';
export default { async fetch(req,env,ctx) {
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/mcp' ||
        !env.MCP_KEY || req.headers.get('authorization') !== 'Bearer '+env.MCP_KEY)
        return new Response(null,{status:403});
    const clean = new Request(req.url,{method:'POST',body:req.body,duplex:'half',
        headers:{'content-type':'application/json','accept':'application/json, text/event-stream'}});
    return server.fetch(clean,{},ctx);
} };`;

async function artifact(response:Response, hash:string) {
    if (!response.ok || !response.body) throw Error('download');
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let bytes = 0;
    for (;;) {
        const {value,done} = await reader.read();
        if (done) break;
        if ((bytes += value.length) > 2_000_000) { await reader.cancel(); throw Error('size'); }
        chunks.push(new Uint8Array(value));
    }
    const blob = new Blob(chunks,{type:'application/javascript+module'});
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
    if (Array.from(sha,n=>n.toString(16).padStart(2,'0')).join('') !== hash) throw Error('integrity');
    return blob;
}

export function marketplaceEdge(app:Hono<{Variables:ConsoleAuthVars}>, runner:DbRunner,
    storeFor:(tenant:string)=>Phase2Store, raw:unknown, fetcher:ApiFetch,
    seal:(config:unknown)=>Promise<string|undefined>, read:(row:Record<string,unknown>)=>Promise<Record<string,unknown>>, host:MarketplaceHost,cipher:SecretCipher) {
    const packages:z.infer<typeof packageSpec>[] = [];
    if (typeof raw === 'string' && raw) {
        try { packages.push(...z.array(packageSpec).max(100).parse(JSON.parse(raw))); }
        catch { /* Invalid host catalogs fail closed. */ }
    }
    app.get(route,async c=>{
        c.header('Cache-Control','no-store');
        const providers = (await storeFor(c.get('tenant')).listEdgeResources('provider'))
            .filter(p=>p.provider==='cloudflare').map(({id,name})=>({id,name}));
        if(host.local && !host.cloud)providers.unshift({id:'local',name:'This VPS · Frontbase Tools'});
        return c.json({ providers, packages:packages.map(({id,title,version,sha256})=>({id,title,version,sha256})) });
    });
    app.post(route,bodyLimit({maxSize:2048}),async c=>{
        const origin = c.req.header('origin'), endpoint = new URL(c.req.url);
        const proxied = endpoint.protocol === 'http:' && c.req.header('sec-fetch-site') === 'same-origin' &&
            origin === 'https://' + endpoint.host;
        if ((origin !== endpoint.origin && !proxied) || c.req.header('content-type')?.split(';')[0] !== 'application/json')
            return c.json({detail:'Invalid origin'},403);
        const parsed = command.safeParse(await c.req.json().catch(()=>null));
        if (!parsed.success) return c.json({detail:'Invalid action'},400);
        const b = parsed.data, tenant = c.get('tenant'), store = storeFor(tenant);
        const id = b.action==='deploy' ? crypto.randomUUID() : b.server;
        const name = scriptName(id), script = '/scripts/'+name;
        try {
            const [row] = await runner.query('SELECT * FROM mcp_servers WHERE tenant_slug = ? AND id = ?', [tenant,id]);
            const managed = row && (await read(row)).managedWorker as {provider:string; account:string; name:string}|undefined;
            if (b.action==='remove' && (!managed || managed.name!==name)) return c.json({detail:'Worker unavailable'},404);
            const central = b.action==='deploy' && b.central==='yes'
                ? (await centralCatalog(fetcher)).packages.find(p=>p.id===b.id && p.sha256===b.sha256) : undefined;
            if(b.action==='deploy' && b.central && (!central || central.access==='paid'))
                return c.json({detail:'Package unavailable or subscription required'},403);
            const provider = b.action==='deploy' ? b.provider : managed!.provider;
            const release=async (hash:string)=>{
                try { return await artifact(await acquireRelease(host,runner,cipher,fetcher,hash),hash); }
                catch { return null; }
            };
            const unavailable=()=>c.json({detail:'Link Frontbase ID and check release availability and integrity.'},403);
            if(b.action==='deploy' && provider==='local'){
                if(!central || !host.local || host.cloud || row)return c.json({detail:'Local target unavailable'},400);
                if(!await release(central.sha256))return unavailable();
                const probe=await host.local(new Request('https://tools.invalid/mcp',{method:'POST',
                    body:JSON.stringify({jsonrpc:'2.0',method:'tools/list',id,params:{},frontbase:{sha256:central.sha256}})}));
                const data=await probe.json() as any;
                if(!probe.ok || data.id!==id || !data.result?.tools?.length)
                    return c.json({detail:'Start the matching Frontbase Tools release on this VPS.'},409);
                const url='frontbase://local/'+central.id+'/'+central.sha256;
                const config=await seal({slug:central.id,category:'managed-local',marketplace:{local:true,sha256:central.sha256},
                    binding:JSON.stringify([tenant,id,url])});
                if(!config)throw Error('cipher');
                const now=new Date().toISOString();
                await runner.exec('INSERT INTO mcp_servers (id, tenant_slug, name, url, transport, config, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
                    [id,tenant,central.title+' '+central.version,url,'streamable-http',config,1,now,now]);
                return c.json({id,url:'Frontbase Tools on this VPS'},201);
            }
            const account = await store.getEdgeResource(provider);
            if (account?.kind!=='provider' || account.provider!=='cloudflare') return c.json({detail:'Select a Cloudflare account'},404);
            const config = await store.getEdgeResourceConfig(provider);
            const key = config?.api_token, accountId = config?.account_id;
            if (typeof key!=='string' || !key || typeof accountId!=='string' || !/^[a-f0-9]{32}$/.test(accountId) ||
                (managed && managed.account!==accountId)) return c.json({detail:'Check the Cloudflare account ID and Workers token'},409);
            async function cf(path:string, method='GET', body?:FormData|string) {
                const res = await guardedExternalFetch(fetcher,'https://api.cloudflare.com/client/v4/accounts/'+accountId+'/workers'+path,{
                    method,headers:{authorization:'Bearer '+key,...(typeof body==='string' && {'content-type':'application/json'})},body,
                });
                const data = await res.json() as {success:boolean;result?:{subdomain?:string}};
                if (!res.ok || data.success!==true) throw Error('provider');
                return data.result;
            }
            if (b.action==='remove') {
                await cf(script,'DELETE');
                await store.deleteEdgeResource(id);
                await runner.exec('DELETE FROM mcp_servers WHERE tenant_slug = ? AND id = ?', [tenant,id]);
                return c.json({removed:true});
            }
            const pkg = central ?? packages.find(p=>p.id===b.id && p.sha256===b.sha256);
            if (!pkg || row) return c.json({detail:'Package unavailable'},404);
            const limits = await planLimitsForCaller(t=>storeFor(t).getEffectiveLimits(),tenant,principalRole(c));
            if (limits && engineCapExceeded(limits,(await store.listEdgeResources('engine')).length))
                return c.json({detail:'Edge Engine limit reached'},403);
            const module = 'url' in pkg ? await artifact(await guardedExternalFetch(fetcher,pkg.url),pkg.sha256) : await release(pkg.sha256);
            if(!module)return unavailable();
            const sub = (await cf('/subdomain'))?.subdomain;
            if (!sub || !/^[a-z0-9-]{1,63}$/.test(sub)) throw Error('subdomain');
            const url = 'https://'+name+'.'+sub+'.workers.dev/mcp';
            const token = crypto.randomUUID()+crypto.randomUUID();
            const encrypted = await seal({token,auth_type:'bearer',slug:pkg.id,category:'managed-cloudflare',
                marketplace:central?{sha256:pkg.sha256}:undefined,
                binding:JSON.stringify([tenant,id,url]),managedWorker:{provider,account:accountId,name,sha256:pkg.sha256}});
            if (!encrypted) throw Error('cipher');
            const form = new FormData();
            form.set('metadata',new Blob([JSON.stringify({main_module:'worker.mjs',compatibility_date:'2025-06-18',
                bindings:[{type:'secret_text',name:'MCP_KEY',text:token}]})],{type:'application/json'}),'metadata.json');
            form.set('worker.mjs',new Blob([gateway],{type:'application/javascript+module'}),'worker.mjs');
            form.set('package.mjs',module,'package.mjs');
            const now = new Date().toISOString();
            try {
                await cf(script,'PUT',form);
                await cf(script+'/subdomain','POST',JSON.stringify({enabled:true,previews_enabled:false}));
                let ready = false;
                for (const wait of [0,500,1500,3000,5000]) {
                    if (wait) await new Promise(resolve=>setTimeout(resolve,wait));
                    try {
                        const probe = await guardedExternalFetch(fetcher,url,{method:'POST',
                            headers:{authorization:'Bearer '+token,'content-type':'application/json'},
                            body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/list',params:{}})});
                        const rpc = await probe.json() as {id:string;jsonrpc:string;result?:{tools?:{name:string}[]}};
                        const tools = rpc.result?.tools;
                        if (probe.ok && rpc.id===id && rpc.jsonrpc==='2.0' && Array.isArray(tools) && tools.length &&
                            tools.every(t=>typeof t.name==='string' && /^[\w.-]{1,120}$/.test(t.name))) { ready=true; break; }
                    } catch { /* workers.dev may still be propagating */ }
                }
                if (!ready) throw Error('probe');
                await store.upsertEdgeResource({id,kind:'engine',name,provider:'cloudflare',status:'active',
                    config:JSON.stringify({url,edge_provider_id:provider,adapter_type:'mcp'})},now,true);
                await runner.exec('INSERT INTO mcp_servers (id, tenant_slug, name, url, transport, config, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
                    [id,tenant,pkg.title+' '+pkg.version,url,'streamable-http',encrypted,1,now,now]);
                return c.json({id,name,url},201);
            } catch {
                try { await cf(script,'DELETE'); await store.deleteEdgeResource(id); }
                catch { return c.json({detail:'Check Cloudflare for possible incomplete deployment '+name},502); }
                return c.json({detail:'Deployment failed and Worker was removed'},502);
            }
        } catch { return c.json({detail:'Check package integrity, account permissions and Worker status'},502); }
    });
}
