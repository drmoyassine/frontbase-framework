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
    z.strictObject({action:z.enum(['update','rollback']),server:z.uuid(),expected:digest,target:digest}),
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
    const response=await server.fetch(clean,{},ctx);
    const headers=new Headers(response.headers);
    headers.set('x-frontbase-release','DIGEST');
    return new Response(response.body,{status:response.status,headers});
} };`;

type Revision={sha256:string;version:string;paid?:boolean;workerVersion?:string};
type Installation=Revision & {local?:boolean;previous?:Revision};
function workerUpload(module:Blob,token:string,sha:string){
    const form = new FormData();
    form.set('metadata',new Blob([JSON.stringify({main_module:'worker.mjs',compatibility_date:'2025-06-18',
        bindings:[{type:'secret_text',name:'MCP_KEY',text:token}]})],{type:'application/json'}),'metadata.json');
    form.set('worker.mjs',new Blob([gateway.replace('DIGEST',sha)],{type:'application/javascript+module'}),'worker.mjs');
    form.set('package.mjs',module,'package.mjs');
    return form;
}
async function verifyWorker(fetcher:ApiFetch,url:string,token:string,id:string,sha:string){
    let ready = false;
    for (const wait of [0,500,1500,3000,5000]) {
        if (wait) await new Promise(resolve=>setTimeout(resolve,wait));
        try {
            const probe = await guardedExternalFetch(fetcher,url,{method:'POST',
                headers:{authorization:'Bearer '+token,'content-type':'application/json'},
                body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/list',params:{}})});
            const rpc = await probe.json() as {id:string;jsonrpc:string;result?:{tools?:{name:string}[]}};
            const tools = rpc.result?.tools;
            if (probe.ok && probe.headers.get('x-frontbase-release')===sha && rpc.id===id && rpc.jsonrpc==='2.0' && Array.isArray(tools) && tools.length &&
                tools.every(t=>typeof t.name==='string' && /^[\w.-]{1,120}$/.test(t.name))) { ready=true; break; }
        } catch { /* workers.dev may still be propagating */ }
    }
    if (!ready) throw Error('probe');
}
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
            const current=row?await read(row):undefined;
            const installed=current?.marketplace as Installation|undefined;
            const managed = current?.managedWorker as {provider:string; account:string; name:string}|undefined;
            if (b.action==='remove' && (!row?.is_active || !managed || managed.name!==name)) return c.json({detail:'Worker unavailable'},404);
            const central = b.action==='deploy' && b.central==='yes'
                ? (await centralCatalog(fetcher)).packages.find(p=>p.id===b.id && p.sha256===b.sha256) : undefined;
            if(b.action==='deploy' && b.central && !central)
                return c.json({detail:'Package unavailable or subscription required'},403);
            const provider = b.action==='deploy' ? b.provider : managed?.provider??'local';
            const release=async (hash:string)=>{
                try { return await artifact(await acquireRelease(host,runner,cipher,fetcher,hash,tenant),hash); }
                catch { return null; }
            };
            const unavailable=()=>c.json({detail:'Link Frontbase ID and check release availability and integrity.'},403);
            if(b.action==='deploy' && provider==='local'){
                if(central?.access==='paid' && !host.local)return unavailable();
                if(!central || !host.local || host.cloud || row)return c.json({detail:'Local target unavailable'},400);
                const bytes=await release(central.sha256);if(!bytes)return unavailable();
                const probe=await host.local(new Request('https://tools.invalid/mcp',{method:'POST',
                    body:JSON.stringify({jsonrpc:'2.0',method:'frontbase/install',id,params:{source:await bytes.text()},frontbase:{installation:id,sha256:central.sha256}})}));
                const data=await probe.json() as any;
                if(!probe.ok || data.id!==id || !data.result?.tools?.length)
                    return c.json({detail:'Frontbase Tools could not load this release. Check the local service.'},409);
                const url='frontbase://local/'+central.id+'/'+central.sha256;
                const config=await seal({slug:central.id,category:'managed-local',marketplace:{local:true,sha256:central.sha256,version:central.version,paid:central.access==='paid'},
                    binding:JSON.stringify([tenant,id,url])});
                if(!config)throw Error('cipher');
                const now=new Date().toISOString();
                await runner.exec('INSERT INTO mcp_servers (id, tenant_slug, name, url, transport, config, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
                    [id,tenant,central.title+' '+central.version,url,'streamable-http',config,1,now,now]);
                return c.json({id,url:'Frontbase Tools on this VPS'},201);
            }
            const account = provider==='local'?undefined:await store.getEdgeResource(provider);
            const config = account?.kind==='provider' && account.provider==='cloudflare'?await store.getEdgeResourceConfig(provider):undefined;
            const key = config?.api_token, accountId = config?.account_id;
            if(!installed?.local){
                if(!account || account.kind!=='provider' || account.provider!=='cloudflare')return c.json({detail:'Select a Cloudflare account'},404);
                if (typeof key!=='string' || !key || typeof accountId!=='string' || !/^[a-f0-9]{32}$/.test(accountId) ||
                    (managed && managed.account!==accountId)) return c.json({detail:'Check the Cloudflare account ID and Workers token'},409);
            }
            async function cf(path:string, method='GET', body?:FormData|string) {
                const res = await guardedExternalFetch(fetcher,'https://api.cloudflare.com/client/v4/accounts/'+accountId+'/workers'+path,{
                    method,headers:{authorization:'Bearer '+key,...(typeof body==='string' && {'content-type':'application/json'})},body,
                });
                const data = await res.json() as {success:boolean;result?:{subdomain?:string}};
                if (!res.ok || data.success!==true) throw Error('provider');
                return data.result;
            }
            if(b.action!=='deploy' && b.action!=='remove'){
                if(!row || !current || !installed || !row.is_active || installed.sha256!==b.expected)
                    return c.json({detail:'Refresh the installation before changing versions.'},409);
                if(Number((current.searchProposal as {expires:number}|undefined)?.expires)>Date.now())return c.json({detail:'Review or discard the pending proposal first.'},409);
                const pkg=(await centralCatalog(fetcher)).packages.find(p=>p.id===current.slug);
                if(!pkg)return unavailable();
                const next=b.action==='rollback'?installed.previous:
                    {sha256:pkg.sha256,version:pkg.version,paid:pkg.access==='paid',workerVersion:undefined};
                if(!next || next.sha256===installed.sha256 || next.sha256!==b.target)
                    return c.json({detail:'Release unavailable or already installed.'},409);
                const bytes=b.action==='update'?await release(next.sha256):undefined;
                if(b.action==='update'&&!bytes)return unavailable();
                if(b.action==='rollback'&&!(await acquireRelease(host,runner,cipher,fetcher,pkg.sha256,tenant,true)).ok)
                    return unavailable();
                const previous={sha256:installed.sha256,version:installed.version,paid:installed.paid,workerVersion:undefined as string|undefined};
                const url=installed.local?'frontbase://local/'+pkg.id+'/'+next.sha256:String(row.url);
                const now=new Date().toISOString();
                const persist=async(active:number)=>{
                    const encrypted=await seal({...current,marketplace:{...next,paid:pkg.access==='paid'||next.paid,local:installed.local,previous},
                        managedWorker:managed?{...managed,sha256:next.sha256}:undefined,binding:JSON.stringify([tenant,id,url])});
                    if(!encrypted||await runner.exec('UPDATE mcp_servers SET is_active=1,name=?,url=?,config=?,updated_at=? WHERE tenant_slug=? AND id=? AND config=? AND is_active=?',
                        [pkg.title+' '+next.version,url,encrypted,now,tenant,id,row.config,active])!==1)throw Error('changed');
                };
                if(installed.local){
                    if(host.cloud||!host.local)return unavailable();
                    const send=(method:string,sha256:string,params={})=>host.local!(new Request('https://tools.invalid/mcp',{method:'POST',
                        body:JSON.stringify({jsonrpc:'2.0',id,method,params,frontbase:{installation:id,sha256}})}));
                    const probe=await send(bytes?'frontbase/install':'tools/list',next.sha256,bytes?{source:await bytes.text()}:{});
                    const data=await probe.json() as any;
                    if(!probe.ok||data.id!==id||!data.result?.tools?.length)throw Error('probe');
                    await persist(1);
                    const stale=installed.previous?.sha256;
                    if(stale && stale!==next.sha256)await send('frontbase/remove',stale).catch(()=>undefined);
                    return c.json({version:next.version});
                }
                if(!managed||managed.name!==name||typeof current.token!=='string')return unavailable();
                const deployments=script+'/deployments';
                const history=await cf(deployments) as {deployments?:{versions?:{percentage:number;version_id:string}[]}[]};
                const live=history.deployments?.[0]?.versions;
                if(live?.length!==1||live[0]?.percentage!==100||!z.uuid().safeParse(live[0].version_id).success)
                    return c.json({detail:'Cannot safely replace this Worker deployment.'},409);
                previous.workerVersion=live[0].version_id;
                const restore=(version_id:string)=>cf(deployments,'POST',JSON.stringify({strategy:'percentage',versions:[{version_id,percentage:100}]}));
                if(!bytes && !next.workerVersion)return unavailable();
                if(await runner.exec('UPDATE mcp_servers SET is_active=0 WHERE tenant_slug=? AND id=? AND config=? AND is_active=1',[tenant,id,row.config])!==1)
                    return c.json({detail:'Update in progress'},409);
                try{
                    if(bytes)await cf(script,'PUT',workerUpload(bytes,current.token,next.sha256));
                    else await restore(next.workerVersion!);
                    await verifyWorker(fetcher,url,current.token,id,next.sha256);
                    await persist(0);
                    return c.json({version:next.version});
                }catch{
                    await restore(previous.workerVersion);
                    await verifyWorker(fetcher,url,current.token,id,previous.sha256);
                    await runner.exec('UPDATE mcp_servers SET is_active=1 WHERE tenant_slug=? AND id=? AND config=?',[tenant,id,row.config]);
                    return c.json({detail:'Update failed. Previous version restored.'},502);
                }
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
                marketplace:central?{sha256:pkg.sha256,version:pkg.version,paid:central.access==='paid'}:undefined,
                binding:JSON.stringify([tenant,id,url]),managedWorker:{provider,account:accountId,name,sha256:pkg.sha256}});
            if (!encrypted) throw Error('cipher');
            const form=workerUpload(module,token,pkg.sha256);
            const now = new Date().toISOString();
            try {
                await cf(script,'PUT',form);
                await cf(script+'/subdomain','POST',JSON.stringify({enabled:true,previews_enabled:false}));
                await verifyWorker(fetcher,url,token,id,pkg.sha256);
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
