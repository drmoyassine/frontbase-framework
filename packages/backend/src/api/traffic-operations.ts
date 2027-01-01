import {z} from 'zod';
import type {Hono} from 'hono';
import type {ConsoleAuthVars} from '../mw/auth.js';
import {bodyLimit} from 'hono/body-limit';
import {rateLimitGuard,type DbRunner} from '@frontbase/edge-infra';
import {createD1RateLimitCache} from './rate-limit-store.js';
import type {analyze} from './traffic-analysis.js';

type App=Hono<{Variables:ConsoleAuthVars}>;
const root='/api/frontagent/discovery';
const path=z.string().max(240).regex(/^\/(?:[a-zA-Z0-9_-]+\/)*$/).refine(p=>!/^\/(api|admin|static|frontbase-admin|frontbase-setup|auth|login|logout|preview|builder)(\/|$)/i.test(p));
const viewGrant=z.object({path,component:z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    fields:z.array(z.string().regex(/^[A-Za-z_][A-Za-z_0-9]{0,63}$/).refine(k=>!['__proto__','constructor','prototype','id'].includes(k))).min(1).max(8)}).strict();
const grant=z.object({recordCheck:z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),record:viewGrant.optional(),revision:z.number().int().min(0),paths:z.array(path).max(12),tasks:z.boolean(),compare:z.boolean().optional(),enabled:z.boolean()}).strict();
const policy=z.object({revision:z.number().int().min(0),codes:z.array(z.enum(['missing','availability','latency','discovery','referrer'])).max(5),
    until:z.string().datetime().nullable(),budget:z.number().int().min(0).max(5)}).strict();
type Outcome={when:string;actor:string;event:string};
const query=z.union([z.object({path,compareWith:path.optional(),fields:z.array(z.enum(['title','description'])).min(1).max(2)}).strict(),
    z.object({path,recordId:z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)}).strict()]);
type Review={code:string;title:string;evidence:string;action:string};
type Config=z.infer<typeof grant>&{repair?:Repair;tokenHash?:string;origin?:string;log:Outcome[];automation:Omit<z.infer<typeof policy>,'revision'>;queue:Review[]};
const empty:Config={revision:0,enabled:false,tasks:false,paths:[],log:[],automation:{codes:[],until:null,budget:0},queue:[]};
const field='vu:channels:v1';
async function state(db:DbRunner,tenant:string){
    const [row]=await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[tenant,field]);
    const raw=row?.value;
    const cfg:Config=raw?JSON.parse(String(raw)):empty;
    const save=async(patch:Partial<Config>,actor:string,event:string)=>{
        const at=new Date().toISOString(),log=[{when:at,actor,event},...cfg.log].slice(0,30);
        const next={...cfg,...patch,revision:cfg.revision+1,log};
        const changes=raw?await db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=?',[JSON.stringify(next),at,tenant,field,raw]):
            await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[tenant,field,JSON.stringify(next),at]);
        return changes===1;
    };
    return {cfg,save,raw};
}
async function hash(text:string){
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
}
export function previewQueue(cfg:Config,findings:ReturnType<typeof analyze>,now:number){
    const p=cfg.automation;
    if(!p.until||Date.parse(p.until)<=now||!p.budget)return [];
    return findings.filter(f=>p.codes.some(code=>code===f.code)&&!cfg.queue.some(q=>f.code===q.code)).slice(0,Math.min(p.budget,5-cfg.queue.length));
}

