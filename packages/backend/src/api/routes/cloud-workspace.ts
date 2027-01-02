import type {Hono} from 'hono';
import {bodyLimit} from 'hono/body-limit';
import {z} from 'zod';
import {WORKSPACE_SCREENS} from '@frontbase/agent/control-plane';
import type {DbRunner} from '@frontbase/edge-infra';
import {browserModel,nanoModel} from '@frontbase/agent/browser-models';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import {resolveCloudProject,workspaceManager} from '../../db/cloud-projects.js';
import type {KeyValueStore} from '../store.js';
import {registerWorkspaceAgentProfile} from './workspace-agent-profile.js';
import {workspacePreference,workspaceMessages,type WorkspaceAI} from './workspace-models.js';
import {runHostedWorkspaceHarness,workspaceModelStream,normalizeWorkspaceTextStream} from './workspace-harness.js';

type App=Hono<{Variables:ConsoleAuthVars}>;
type Target={id:string;kind:'docker'|'remote';model:string;binding:WorkspaceAI};
type Project={tenant:string;project:string;editors:string[];generation:string;targets?:Target[]};
export type CloudWorkspace={projects:Project[];browserDefault?:boolean};
// Parse host configuration once. A missing binding never enables another provider.
const identifier=z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/);
const modelName=z.string().regex(/^[a-zA-Z0-9_@./:-]{1,200}$/);
const assignments=z.array(z.object({
    tenant:identifier,project:identifier,editors:z.array(identifier).max(100).default([]),
    generation:identifier,dockerModel:modelName.optional(),workersModel:modelName.optional(),
}).strict()).max(256);
export function cloudWorkspacePilot(json?:string,workers?:WorkspaceAI,docker?:{fetch:(request:Request)=>Promise<Response>},browserDefault=false):CloudWorkspace|undefined{
    if(json===undefined&&browserDefault)return {projects:[],browserDefault};
    if(!json)return;
    let raw:unknown;
    try{raw=JSON.parse(json);}catch{return;}
    const parsed=assignments.safeParse(raw);
    if(!parsed.success||!parsed.data.length)return;
    return {browserDefault,projects:parsed.data.map(({workersModel,dockerModel,...scope})=>{
        const targets:Target[]=[];
        if(workersModel&&typeof workers?.run==='function'&&!workers.hosted){
            targets.push({id:'assigned-workers',model:workersModel,kind:'remote',binding:workers});
        }
        if(dockerModel&&typeof docker?.fetch==='function'){
            targets.push({id:'assigned-docker',model:dockerModel,kind:'docker',binding:{
                hosted:true,acceptsAbortSignal:true,async run(model,input,signal){
                    const response=await docker.fetch(new Request('https://inference.internal/v1/chat/completions',{
                        method:'POST',signal,redirect:'error',headers:{'content-type':'application/json'},
                        body:JSON.stringify({...input,model,chat_template_kwargs:{enable_thinking:false}}),
                    }));
                    if(!response.ok||!response.body||!response.headers.get('content-type')?.startsWith('text/event-stream')){
                        await response.body?.cancel();
                        throw Error('Invalid inference response');
                    }
                    return response.body;
                },
            }});
        }
        return {...scope,targets};
    })};
}
const base='/api/workspace-agent';
const device='browser-cpu-wasm';
const hosted=z.object({source:z.string(),model:z.string(),harness:z.literal(true),
    messages:workspaceMessages,screen:z.enum(WORKSPACE_SCREENS).optional(),consent:z.literal(true)}).strict();

