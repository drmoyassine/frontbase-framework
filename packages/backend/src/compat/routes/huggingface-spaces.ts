import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { Phase2Store } from '../../db/phase2-store.js';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import { guardedExternalFetch, type CompatFetch } from '../external-http.js';
import { spaceFiles, spaceModel } from './huggingface-app.js';

const hub = 'https://huggingface.co/api';
export const spaceKind = 'huggingface-space';
type StoreFor = (tenant:string)=>Phase2Store;
type Row = Record<string,unknown>;
const owner = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,95}$/);
const infoSchema = z.object({ id:z.string(), _id:z.string().min(1), host:z.string().nullish(), private:z.boolean(),
    runtime:z.object({stage:z.string(),hardware:z.object({current:z.string().nullish()}).optional()}).optional() });
function client(request:CompatFetch, config:Row) {
    const key = String(config.api_token || '').trim();
    if(!key) throw new HTTPException(400,{message:'Hugging Face access token required.'});
    return async (path:string,init:RequestInit={})=>{
        const headers=new Headers(init.headers);
        headers.set('Authorization','Bearer '+key);
        const res=await guardedExternalFetch(request,hub+path,{...init,headers});
        if(!res.ok){
            await res.body?.cancel();
            const hint=res.status===402?' Check Space hosting eligibility, credits, or grants.':
                res.status===403?' Check the token’s Space write permissions and ZeroGPU hosting eligibility.':'';
            throw new HTTPException(502,{message:'Hugging Face returned HTTP '+res.status+'.'+hint});
        }
        return res;
    };
}
type Hub = ReturnType<typeof client>;
async function identity(call:Hub){
    const profile=await (await call('/whoami-v2')).json() as {name:string;auth?:{accessToken?:{role?:string}}};
    if(profile.auth?.accessToken?.role==='read') throw new HTTPException(403,{message:'Choose a token with Space write access.'});
    return owner.parse(profile.name);
}
export async function verifySpaceAccount(config:Row,request:CompatFetch){
    try {return {success:true,detail:'Connected to Hugging Face as '+await identity(client(request,config))};}
    catch(e){return {success:false,detail:e instanceof HTTPException?e.message:'Hugging Face account unavailable.'};}
}
async function ownedAccount(store:Phase2Store,account:string){
    const row=await store.getEdgeResource(account);
    if(row?.provider!=='huggingface'||row.kind!=='provider'||row.status!=='active') throw new HTTPException(404);
    return store.decodeEdgeResourceConfig(row.config);
}
async function ownedSpace(store:Phase2Store,account:string,id:string){
    const row=await store.getEdgeResource(id);
    if(row?.kind!==spaceKind||row.provider!==account) throw new HTTPException(404);
    return row;
}
async function spaceInfo(call:Hub,cfg:Row){
    const info=infoSchema.parse(await (await call('/spaces/'+cfg.repo)).json());
    if(info.id.toLowerCase()!==String(cfg.repo).toLowerCase()||!info.private||cfg.remoteId && info._id!==cfg.remoteId)
        throw new HTTPException(409,{message:'Hugging Face Space identity changed.'});
    return info;
}
function state(info:z.infer<typeof infoSchema>){
    const stage=info.runtime?.stage;
    if(stage==='PAUSED')return 'stopped';
    if(stage==='RUNNING' && ['zero-a10g','zerogpu'].includes(info.runtime?.hardware?.current || ''))return 'ready';
    if(stage?.includes('ERROR')||stage==='NO_APP_FILE')return 'failed';
    return 'starting';
}
export async function listSpaces(store:Phase2Store,account:Row,rows:Row[],request:CompatFetch,now:()=>string){
    const call=client(request,await store.decodeEdgeResourceConfig(account.config));
    return Promise.all(rows.filter(row=>row.provider===account.id).map(async row=>{
        let status=String(row.status);
        if(!['submitting','rejected'].includes(status)){
            const cfg=await store.decodeEdgeResourceConfig(row.config);
            try{
                const observed=state(await spaceInfo(call,cfg));
                if(observed!==status && !(status==='stopping' && observed!=='stopped')){
                    if(await store.transitionEdgeResource(String(row.id),String(row.config),observed,now(),cfg)) status=observed;
                    else status=String((await store.getEdgeResource(String(row.id)))?.status);
                }
            }catch{status='unavailable';}
        }
        return {id:String(row.id),model:spaceModel,status};
    }));
}
export function registerSpaces(app:Hono<{Variables:ConsoleAuthVars}>,stores:StoreFor,request:CompatFetch,now:()=>string){
    const api=new Hono<{Variables:ConsoleAuthVars}>();
    api.onError((e,c)=>e instanceof HTTPException?c.json({detail:e.message},e.status):c.json({detail:'Hugging Face Space request failed'},502));
    const path='/:account/deployments';
    api.get(path,async c=>{
        const store=stores(c.get('tenant')),account=c.req.param('account');
        await ownedAccount(store,account);
        return c.json(await listSpaces(store,(await store.getEdgeResource(account))!,await store.listEdgeResources(spaceKind),request,now));
    });
    api.post(path,async c=>{
        const input=z.object({id:z.string().uuid()}).safeParse(await c.req.json().catch(()=>null));
        if(!input.success) return c.json({detail:'Invalid deployment ID'},400);
        const account=c.req.param('account'),store=stores(c.get('tenant')),id=input.data.id;
        const call=client(request,await ownedAccount(store,account)),user=await identity(call);
        const name='fb-qwen-'+crypto.randomUUID().slice(0,18), repo=user+'/'+name;
        const cfg:{repo:string;remoteId?:string}={repo};
        await store.upsertEdgeResource({id,kind:spaceKind,provider:account,name:spaceModel,status:'submitting',config:JSON.stringify(cfg)},now(),true);
        let row=await ownedSpace(store,account,id);
        if((await store.decodeEdgeResourceConfig(row.config)).repo!==repo) return c.json({id,status:row.status},row.status==='rejected'?409:200);
        try{
            const created=await call('/repos/create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
                name,organization:user,type:'space',sdk:'gradio',visibility:'private',hardware:'zero-a10g',
            })});
            await created.body?.cancel();
            cfg.remoteId=(await spaceInfo(call,cfg))._id;
            if(!await store.transitionEdgeResource(id,String(row.config),'submitting',now(),cfg))throw new HTTPException(409);
            row=await ownedSpace(store,account,id);
            const records=[{key:'header',value:{summary:'Serve Qwen3-1.7B on ZeroGPU'}},...Object.entries(spaceFiles).map(([path,content])=>({
                key:'file',value:{path,encoding:'base64',content:btoa(content)},
            }))];
            const commit=await call('/spaces/'+repo+'/commit/main',{method:'POST',headers:{'content-type':'application/x-ndjson'},body:records.map(r=>JSON.stringify(r)).join('\n')+'\n'});
            await commit.body?.cancel();
        }catch(e){
            await store.transitionEdgeResource(id,String(row.config),cfg.remoteId?'failed':'rejected',now(),cfg);
            throw e;
        }
        await store.transitionEdgeResource(id,String(row.config),'starting',now(),cfg);
        return c.json({id,status:'starting'},202);
    });
    api.post('/:account/deployments/:id/stop',async c=>{
        const {account,id}=c.req.param(),store=stores(c.get('tenant')),row=await ownedSpace(store,account,id);
        const cfg=await store.decodeEdgeResourceConfig(row.config);
        if(!cfg.remoteId) throw new HTTPException(409,{message:'Space creation has not been confirmed.'});
        const call=client(request,await ownedAccount(store,account));
        const status=state(await spaceInfo(call,cfg));
        if(status!=='stopped'){
            await (await call('/spaces/'+cfg.repo+'/pause',{method:'POST'})).body?.cancel();
        }
        const observed=status==='stopped'?'stopped':state(await spaceInfo(call,cfg))==='stopped'?'stopped':'stopping';
        await store.transitionEdgeResource(id,String(row.config),observed,now(),cfg);
        return c.json({status:observed});
    });
    app.route('/api/edge-huggingface',api);
}

