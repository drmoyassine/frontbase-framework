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
const grant=z.object({revision:z.number().int().min(0),paths:z.array(path).max(12),tasks:z.boolean(),enabled:z.boolean()}).strict();
const policy=z.object({revision:z.number().int().min(0),codes:z.array(z.enum(['missing','availability','latency','discovery','referrer'])).max(5),
    until:z.string().datetime().nullable(),budget:z.number().int().min(0).max(5)}).strict();
type Outcome={when:string;actor:string;event:string};
const query=z.object({path,fields:z.array(z.enum(['title','description'])).min(1).max(2)}).strict();
type Review={code:string;title:string;evidence:string;action:string};
type Config=z.infer<typeof grant>&{tokenHash?:string;origin?:string;log:Outcome[];automation:Omit<z.infer<typeof policy>,'revision'>;queue:Review[]};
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

export function registerInsightAdmin(app:App,db:DbRunner,read:(tenant:string)=>Promise<{findings:Review[];truncated:boolean}>){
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
        if(body.action==='publish'){
            const g=grant.safeParse(body.input);
            if(!g.success||g.data.enabled&&(!origin.startsWith('https://')||!g.data.paths.length||
                new Set(g.data.paths).size!==g.data.paths.length))return c.json({detail:'Use HTTPS and 1–12 distinct public paths ending in /.'},422);
            const enabled=g.data.enabled;
            const token=enabled&&g.data.tasks?crypto.randomUUID()+crypto.randomUUID():null;
            return changed({...g.data,origin,paths:enabled?g.data.paths:[],tasks:!!token,tokenHash:token?await hash(token):undefined},
                enabled?'Published '+g.data.paths.length+' public sources. Previous task key revoked.':'Publishing disabled. Sources and task key cleared.',{token});
        }
        if(body.action==='policy'){
            const p=policy.safeParse(body.input);
            if(!p.success)return c.body(null,422);
            const {until,codes,budget}=p.data;
            if(budget&&(!codes.length||!until||Date.parse(until)<=Date.now()||Date.parse(until)>Date.now()+7*86400000))
                return c.json({detail:'Choose categories and an expiry within seven days.'},422);
            return changed({automation:{until,codes,budget}},budget?'Approved up to '+budget+' private reviews through '+until+' for '+codes.join(', '):'Automation stopped');
        }
        if(body.action==='rollback')return changed({queue:[],automation:empty.automation},'Private reviews cleared and automation stopped');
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
        return c.json({version:1,scope:'Public metadata only',formats:['json','markdown'],pageSize:3,
            sources:root+'/sources',...(cfg.tasks&&{lookup:root+'/lookup',authorization:'Bearer',timeoutMs:8000})});
    });
    async function project(tenant:string,cfg:Config,location:string,signal:AbortSignal){
        const response=await read(tenant,new Request(cfg.origin+location,{signal}));
        if(response?.status!==200)return null;
        const data=await response.json() as Record<string,string>;
        if(!data.canonical||new URL(data.canonical).pathname!==location||!data.title||!data.description)return null;
        return {canonical:data.canonical,locale:data.locale,title:data.title.slice(0,240),description:data.description.slice(0,900)};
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
                return c.body(items.map(i=>'## '+escape(i.title)+'\n\n'+escape(i.description)+'\n\n'+i.canonical).join('\n\n'));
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
        const at=new Date().toISOString();
        const key='vu:task:'+await hash(cfg.tokenHash+id);
        await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key>=? AND key<? AND updated_at<?',[tenant,'vu:task:','vu:task;',new Date(Date.now()-86400000).toISOString()]);
        const claimed=await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[tenant,key,'started',at]);
        if(claimed!==1)return c.body(null,409);
        let outcome='failed';
        try{
            const item=await deadline(c.req.raw,signal=>project(tenant,cfg,input.data.path,signal));
            if(!item||(await state(db,tenant)).raw!==raw)return c.body(null,404);
            outcome='completed';
            return c.json({canonical:item.canonical,locale:item.locale,readAt:at,fields:Object.fromEntries(input.data.fields.map(k=>[k,item[k]]))});
        }catch{return c.body(null,503)}
        finally{await db.exec('UPDATE settings SET value=? WHERE tenant_slug=? AND key=?',[outcome,tenant,key])}
    });
}