// Bindings come from the host. Never resolve a connector URL or a project namespace from a turn.
export function registerCloudWorkspace(app:App,db:DbRunner,kv:(namespace:string)=>KeyValueStore,
    now:()=>string,policy:CloudWorkspace) {
    async function resolve(principal:ConsoleAuthVars['principal'],request:Request) {
        const user=principal.user as {id?:string;sub?:string;role?:string;impersonated?:boolean}|null;
        const actor=user?.id??user?.sub, project=request.headers.get('X-Project-Id');
        if(!principal.tenant||!actor||!project||user?.impersonated||principal.tenant==='_root'||user?.role==='master_admin'||user?.role==='master')return;
        const scope=await resolveCloudProject(db,principal,project);
        const matches=policy.projects.filter(p=>p.tenant===principal.tenant&&p.project===project);
        if(!scope||matches.length>1)return;
        const manage=workspaceManager(user?.role)&&workspaceManager(scope.role);
        // Only project managers can start without a grant. Explicit entries always win.
        const starter=matches.length===0&&policy.browserDefault===true&&manage;
        const entry:Project|undefined=matches[0]??(starter?{tenant:principal.tenant,project,editors:[],generation:'browser-default-v1'}:undefined);
        if(!entry?.generation)return;
        if(!manage&&!(scope.role==='editor'&&entry.editors.includes(actor)))return;
        const targets=entry.targets??[];
        if(new Set(targets.map(t=>t.id)).size!==targets.length||
            targets.some(t=>!/^assigned-[a-z0-9-]{1,52}$/.test(t.id)||!t.model||!!t.binding.hosted!==(t.kind==='docker')))return;
        const grant=JSON.stringify([scope.namespace,actor,scope.role,entry.generation,
            targets.map(t=>[t.id,t.kind,t.model])]);
        return {actor,starter,grant,role:scope.role,manage,targets,namespace:scope.namespace};
    }
    type Access=NonNullable<Awaited<ReturnType<typeof resolve>>>;
    const sessions=new WeakMap<object,Access>();
    const access=(r:object)=>sessions.get(r)!;
    app.use(base+'/*',async(c,next)=>{
        c.header('Cache-Control','private, no-store');
        const scope=await resolve(c.get('principal'),c.req.raw);
        if(!scope||scope.namespace!==c.get('tenant'))return c.json({detail:'Agent unavailable in this project.'},403);
        const path=c.req.path;
        const editorAccess=(c.req.method==='GET'&&(path===base||path===base+'/profile'))||
            (c.req.method==='POST'&&[base+'/chat',base+'/profile/tool',base+'/profile/verify'].includes(path))||
            (c.req.method==='PUT'&&path===base+'/selection');
        if(!scope.manage&&(!editorAccess||c.req.query('catalogue')!==undefined))
            return c.json({detail:'Manager access required.'},403);
        sessions.set(c,scope);
        return next();
    });
    registerWorkspaceAgentProfile(app,kv,now,db,{
        discover:async()=>[],call:async()=>{throw Error('Connector unavailable');},
    },undefined,undefined,undefined,{path:base+'/profile',access});
    const pref=(actor:string)=>'cloud-agent-model-v1:'+actor;
    app.get(base,async c=>{
        const {actor,targets,manage}=access(c);
        const saved=await kv(c.get('tenant')).getJson<z.infer<typeof workspacePreference>|null>(pref(actor),null);
        const sources=targets.map(t=>({id:t.id,provider:'binding',kind:'CPU',model:t.model,
            hosted:t.kind==='docker',name:(t.kind==='docker'?'Docker':'Remote')+' · '+t.model}));
        const valid=!saved||saved.source===device||targets.some(t=>t.id===saved.source&&t.model===saved.model);
        // A removed assignment never reveals its old model or switches to another destination.
        return c.json({sources,manage,selection:valid?saved??{source:device,model:nanoModel.model}:{source:'unavailable',model:''}});
    });
    app.put(base+'/selection',bodyLimit({maxSize:2048}),async c=>{
        const {actor,targets}=access(c);
        const parsed=workspacePreference.strict().safeParse(await c.req.json().catch(()=>null));
        if(!parsed.success)return c.json({detail:'Invalid model selection.'},400);
        const {source,model,local}=parsed.data;
        if(local?.inventory||local?.context&&local.context!==4096||
            (source===device?(!browserModel(model)||(local?.thinking&&browserModel(model)?.id!=='qwen')):
             !targets.some(t=>t.id===source&&t.model===model)))return c.json({detail:'Model unavailable.'},403);
        await kv(c.get('tenant')).setJson(pref(actor),parsed.data,now());
        return c.body(null,204);
    });
    app.post(base+'/chat',bodyLimit({maxSize:160000}),async c=>{
        const started=Date.now(),request=c.req.raw,{targets,actor,role}=access(c);
        let dispatches=0,bytesSent=0;
        const input=hosted.safeParse(await c.req.json().catch(()=>null));
        if(!input.success||input.data.messages.at(-1)?.role!=='user'||input.data.messages.some(m=>m.images)||
            input.data.messages.reduce((sum,m)=>sum+m.content.length,0)>32000)
            return c.json({detail:'Expected a reviewed workspace text turn.'},400);
        const {messages,model,source}=input.data;
        const target=targets.find(t=>t.id===source&&t.model===model);
        const store=kv(c.get('tenant'));
        const selected=await store.getJson<{source:string;model:string}|null>(pref(actor),null);
        if(!target||selected?.source!==source||selected.model!==model)return c.json({detail:'Model unavailable.'},403);
        const headers=new Headers(request.headers);
        headers.delete('content-length');
        const dispatch=(r:Request)=>app.fetch(r);
        const check=async(signal:AbortSignal)=>{
            signal.throwIfAborted();
            const valid=await dispatch(new Request(new URL(base+'/profile/verify',request.url),{method:'POST',headers,signal}));
            await valid.body?.cancel();
            const live=await store.getJson<{source:string;model:string}|null>(pref(actor),null);
            return valid.ok && live?.source===source && live.model===model;
        };
        if(!await check(request.signal))return c.json({detail:'Project access changed.'},409);
        // Shared, atomic per-project ceiling, including concurrent Worker instances.
        const minute=Math.floor(Date.parse(now())/60000);
        const key='cloud-agent-quota-v1';
        const slot=await store.readJson<{minute:number;count:number}>(key);
        const count=slot?.value?.minute===minute?slot.value.count:0;
        if(count>=12||!await store.compareJson(key,slot?.raw??null,{minute,count:count+1},now()))
            return c.json({detail:'Workspace limit reached. Try again shortly.'},429);
        try{
            const result=await runHostedWorkspaceHarness({
                request,dispatch,profilePath:'/api/workspace-agent/profile',requiredTag:headers.get('x-frontbase-routing-tag')!,
                identity:{store,tenant:c.get('tenant'),owner:actor,source,model},
                inferenceDestination:target.kind,modelWindow:4096,modelId:model,sourceId:source,
                messages,role,screen:input.data.screen,toolCalling:true,complete:async(input,init)=>{
                    const completion=new Request(input,init);
                    const payload=await completion.json() as import('./workspace-models.js').WorkspaceAIInput;
                    if(!await check(completion.signal))throw Error('Grant changed');
                    const ai=target.binding;
                    dispatches++;
                    bytesSent+=new TextEncoder().encode(JSON.stringify(payload)).byteLength;
                    const stream=ai.hosted||ai.acceptsAbortSignal?await ai.run(model,payload,completion.signal):await ai.run(model,payload);
                    const upstream=workspaceModelStream(new Response(stream,{headers:{'content-type':'text/event-stream'}}));
                    return ai.hosted?upstream:normalizeWorkspaceTextStream(upstream);
                },
            });
            if(!result.ok||!result.body)return result;
            // Hold this bounded pilot response until the caller's grant has been checked again.
            const reader=result.body.getReader(),chunks:Uint8Array[]=[];
            let size=0;
            try{
                for(;;){
                    request.signal.throwIfAborted();
                    const {value,done}=await reader.read();
                    if(done)break;
                    if((size+=value.length)>524288)throw Error('Response too large');
                    chunks.push(value);
                }
            }finally{await reader.cancel().catch(()=>{});}
            const bytes=new Uint8Array(size);
            let offset=0;
            for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
            if(!await check(request.signal))return c.json({detail:'Project access changed.'},409);
            const outgoing=new Headers(result.headers);
            outgoing.set('cache-control','private, no-store');
            outgoing.set('x-frontbase-run',JSON.stringify({id:crypto.randomUUID(),destination:target.kind,
                dispatches,modelInputBytes:bytesSent,elapsedMs:Date.now()-started,remaining:11-count}));
            return new Response(bytes,{headers:outgoing});
        }catch{return c.json({detail:'Workspace generation unavailable.'},502);}
    });
}