export async function spaceChat(store:Phase2Store,account:string,id:string,messages:unknown,request:CompatFetch,signal:AbortSignal){
    const row=await ownedSpace(store,account,id);
    if(row.status!=='ready')throw new HTTPException(409);
    const cfg=await store.decodeEdgeResourceConfig(row.config),call=client(request,await ownedAccount(store,account));
    const info=await spaceInfo(call,cfg);
    if(!info.host || state(info)!=='ready')throw new HTTPException(409);
    const host=new URL(info.host);
    if(host.protocol!=='https:' || !/^[a-z0-9-]+\.hf\.space$/.test(host.host))throw new HTTPException(502);
    const {token}=z.object({token:z.string().min(1)}).parse(await (await call('/spaces/'+cfg.repo+'/jwt?expires_in=300')).json());
    const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
    const url=host.origin+'/gradio_api/call/chat';
    const submit=await guardedExternalFetch(request,url,{method:'POST',headers,body:JSON.stringify({data:[JSON.stringify(messages)]}),signal});
    if(!submit.ok)return submit;
    const {event_id}=z.object({event_id:z.string().regex(/^[a-zA-Z0-9-]+$/)}).parse(await submit.json());
    const events=await guardedExternalFetch(request,url+'/'+event_id,{headers,signal},{streamingInference:true});
    if(!events.ok || !events.body)return events;
    let buffer='',previous='',done=false;
    const encoder=new TextEncoder();
    const stream=events.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream<string,Uint8Array>({
        transform(chunk,controller){
            buffer+=chunk;
            let split;
            while((split=/\r?\n\r?\n/.exec(buffer))){
                const block=buffer.slice(0,split.index);buffer=buffer.slice(split.index+split[0].length);
                const kind=block.match(/^event: *(\w+)/m)?.[1];
                if(kind==='error')throw Error('Space generation failed');
                if(kind!=='generating' && kind!=='complete')continue;
                const data=JSON.parse(block.match(/^data: *(.*)$/m)?.[1]||'null');
                if(!Array.isArray(data)||typeof data[0]!=='string'||!data[0].startsWith(previous))throw Error('Invalid Space reply');
                const content=data[0].slice(previous.length);previous=data[0];
                if(content)controller.enqueue(encoder.encode('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n'));
                if(kind==='complete'){done=true;controller.enqueue(encoder.encode('data: [DONE]\n\n'));}
            }
        },
        flush(){if(!done)throw Error('Space stream ended before completion');},
    }));
    return new Response(stream,{headers:{'content-type':'text/event-stream'}});
}