export function registerInsightAdmin(app:App,db:DbRunner,read:(tenant:string)=>Promise<{findings:Review[];truncated:boolean}>,resolve?: (tenant:string,req:Request,audit?:boolean)=>Promise<Response|null>){
    const url='/api/visitors/operations';
    app.get(url,async c=>{
        const tenant=c.get('tenant'),{cfg}=await state(db,tenant);
        const {tokenHash:_,...safe}=cfg;
        return c.json(safe);
    });
    app.post(url,bodyLimit({maxSize:6000}),async c=>{
        const tenant=c.get('tenant'),{cfg,save}=await state(db,tenant);
        const body=await c.req.json().catch(()=>null);
        if(!body||typeof body!=='object'||!body.input||typeof body.input!=='object')return c.body(null,400);
        if(body.input.revision!==cfg.revision)return c.json({detail:'Refresh before continuing.'},409);
        const origin=new URL(c.req.url).origin;
        if(c.req.header('origin')!==origin)return c.body(null,403);
        const user=c.get('principal')!.user as {id?:string;sub?:string};
        const actor=String(user.id??user.sub??'administrator');
        const changed=async(patch:Partial<Config>,message:string,output:object={})=>
            await save(patch,actor,message)?c.json({ok:true,...output}):c.json({detail:'Refresh and retry.'},409);
        if(body.action==='audit-page'){
            const parsed=z.object({revision:z.number(),path}).strict().safeParse(body.input);
            if(!parsed.success||!resolve)return c.json({detail:'Enter one published path ending in /.'},422);
            try{
                // Only this tenant's public projection, without cookies, credentials or arbitrary URLs.
                const location=parsed.data.path;
                const res=await resolve(tenant,new Request(origin+location,{signal:AbortSignal.timeout(8000)}),true);
                if(!res||res.status===404)return c.json({detail:'No public indexable page at this path.'},404);
                if(res.status!==200)return c.json({detail:'Public page could not be verified.'},503);
                const doc=await res.json() as {canonical:string;locale:string;title:string;description:string;
                    image:boolean;structured:boolean;alternates:string[];multilingual:boolean};
                const issues:string[]=[];
                const canonical=new URL(doc.canonical);
                if(canonical.pathname!==location||canonical.search||canonical.hash)issues.push('Check the canonical path for this language.');
                if(!doc.title.trim())issues.push('Add a descriptive title.');
                if(!doc.description.trim()||doc.description===doc.title||doc.description.startsWith(doc.title+' · '))
                    issues.push('Write a distinct summary in the page language.');
                if(!doc.image)issues.push('Add a share image.');
                if(!doc.structured)issues.push('Review structured data.');
                if(doc.multilingual&&!doc.alternates.includes(doc.locale))issues.push('Review language alternates and indexability.');
                return c.json({checkedAt:new Date().toISOString(),locale:doc.locale,canonical:doc.canonical,
                    title:doc.title.slice(0,240),description:doc.description.slice(0,900),alternates:doc.alternates,issues});
            }catch{return c.json({detail:'Metadata unavailable. Retry the check.'},503)}
        }
        if(body.action==='check-repair'||body.action==='arm'){
            if(body.action==='arm'&&!['owner','master_admin','tenant_admin'].includes(String(c.get('principal')?.user?.role)))return c.json({detail:'Owner authorization required.'},403);
            const parsed=replacement.safeParse(body.input);
            if(!resolve||!parsed.success||!origin.startsWith('https://'))return c.json({detail:'Use HTTPS, exact paths ending in / and a valid budget.'},422);
            const {source,target,hours}=parsed.data;
            if(source===target||source==='/')return c.json({detail:'Choose a missing non-root path and a different destination.'},422);
            const check=(request:Request)=>resolve(tenant,request);
            try{
                const src=await check(new Request(origin+source,{signal:AbortSignal.timeout(4000)}));
                if(src?.status!==404||!await publicTarget(check,origin,target))
                    return c.json({detail:'Source must be missing and target must be an indexable canonical page on this origin.'},422);
            }catch{return c.json({detail:'Live verification unavailable. No change applied.'},503)}
            if(body.action==='check-repair')return c.json({simulation:true});
            if(cfg.repair)return c.json({detail:'Stop the existing redirect before replacing it.'},409);
            const until=new Date(Date.now()+hours*3600000).toISOString();
            return changed({repair:{...parsed.data,origin,until,served:0,seen:0}},'Armed 302 '+source+' → '+target+' through '+until);
        }
        if(body.action==='stop-repair')return changed({repair:undefined},'Redirect removed. Original routing restored.');
        if(body.action==='publish'){
            const g=grant.safeParse(body.input);
            if(!g.success||g.data.enabled&&(!origin.startsWith('https://')||!g.data.paths.length||
                new Set(g.data.paths).size!==g.data.paths.length))return c.json({detail:'Use HTTPS and 1–12 distinct public paths ending in /.'},422);
            const enabled=g.data.enabled;
            if(g.data.record&&(!enabled||!g.data.tasks||!g.data.paths.includes(g.data.record.path)||
                !['owner','master_admin','tenant_admin'].includes(String(c.get('principal')?.user?.role))))
                return c.json({detail:'An owner must approve a listed page and authenticated lookup.'},403);
            if(g.data.record){
                const {record,recordCheck}=g.data;
                const check=(r:Request)=>resolve!(tenant,r);
                const url=origin+record.path;
                try{
                    const page=resolve&&await check(new Request(url));
                    if(!recordCheck||page?.status!==200||(await page.json() as {canonical?:string}).canonical!==url||
                       !await approvedRecord(check,url,record,recordCheck,AbortSignal.timeout(8000)))
                        return c.json({detail:'Check the public page, viewed-record policy, sample ID and field permissions.'},422);
                }catch{return c.json({detail:'Unable to verify the public view.'},503)}
            }
            const token=enabled&&g.data.tasks?crypto.randomUUID()+crypto.randomUUID():null;
            return changed({...g.data,recordCheck:undefined,record:g.data.record,origin,paths:enabled?g.data.paths:[],tasks:!!token,compare:!!token&&!!g.data.compare,tokenHash:token?await hash(token):undefined},
                enabled?'Published '+g.data.paths.length+' public sources. Previous task key revoked.':'Publishing disabled. Sources and task key cleared.',{token});
        }
        if(body.action==='policy'){
            const p=policy.safeParse(body.input);
            if(!p.success)return c.body(null,422);
            const {until,codes,budget}=p.data;
            if(budget&&(!codes.length||!until||Date.parse(until)<=Date.now()||Date.parse(until)>Date.now()+7*86400000))
                return c.json({detail:'Choose categories and an expiry within seven days.'},422);
            return changed({automation:{until,codes,budget},...(!budget?{repair:undefined}:{})},budget?'Approved up to '+budget+' private reviews through '+until+' for '+codes.join(', '):'Automation stopped');
        }
        if(body.action==='rollback')return changed({repair:undefined,queue:[],automation:empty.automation},'Private reviews cleared and automation stopped');
        if(['simulate','run'].includes(body.action)){
            const report=await read(tenant);
            if(report.truncated)return c.json({detail:'Incomplete data. Approval withheld.'},409);
            const items=previewQueue(cfg,report.findings,Date.now());
            if(body.action==='simulate'||!items.length)return c.json({items});
            return changed({queue:[...cfg.queue,...items],automation:{...cfg.automation,budget:cfg.automation.budget-items.length}},
                'Opened private reviews for '+items.map(i=>i.code).join(', '),{items});
        }
        return c.body(null,400);
    });
}

