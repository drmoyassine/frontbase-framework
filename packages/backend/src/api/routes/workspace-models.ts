import { visitorHistories } from '../agent-revisions.js';
import { WORKSPACE_SCREENS, parseFrontbaseWorkspaceDraft, compileVisitor } from '@frontbase/agent/control-plane';
import type { Hono } from 'hono';
import { browserModel, browserModels, miniLMAssets } from '@frontbase/agent/browser-models';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { Phase2Store } from '../../db/phase2-store.js';
import type { KeyValueStore } from '../store.js';
import { guardedExternalFetch, type ApiFetch } from '../external-http.js';
import { translationModels } from '../translation-models.js';
import { notebookCredential, runtimeId } from './kaggle-inference.js';
import { canPreviewWorkspaceDraft, defaultWorkspaceAgentPrompt, workspaceAgentProfile, profileKey, workspaceRunGrant, hostedDiscovery } from './workspace-agent-profile.js';

import { spaceReplyTokens } from './huggingface-app.js';
import { listSpaces, spaceChat, spaceKind } from './huggingface-spaces.js';
import { lightningKind, listLightning } from './lightning-deployments.js';

/** Small pinned JSON can be recompressed by an edge proxy. Check the actual
 * decoded bytes before serving any of them. Never buffer model weights. */
export async function verifiedTokenizer(response: Response, pin: {bytes:number;sha256:string} = miniLMAssets.tokenizer) {
    if (response.status !== 200 || !response.body) {
        await response.body?.cancel();
        throw Error('tokenizer_unavailable');
    }
    const data = new Uint8Array(pin.bytes);
    const reader = response.body.getReader();
    let offset = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value.length > data.length - offset) throw Error('tokenizer_too_large');
            data.set(value, offset);
            offset += value.length;
        }
    } finally {
        await reader.cancel().catch(()=>{});
    }
    if (offset !== pin.bytes) throw Error('tokenizer_incomplete');
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    if (Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('') !== pin.sha256)
        throw Error('tokenizer_pin_mismatch');
    return data;
}

type App = Hono<{Variables:ConsoleAuthVars}>;
type WorkspaceAIContent = string | ({type:'text';text:string}|{type:'image_url';image_url:{url:string}})[];
export type WorkspaceAIInput = { messages: { role: string; content: WorkspaceAIContent }[]; stream: true; max_tokens: number; temperature?:number; top_p?:number; system?: string; tools?: unknown[]; tool_choice?: unknown };
export interface WorkspaceAI {
    /** Explicit transport opt-in. Workers AI uses an options object instead. */
    acceptsAbortSignal?: boolean;
    /** Only a persistent Docker host can opt into polling approved reviews. */
    reviewClock?:(tick:()=>Promise<void>)=>void;
    contextWindow?: number;
    model?: string;
    label?: string;
    hosted?: boolean;
    vision?: boolean;
    run(model:string, input:WorkspaceAIInput, signal?:AbortSignal):Promise<ReadableStream<Uint8Array>>;
}
type Source = {id:string;name:string;kind:'LLM Provider'|'GPU'|'CPU';provider:string;model?:string;account?:string;status?:string;hosted?:boolean;schedules?:boolean;vision?:boolean};
const selection = z.object({source:z.string().min(1).max(400), model:z.string().min(1).max(200)});
const jpeg = z.string().max(750000).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/);
export const workspaceMessages = z.array(z.object({
    role:z.enum(['user','assistant']),
    content:z.string().min(1).max(32000),
    images:z.array(z.object({name:z.string().min(1).max(200),dataUrl:jpeg})).max(2).optional(),
})).min(1).max(100);
const chat = selection.extend({messages:workspaceMessages, system:z.string().min(1).max(16000).optional(), harness:z.boolean().optional(),preview:z.unknown().optional(),handoff:z.boolean().optional(),reviewer:z.object({id:z.string().uuid(),revision:z.number().int().positive()}).strict().optional(), screen:z.enum(WORKSPACE_SCREENS).optional()});
const cfModel = '@cf/google/gemma-4-26b-a4b-it';
const providers = new Set(['openai','openrouter','anthropic','ollama','google','openai_compatible','workers_ai','cloudflare']);
const pref = 'workspace-chat-model-v1';