export function registerDiscovery(app:App,db:DbRunner,tenantFor:(req:Request)=>Promise<string|undefined>,
        read:(tenant:string,req:Request)=>Promise<Response|null>){
    const cache=createD1RateLimitCache(db,60);
    app.use(root+'/*',async(c,next)=>{
        c.header('Cache-Control','no-store');c.header('X-Robots-Tag','noindex');c.header('X-Content-Type-Options','nosniff');
        const tenant=await tenantFor(c.req.raw);
        if(!tenant||c.req.header('X-Project-Id')||c.req.header('X-Preview-Token'))return c.body(null,404);
        c.set('tenant',tenant);
        const denial=await rateLimitGuard({limit:40,windowSeconds:60,cache},{tenant:'discovery:'+tenant,
            user:{id:'shared',email:'',name:'',firstName:'',lastName:'',role:'visitor'}});
        if(denial)return c.json(denial.body,denial.status);
        return next();
    });
    app.get(root+'/card',async c=>{
        const {cfg}=await state(db,c.get('tenant'));
        if(!cfg.enabled||cfg.origin!==new URL(c.req.url).origin)return c.body(null,404);
        return c.json({version:1,scope:cfg.record?'Public metadata and granted public records':'Public metadata only',formats:['json','markdown'],pageSize:3,
            sources:root+'/sources',...(cfg.tasks&&{lookup:root+'/lookup',authorization:'Bearer',timeoutMs:8000,fields:['title','description'],comparison:!!cfg.compare,...(cfg.record&&{recordLookup:{path:cfg.record.path,fields:cfg.record.fields}})})});
    });
    async function project(tenant:string,cfg:Config,location:string,signal:AbortSignal){
        const response=await read(tenant,new Request(cfg.origin+location,{signal}));
        if(response?.status!==200)return null;
        const data=await response.json() as Record<string,string>;
        if(data.canonical!==cfg.origin+location||!data.locale||!data.title?.trim()||!data.description?.trim())return null;
        return {canonical:data.canonical,locale:data.locale,readAt:new Date().toISOString(),title:data.title.slice(0,240),description:data.description.slice(0,900)};
    }
    const deadline=async<T,>(req:Request,fn:(s:AbortSignal)=>Promise<T>)=>{
        const signal=AbortSignal.any([req.signal,AbortSignal.timeout(8000)]);
        signal.throwIfAborted();
        const stopped=new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout')),{once:true}));
        return Promise.race([fn(signal),stopped]);
    };
    app.get(root+'/sources',async c=>{
        const tenant=c.get('tenant'),{cfg,raw}=await state(db,tenant);
        if(!cfg.enabled||cfg.origin!==new URL(c.req.url).origin)return c.body(null,404);
        const p=z.object({offset:z.coerce.number().int().min(0).max(11).default(0),format:z.enum(['markdown','json']).default('json')}).strict().safeParse(c.req.query());
        if(!p.success)return c.body(null,400);
        const start=p.data.offset;
        try{
            const items=await deadline(c.req.raw,async signal=>{
                const out=[];
                for(const path of cfg.paths.slice(start,start+3)){
                    signal.throwIfAborted();
                    const doc=await project(tenant,cfg,path,signal);
                    if(doc)out.push(doc);
                }
                return out;
            });
            if((await state(db,tenant)).raw!==raw)return c.body(null,409);
            const next=start+3<cfg.paths.length?start+3:null;
            if(p.data.format==='markdown'){
                const escape=(s:string)=>s.replace(/[\r\n]/g,' ').replace(/[^\p{L}\p{N} .,،-]/gu,' ');
                c.header('Content-Type','text/markdown; charset=utf-8');
                if(next)c.header('Link','<'+root+'/sources?format=markdown&offset='+next+'>; rel="next"');
                return c.body(items.map(i=>'## '+escape(i.title)+'\n\n'+escape(i.description)+'\n\n'+escape(i.locale)+' · '+i.readAt+'\n\n'+i.canonical).join('\n\n'));
            }
            return c.json({version:1,readAt:new Date().toISOString(),items,next});
        }catch{return c.body(null,503)}
    });
    app.post(root+'/lookup',bodyLimit({maxSize:1500}),async c=>{
        const tenant=c.get('tenant'),{cfg,raw}=await state(db,tenant);
        if(!cfg.enabled||cfg.origin!==new URL(c.req.url).origin||!cfg.tasks||!cfg.tokenHash)return c.body(null,404);
        const bearer=c.req.header('authorization')??'';
        if(!/^Bearer [a-f0-9-]{72}$/.test(bearer)||await hash(bearer.slice(7))!==cfg.tokenHash)return c.body(null,403);
        const input=query.safeParse(await c.req.json().catch(()=>null));
        const id=c.req.header('idempotency-key');
        if(!input.success||!id||!z.string().uuid().safeParse(id)||!cfg.paths.includes(input.data.path))return c.body(null,400);
        const job=input.data;
        if('recordId' in job&&(!cfg.record||cfg.record.path!==job.path))return c.body(null,403);
        const other='compareWith' in job?job.compareWith:undefined;
        if(other&&(!cfg.compare||!cfg.paths.includes(other)||other===input.data.path))return c.body(null,403);
        const at=new Date().toISOString();
        const key='vu:task:'+await hash(cfg.tokenHash+id);
        await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key>=? AND key<? AND updated_at<?',[tenant,'vu:task:','vu:task;',new Date(Date.now()-86400000).toISOString()]);
        const claimed=await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[tenant,key,'started',at]);
        if(claimed!==1)return c.body(null,409);
        let outcome='failed';
        try{
            if('recordId' in job){
                const row=await deadline(c.req.raw,async signal=>{
                    const page=await project(tenant,cfg,job.path,signal);
                    if(!page||page.canonical!==cfg.origin+job.path)return null;
                    const item=await approvedRecord(r=>read(tenant,r),page.canonical,cfg.record!,job.recordId,signal);
                    if(!item||item.locale!==page.locale)return null;
                    return {canonical:page.canonical,locale:page.locale,readAt:new Date().toISOString(),recordId:job.recordId,fields:item.fields};
                });
                if(!row||(await state(db,tenant)).raw!==raw)return c.body(null,404);
                outcome='completed';
                return c.json(row);
            }
            const rows=await deadline(c.req.raw,async signal=>{
                const rows=[];
                for(const loc of other?[input.data.path,other]:[input.data.path]){
                    signal.throwIfAborted();
                    const item=await project(tenant,cfg,loc,signal);
                    if(!item)return null;
                    rows.push({canonical:item.canonical,locale:item.locale,readAt:item.readAt,fields:Object.fromEntries(job.fields.map(k=>[k,item[k]]))});
                }
                return rows;
            });
            if(!rows||(await state(db,tenant)).raw!==raw)return c.body(null,404);
            outcome='completed';
            return c.json(other?{sources:rows,different:job.fields.filter(k=>rows[0]!.fields[k]!==rows[1]!.fields[k])}:rows[0]);
        }catch{return c.body(null,503)}
        finally{await db.exec('UPDATE settings SET value=? WHERE tenant_slug=? AND key=?',[outcome,tenant,key])}
    });
}

// An owner arms a single exact-path policy. The limit counts successful
// temporary redirects. A collision with stop, rollback or another claim fails closed.
const replacement=z.object({revision:z.number().int().min(0),source:path,target:path,after:z.number().int().min(1).max(100),
    limit:z.number().int().min(1).max(250),hours:z.number().int().min(1).max(168)}).strict();
type Repair=z.infer<typeof replacement>&{origin:string;until:string;seen:number;served:number};
type Resolve=(request:Request)=>Promise<Response|null>;
async function publicTarget(read:Resolve,origin:string,target:string){
    const response=await read(new Request(origin+target,{signal:AbortSignal.timeout(4000)}));
    if(response?.status!==200)return false;
    const doc=await response.json() as {canonical?:string};
    return doc.canonical===origin+target;
}
export async function replaceMissing(db:DbRunner,tenant:string,request:Request,read:Resolve){
    const url=new URL(request.url);
    if(url.protocol!=='https:'||url.search||request.method!=='GET'||request.headers.has('cookie')||
        request.headers.has('authorization')||!path.safeParse(url.pathname).success)return;
    const {cfg,save}=await state(db,tenant);
    const r=cfg.repair;
    if(!r||r.origin!==url.origin||r.source!==url.pathname||Date.parse(r.until)<=Date.now()||r.served>=r.limit)return;
    const next={...r,seen:r.seen+1};
    if(next.seen<r.after){
        await save({repair:next},'policy','Observed missing path '+r.source);
        return;
    }
    if(!await publicTarget(read,r.origin,r.target)||Date.parse(r.until)<=Date.now())return;
    next.served++;
    if(!await save({repair:next},'policy','Temporary redirect '+r.source+' → '+r.target+' ('+next.served+'/'+r.limit+')'))return;
    return new Response(null,{status:302,headers:{Location:r.target,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
}

// An agent cannot construct a source, filter or select list. Consult the existing
// anonymous records projection on every read. A normal unfiltered list is never accepted.
export async function approvedRecord(read:Resolve,url:string,grant:z.infer<typeof viewGrant>,id:string,signal:AbortSignal){
    const query={componentId:grant.component,page:0,pageSize:1,sortColumn:'id',direction:'asc',filters:[{column:'id',op:'in',value:[id]}]};
    const res=await read(new Request(url,{signal,headers:{'X-Frontbase-List':encodeURIComponent(JSON.stringify(query)),'X-Frontbase-Offline':'records-v1'}}));
    if(res?.status!==200||res.headers.get('X-Frontbase-Offline')!=='records-v1')return null;
    const data=await res.json() as {locale:string;records:{id:string;values:Record<string,unknown>}[];grant:{component:string;path:string;coverage:string}};
    if(data.grant?.component!==grant.component||data.grant.path!==grant.path||data.grant.coverage!=='viewed'||data.records?.length!==1)return null;
    const row=data.records[0]!;
    if(row.id!==id||!grant.fields.every(k=>Object.hasOwn(row.values,k)))return null;
    const fields=Object.fromEntries(grant.fields.map(k=>[k,row.values[k]]));
    if(new TextEncoder().encode(JSON.stringify(fields)).length>8192)return null;
    return {locale:data.locale,fields};
}