export async function cloudflareConnection(config:Record<string,unknown>, request:ApiFetch) {
    let account = String(config.account_id ?? config.accountId ?? '');
    const token = String(config.access_token ?? config.api_token ?? config.apiToken ?? config.token ?? config.accessToken ?? '');
    if(!token)throw Error('Missing Cloudflare token');
    if(!account){
        const response=await guardedExternalFetch(request,'https://api.cloudflare.com/client/v4/accounts?per_page=2',{headers:{authorization:'Bearer '+token}});
        const data=await response.json() as {result?:{id:string}[]};
        if(!response.ok || data.result?.length!==1)throw Error('Select a Cloudflare account');
        account=data.result[0]!.id;
    }
    if(!/^[a-f0-9]{32}$/.test(account))throw Error('Invalid Cloudflare account');
    return {account,token};
}
export const workspacePreference = selection.extend({local:z.object({
        runtime:z.literal('wllama'),context:z.union([z.literal(4096),z.literal(8192),z.literal(32768)]),
        thinking:z.boolean(),inventory:z.boolean(),semantic:z.boolean().optional(),
    }).optional()});

export function registerWorkspaceModels(app:App, stores:(t:string)=>Phase2Store, kv:(t:string)=>KeyValueStore,
    request:ApiFetch, now:()=>string, binding?:WorkspaceAI, personas?: import('../remote-agent-personas.js').RemoteAgentPersonas,
    connect?: import('../memory-bridge.js').WorkspaceLink, modelFetch:ApiFetch=request,
    db?:import('@frontbase/edge-infra').DbRunner, discovery?:import('./workspace-guidance.js').WorkspaceDiscovery) {
    const schedule=db && binding?.hosted && binding.model && binding.reviewClock
        ? import('./workspace-schedule.js').then(({reviewSchedules})=>reviewSchedules(db, binding, now, ()=>reviewers('_root')))
        : undefined;
    if(schedule)binding!.reviewClock!(async()=>{await (await schedule).tick()});
    async function inventory(tenant:string) {
        const store=stores(tenant);
        const [accounts, notebooks, runtimes, attachments, engines, deployments, spaces]=await Promise.all(
            ['provider','kaggle-deployment','kaggle-runtime','gpu','engine',lightningKind,spaceKind].map(kind=>store.listEdgeResources(kind)));
        const sources:Source[]=[];
        const active=accounts!.filter(a=>a.status==='active');
        for(const a of active) {
            const provider=String(a.provider);
            if(providers.has(provider)) sources.push({id:'account:'+a.id,name:String(a.name),kind:'LLM Provider',provider,account:String(a.id)});
        }
        for(const row of notebooks!) {
            if(!active.some(a=>a.id===row.provider && a.provider==='kaggle'))continue;
            const config=await store.decodeEdgeResourceConfig(row.config);
            const rt=runtimes!.find(r=>r.id===runtimeId(String(row.id),config));
            const terminal=rt?.status==='failed'||rt?.status==='stopped';
            const status=terminal?String(rt.status):Date.parse(now())>=Number(config.expires)?'expired':row.status==='stopping'?'stopping':
                rt && Date.parse(now())-Date.parse(String(rt.updated_at))<90000?String(rt.status):rt?'heartbeat lost':'submitted';
            sources.push({id:'notebook:'+row.id,name:String(config.file||row.name),kind:'GPU',provider:'kaggle',model:'model',account:String(row.provider),status});
        }
        for(const a of active.filter(a=>a.provider==='lightning')) {
            const rows=await listLightning(store,a,deployments!,request,now,false);
            for(const row of rows) sources.push({id:'lightning:'+row.id,name:row.model,kind:'GPU',provider:'lightning',model:row.model,account:String(a.id),status:row.status});
        }
        for(const account of active.filter(a=>a.provider==='huggingface')){
            const rows=await listSpaces(store,account,spaces!,request,now);
            for(const row of rows) sources.push({id:'space:'+row.id,name:row.model,kind:'GPU',provider:'huggingface',account:String(account.id),model:row.model,status:row.status});
        }
        if(binding && tenant==='_root')sources.push({id:'binding:local-edge',name:binding.label??'Local Edge · Workers AI',provider:'binding',kind:'CPU',model:binding.model??cfModel,hosted:binding.hosted,vision:binding.vision,...(schedule && {schedules:true})});
        for(const row of attachments!) {
            if(row.provider!=='workers_ai')continue;
            const cfg=await store.decodeEdgeResourceConfig(row.config);
            if(cfg.model_type!=='llm'||typeof cfg.model_id!=='string')continue;
            const engine=engines!.find(e=>e.id===cfg.edge_engine_id);
            if(!engine)continue;
            const ec=await store.decodeEdgeResourceConfig(engine.config);
            const a=active.find(a=>a.id===ec.edge_provider_id && a.provider==='cloudflare');
            if(a)sources.push({id:'attachment:'+row.id,name:String(engine.name)+' · '+row.name,provider:'cloudflare',kind:'CPU',model:cfg.model_id,account:String(a.id)});
        }
        return sources;
    }
    async function connection(tenant:string, source:Source) {
        const cfg=await stores(tenant).getEdgeResourceConfig(source.account!);
        if(!cfg)throw Error();
        const key=String(cfg.api_key??cfg.token??cfg.apiKey??'');
        let base:string;
        const headers:Record<string,string>={'Content-Type':'application/json'};
        switch(source.provider) {
            case 'lightning': {
                if(source.status!=='ready')throw Error('Deployment unavailable');
                const row=await stores(tenant).getEdgeResource(source.id.slice('lightning:'.length));
                if(row?.kind!==lightningKind || row.provider!==source.account || row.status!=='ready')throw Error();
                const deployment=await stores(tenant).decodeEdgeResourceConfig(row.config);
                base=String(deployment.base);
                headers.Authorization='Bearer '+deployment.key;
                break;
            }
            case 'cloudflare': case 'workers_ai': {
                const cf=await cloudflareConnection(cfg,request);
                base='https://api.cloudflare.com/client/v4/accounts/'+cf.account+'/ai/v1';
                headers.Authorization='Bearer '+cf.token;break;
            }
            case 'openai':base='https://api.openai.com/v1';break;
            case 'openrouter':base='https://openrouter.ai/api/v1';break;
            case 'google':base='https://generativelanguage.googleapis.com/v1beta/openai';break;
            case 'anthropic':base='https://api.anthropic.com/v1';headers['x-api-key']=key;headers['anthropic-version']='2023-06-01';break;
            case 'ollama':base=String(cfg.base_url??'').replace(/\/+$/,'')+'/v1';break;
            case 'openai_compatible':base=String(cfg.base_url??'').replace(/\/+$/,'');break;
            default:throw Error();
        }
        if(!headers.Authorization && source.provider!=='anthropic' && key)headers.Authorization='Bearer '+key;
        return {base,headers};
    }
    async function models(tenant:string, source:Source) {
        if(source.model)return [source.model];
        if(source.provider==='openai'||source.provider==='openrouter'){
            const list=await translationModels({accountsFor:stores,externalFetch:request},tenant,source.account!);
            return list.models.map(m=>m.id).filter(id=>!/(embed|whisper|tts|moderation|dall-e|transcribe|realtime|image-|^babbage|^davinci)/i.test(id));
        }

        const {base,headers}=await connection(tenant,source);
        if(source.provider==='cloudflare'||source.provider==='workers_ai'){
            const res=await guardedExternalFetch(request,base.replace(/\/v1$/,'')+'/models/search?task=Text%20Generation&per_page=100',{headers});
            const data=await res.json() as {result?:{name:string;task?:{name?:string}}[]};
            if(!res.ok || !Array.isArray(data.result))throw Error();
            return data.result.filter(m=>!m.task?.name || m.task.name==='Text Generation').map(m=>m.name);
        }
        const res=await guardedExternalFetch(request,base+'/models',{headers});
        if(!res.ok)throw Error();
        const data=await res.json() as {data:{id:string}[]};
        return data.data.map(m=>m.id).filter(id=>typeof id==='string' && id.length<=200).slice(0,3000);
    }
    const list='/api/edge-workspace-models';
    // Only published Docker personas may review a message. Resolve the revision and
    // public prompt from one tenant snapshot and never include private profile fields.
    async function reviewers(tenant: string) {
        if (tenant !== '_root' || !binding?.hosted) return [];
        const {value} = await visitorHistories(kv(tenant),tenant);
        return Object.entries(value).flatMap(([id,history]) => {
            const current = history.revisions.at(-1);
            if (!current?.definition || !z.string().uuid().safeParse(id).success) return [];
            const {bundle} = compileVisitor(current.definition,id);
            if (bundle.runtime !== 'docker' || !bundle.instructions.trim()) return [];
            return [{id,revision:current.revision,name:bundle.name,instructions:bundle.instructions}];
        });
    }
    // No request-supplied record or arbitrary lookup. Read live on every
    // browser turn. Never put these values in the cacheable profile.
    app.get(list+'/linked-memory',async c=>{
        c.header('Cache-Control','private, no-store');
        const unavailable=()=>c.json({detail:'Linked memory is unavailable.'},403);
        try{
            if(c.req.query('choices')==='1'){
                const choices=await connect?.choices?.(c.req.raw,c.get('tenant'))??[];
                return c.json({choices});
            }
            // Server destinations expose a status only. The browser grant
            // remains mandatory for both raw evidence and review history.
            const check=c.req.query('check')==='1';
            const destination=c.req.query('destination') ?? 'browser';
            if(destination!=='browser' && !check) return unavailable();
            if(check && c.req.query('history'))return unavailable();
            if(destination!=='browser' && destination!=='docker' && destination!=='remote')return unavailable();
            const link=await connect?.(c.req.raw,c.get('tenant'),destination);
            if(!link)return unavailable();
            if(c.req.query('history')==='1')return c.json({history:await link.history()});
            const {recipient,source}=link.memory;
            const fact=await source.read(recipient,destination,c.req.raw.signal);
            if(!fact)return unavailable();
            // Return no field, record ID or grant.
            if(check)return c.json({revision:recipient.agent.revision});
            return c.json({recipient,fact});
        }catch{return unavailable();}
    });
    app.get(list+'/reviewers',async c=>{
        c.header('Cache-Control','no-store');
        const tenant=c.get('tenant');
        const parent=await workspaceAgentProfile(c.get('principal'),kv(tenant),tenant,personas);
        if (parent?.loop?.handoff!=='ask') return c.json({detail:'Handoff is disabled.'},403);
        return c.json((await reviewers(tenant)).map(({id,name,revision})=>({id,name,revision})));
    });
    // Serve only pinned model assets to browsers that cannot
    // follow Hub CDN redirects. Incoming credentials stay at Frontbase.
    const modelFiles = browserModels.flatMap(model => {
        const files = [{path:model.path, hub:model.upstreamUrl, bytes:model.bytes}];
        if (model.projectorPath && model.projectorUpstreamUrl && model.projectorBytes)
            files.push({path:model.projectorPath, hub:model.projectorUpstreamUrl, bytes:model.projectorBytes});
        return files;
    });
    for (const {path, upstreamUrl, bytes} of Object.values(miniLMAssets))
        modelFiles.push({path, hub:upstreamUrl, bytes});
    for (const {path, hub, bytes} of modelFiles) app.get(path, async c => {
        const id = path.slice(path.lastIndexOf('/')+1, path.lastIndexOf('.'));
        // The Hub compresses tokenizer JSON and omits its length by default.
        // Request the pinned representation for both metadata and body.
        const assetHeaders = new Headers();
        if (path === miniLMAssets.tokenizer.path) assetHeaders.set('Accept-Encoding','identity');
        const range = c.req.header('Range');
        if (range) {
            const match = /^bytes=(\d{1,10})-(\d{0,10})$/.exec(range);
            const first = Number(match?.[1]);
            const last = match?.[2] ? Number(match[2]) : bytes - 1;
            if (!match || first >= bytes || last < first)
                return c.body(null,416,{'Content-Range':'bytes */'+bytes});
        }
        const signal = c.req.raw.signal;
        let target = new URL(hub);
        const fetchMetadata: ApiFetch = (input, init) => {
            // The egress adapter may reconstruct the response without Response.url.
            // Capture the destination after the redirect guard has checked it.
            const url = new URL(input instanceof Request ? input.url : input);
            if (url.hostname !== 'huggingface.co' && !url.hostname.endsWith('.hf.co')) {
                throw new Error('unexpected_workspace_weights_host');
            }
            target = url;
            return modelFetch(url, init);
        };
        try {
            const headers = new Headers({'Content-Type':'application/octet-stream','Content-Length':String(bytes),
                'Accept-Ranges':'bytes','Cache-Control':'private, max-age=31536000, immutable','ETag':'"'+id+'"'});
            // Worker subrequests can negotiate compression even with identity.
            // For a whole tokenizer skip HEAD and verify the decoded representation.
            if (path === miniLMAssets.tokenizer.path && !range) {
                const response = await guardedExternalFetch(fetchMetadata, hub, {headers:assetHeaders,signal}, {followRedirects:true});
                const data = await verifiedTokenizer(response);
                return new Response(c.req.method === 'HEAD' ? null : data,{headers});
            }
            const metadata = await guardedExternalFetch(fetchMetadata, hub, {method:'HEAD',headers:assetHeaders,signal}, {followRedirects:true});
            if (!metadata.ok || Number(metadata.headers.get('content-length')) !== bytes) return c.body(null,502);
            if (c.req.method === 'HEAD') return new Response(null,{headers});
            if (range) assetHeaders.set('Range',range);
            const weights = await guardedExternalFetch(modelFetch,target,{headers:assetHeaders,signal},{streamingDownload:true});
            if (!weights.ok || (range && weights.status !== 206)) {
                await weights.body?.cancel();
                return c.body(null,weights.status === 416 ? 416 : 502);
            }
            for (const key of ['Content-Length','Content-Range']) {
                const value = weights.headers.get(key);
                if (value) headers.set(key,value);
            }
            return new Response(weights.body,{status:weights.status,headers});
        } catch {
            return c.body(null,502);
        }
    });
    app.get(list,async c=>{
        const tenant=c.get('tenant');
        const saved=await kv(tenant).getJson<Record<string,unknown> | null>(pref,null);
        // Normalize retired engines on read. Preserve the model, context and explicit preferences.
        const selection=saved?.local && typeof saved.local==='object'
            ? {...saved,local:{...saved.local,runtime:'wllama'}}
            : binding && !binding.hosted && !binding.model && tenant==='_root' &&
                saved?.source==='binding:local-edge' && saved.model==='@cf/meta/llama-3.1-8b-instruct'
                ? {...saved,model:cfModel} : saved;
        return c.json({sources:await inventory(tenant),selection});
    });
    app.get(list+'/:id/models',async c=>{
        const t=c.get('tenant'),source=(await inventory(t)).find(s=>s.id===c.req.param('id'));
        if(!source)return c.json({detail:'Model source unavailable'},404);
        try{return c.json({models:await models(t,source)});}catch{return c.json({detail:'Could not list models. Check the connected account and its permissions.'},502);}
    });
    const preference = workspacePreference;
    app.put(list+'/selection',async c=>{
        const t=c.get('tenant'), body=preference.safeParse(await c.req.json().catch(()=>null));
        if(!body.success)return c.json({detail:'Invalid selection'},400);
        if(body.data.source==='browser-cpu-wasm') {
            const model = browserModel(body.data.model);
            if (!model) return c.json({detail:'Model source unavailable'},404);
            const local = body.data.local;
            if (model.id !== 'qwen' && local?.thinking)
                return c.json({detail:'Liquid browser models require wllama with thinking disabled.'},400);
            await kv(t).setJson(pref,body.data,now());return c.body(null,204);
        }
        const source=(await inventory(t)).find(s=>s.id===body.data.source);
        if(!source || (source.model && source.model!==body.data.model))return c.json({detail:'Model source unavailable'},404);
        await kv(t).setJson(pref,body.data,now());return c.body(null,204);
    });
    app.post(list+'/chat',bodyLimit({maxSize:1800000}),async c=>{
        const data:unknown=await c.req.json().catch(()=>null);
        if(data && typeof data==='object' && 'visitorPreview' in data){
            if (!profileKey(c.get('principal')) || c.get('tenant') !== '_root' || !binding?.hosted || !binding.model)
                return c.json({detail:'Hosted preview unavailable.'},403);
            const { previewVisitor } = await import('./visitor-harness.js');
            return previewVisitor(binding,binding.model,data.visitorPreview,c.req.raw.signal);
        }
        if(data && typeof data==='object' && 'hybrid' in data){
            const principal=c.get('principal'), tenant=c.get('tenant'), owner=profileKey(principal);
            if(!owner)return c.json({detail:'A workspace owner is required.'},403);
            c.header('cache-control','private, no-store');
            if(data.hybrid==='schedule'){
                if(!schedule || tenant!=='_root')return c.body(null,403);
                return (await schedule).command(data,principal,c.req.raw);
            }
            const {workspaceRun}=await import('./workspace-run.js');
            const store=kv(tenant);
            return workspaceRun(data,{
                owner,store,now,reviewers:()=>reviewers(tenant),grant:async()=>{
                    const current=await workspaceRunGrant(c.req.raw,principal,tenant,store);
                    const expected=c.req.header('x-frontbase-routing-tag');
                    return expected && current?.tag!==expected?null:current;
                },
                dispatch:(target,text,attempt)=>{
                    const headers=new Headers(c.req.raw.headers);
                    headers.delete('x-frontbase-continuation');
                    const raw=new Request(c.req.url,{headers,signal:attempt.signal});
                    const reviewer=attempt.review && {id:attempt.review.id,revision:attempt.review.revision};
                    return respond({harness:true,handoff:true,...target,reviewer,messages:[{role:'user',content:text}]},raw,attempt);
                },
                defer(task){
                    // Workers supply waitUntil. A long-lived Node host continues after disconnect.
                    try{c.executionCtx.waitUntil(task);}catch{void task.catch(()=>{});}
                }
            });
        }
        return respond(data,c.req.raw);

        async function respond(input:unknown,raw:Request,attempt?:import('./workspace-run.js').Attempt):Promise<Response>{
            const body=chat.safeParse(input);
            if(!body.success || body.data.messages.reduce((n,m)=>n+m.content.length,0)>100000)
                return c.json({detail:'Conversation is too large or invalid'},400);
            const {model, messages, harness} = body.data;
            const preview = body.data.preview === undefined ? undefined : parseFrontbaseWorkspaceDraft(body.data.preview);
            if (preview) {
                if (!canPreviewWorkspaceDraft(c.get('principal'))) return c.json({detail:'Admin access required.'},403);
                if (!preview.ok || !harness || body.data.handoff || body.data.reviewer)
                    return c.json({detail:'Invalid workspace preview.'},400);
            }
            const imageCount = messages.reduce((total, message) => total + (message.images?.length ?? 0), 0);
            if (imageCount > 2 || messages.some(message => message.role !== 'user' && message.images?.length))
                return c.json({detail:'Only user messages can include up to two images.'},400);
            if (body.data.handoff && (!harness || messages.length !== 1 || imageCount || body.data.screen))
                return c.json({detail:'Handoff requires one text-only request.'},400);
            if (harness && (body.data.system !== undefined || messages.at(-1)?.role !== 'user'))
                return c.json({detail:'A workspace agent turn requires a user message and the published profile.'},400);
            const t=c.get('tenant'), source=(await inventory(t)).find(s=>s.id===body.data.source);
            if(!source || (source.model && source.model!==model))return c.json({detail:'Model source unavailable'},404);
            if(attempt){
                if(source.kind==='GPU' && source.status!=='ready')return new Response(null,{status:503});
                if(!source.model){
                    try{
                        if(!(await models(t,source)).includes(model))return new Response(null,{status:404});
                    }catch{return new Response(null,{status:503});}
                }
            }
            const target = body.data.reviewer;
            if (target && (!body.data.handoff || source.provider!=='binding' || !source.hosted))
                return c.json({detail:'A reviewer requires a Docker handoff.'},400);
            const reviewer = target && (await reviewers(t)).find(row=>row.id===target.id && row.revision===target.revision);
            if (target && !reviewer) return c.json({detail:'Reviewer changed. Select a published agent again.'},409);
            if (imageCount && !(harness && source.provider==='binding' && source.hosted && source.vision))
                return c.json({detail:'Image attachments require a Docker Hosted model with vision enabled.'},400);
            if ((source.provider==='kaggle'||source.provider==='huggingface') && source.status!=='ready')
                return c.json({detail:(source.provider==='kaggle'?'Notebook':'Space')+' is '+source.status},409);
            try {
                const internal = ['kaggle','huggingface','binding'].includes(source.provider);
                const endpoint = internal ? undefined : await connection(t,source);
                const anthropic = source.provider==='anthropic';
                async function send(payload: WorkspaceAIInput, signal: AbortSignal) {
                    if(source!.provider==='kaggle'){
                        const id=source!.id.slice(9), key=await notebookCredential(stores(t),id,now());
                        const url=new URL('/api/kaggle-inference/'+encodeURIComponent(t)+'/'+encodeURIComponent(id)+'/v1/chat/completions',c.req.url);
                        return app.fetch(new Request(url,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify({...payload,model}),signal}));
                    }
                    if(source!.provider==='huggingface')
                        return spaceChat(stores(t),source!.account!,source!.id.slice(6),payload.messages,request,signal);
                    if(source!.provider==='binding') {
                        signal.throwIfAborted();
                        // Docker and opted-in adapters accept a signal. Workers AI's third parameter is a
                        // binding options object and does not accept an AbortSignal.
                        const body = binding!.hosted || binding!.acceptsAbortSignal ? await binding!.run(model,payload,signal) : await binding!.run(model,payload);
                        if (signal.aborted) {
                            await body.cancel().catch(()=>{});
                            signal.throwIfAborted();
                        }
                        return new Response(body,{headers:{'content-type':'text/event-stream'}});
                    }
                    return guardedExternalFetch(request,endpoint!.base+(anthropic?'/messages':'/chat/completions'),{
                        method:'POST',headers:endpoint!.headers,body:JSON.stringify({...payload,model}),signal,
                    },{streamingInference:true});
                }
                if (harness) {
                    const { normalizeWorkspaceTextStream, runHostedWorkspaceHarness, workspaceModelStream } = await import('./workspace-harness.js');
                    const key=endpoint?.headers['x-api-key'];
                    if (anthropic && !key) return c.json({detail:'The connected Anthropic account has no API key.'},502);
                    const destination=source.provider==='binding' && source.hosted ? 'docker' : 'remote';
                    const preset=!body.data.handoff&&!preview
                        ?(await workspaceAgentProfile(c.get('principal'),kv(t),t))?.context?.memory:undefined;
                    const linked=preset&&preset.preset!=='personal';
                    const link=linked?await connect?.(raw,t,destination):undefined;
                    // Reject a deleted or missing field before committing a successful stream.
                    // The harness reads it again with live authorization just before inference.
                    if(linked && (!link || imageCount ||
                        !await link.memory.source.read(link.memory.recipient,destination,raw.signal).catch(()=>null)))
                        return c.json({detail:'Linked memory is unavailable.'},403);
                    return await runHostedWorkspaceHarness({
                        ...(source.provider==='huggingface'&&{fixedReplyLimit:spaceReplyTokens}),
                        ...(link&&{memory:link.memory,linked:true}),
                        ...(discovery && !linked && !preview && !body.data.handoff && !reviewer && !imageCount && {
                            discovery:(tag:string,signal:AbortSignal)=>hostedDiscovery(discovery,raw,c.get('principal'),t,kv(t),tag,destination,signal),
                        }),
                        request:raw, reviewed:attempt, dispatch:request=>app.fetch(request), canInspect:canPreviewWorkspaceDraft(c.get('principal')),
                        identity:{store:kv(t),tenant:t,owner:profileKey(c.get('principal'))??'',source:source.id,model},
                        modelWindow:source.provider==='binding' ? binding?.contextWindow ?? (source.hosted ? 4096 : undefined) : undefined,
                        inferenceDestination:destination,
                        role:(c.get('principal').user as { role?: string } | null)?.role, screen:body.data.screen,
                        preview:preview?.ok ? preview.value : undefined, handoff:body.data.handoff, sourceId:source.id, reviewer, modelId:model, messages:link?messages.slice(-1):messages, toolCalling:source.provider!=='huggingface', vision:source.vision,
                        anthropic:anthropic ? {base:endpoint!.base,key:key!} : undefined,
                        complete:async (input, init)=>{
                            const completion=new Request(input,init);
                            const payload=await completion.json() as WorkspaceAIInput;
                            await attempt?.beforeSend();
                            const result=await send(payload,completion.signal);
                            if([429,503].includes(result.status))attempt?.refused();
                            const upstream=workspaceModelStream(result);
                            return source.provider==='huggingface'||(source.provider==='binding'&&!source.hosted)
                                ? normalizeWorkspaceTextStream(upstream) : upstream;
                        },
                    });
                }
                const system = body.data.system ?? (await workspaceAgentProfile(c.get('principal'), kv(t), t, personas))?.systemPrompt ?? defaultWorkspaceAgentPrompt;
                const res=await send({
                    messages:anthropic ? messages.map(({role,content})=>({role,content}))
                        : [{role:'system',content:system},...messages.map(({role,content})=>({role,content}))],
                    stream:true, max_tokens:1024, ...(anthropic ? {system} : {}),
                },raw.signal);
                if(!res.ok || !res.body || !res.headers.get('content-type')?.includes('text/event-stream')){
                    await res.body?.cancel();return c.json({detail:'Model rejected the chat request ('+res.status+')'},502);
                }
                return new Response(res.body,{headers:{'content-type':'text/event-stream','cache-control':'no-store'}});
            }catch{return c.json({detail:'Model connection unavailable'},502);}
        }
    });
}
