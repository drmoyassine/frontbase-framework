import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { checkedExternalUrl, guardedExternalFetch, type CompatFetch } from '../external-http.js';
import type { Phase2Store } from '../../db/phase2-store.js';

export type ProjectCall = (path: string, method?: string, body?: object) => Promise<Response>;
type Row = NonNullable<Awaited<ReturnType<Phase2Store['getEdgeResource']>>>;
const segment = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const model = 'Qwen/Qwen3-1.7B';
const boot = [
    'set -eu', 'umask 077', 'cd "$HOME"', 'python -m venv --system-site-packages .frontbase-vllm',
    '.frontbase-vllm/bin/python -m pip install "vllm==0.10.2"',
    'exec .frontbase-vllm/bin/vllm serve Qwen/Qwen3-1.7B --host 0.0.0.0 --port 8000 --max-model-len 4096',
].join('\n');

async function requireOk(response: Response, step: string) {
    if (!response.ok) {
        const error = await response.json().catch(()=>null) as {message?:unknown} | null;
        const text=String(error?.message ?? '').toLowerCase();
        // Map upstream diagnostics to fixed messages. Raw bodies may contain credentials.
        const hint=/maintenance|recovery|temporarily|restricted mode|disabled during/.test(text)?' The provider reports a temporary restriction.':
            /upgrade|paid plan|subscription|enterprise plan/.test(text)?' The provider requires a different plan.':
            /permission|forbidden|not authorized/.test(text)?' The provider denied this operation.':'';
        throw new HTTPException(502, {message: 'Lightning ' + step + ' returned HTTP ' + response.status + '.' + hint});
    }
    return response;
}

export async function studioClouds(call: ProjectCall) {
    const response = await requireOk(await call('/projectclustersbindings'), 'cloud discovery');
    const data = z.object({clusters:z.array(z.object({
        clusterId:segment, clusterName:z.string().nullish(), clusterRegion:z.string().nullish(),
    }))}).parse(await response.json());
    return data.clusters.filter(c => /(?:^|[- ])(?:aws|gcp)(?:[- ]|$)/i.test(c.clusterName ?? '') || c.clusterName === 'lightning-public-prod')
        .map(c => ({id:c.clusterId, name:[c.clusterName,c.clusterRegion].filter(Boolean).join(' · ')}));
}

export async function provisionStudio(store:Phase2Store, row:Row, call:ProjectCall, now:()=>string) {
    const cfg = await store.decodeEdgeResourceConfig(row.config);
    // Endpoint creation below completes before startStudio can allocate a GPU.
    const created = await requireOk(await call('/cloudspaces','POST',{
        clusterId:cfg.cluster, name:cfg.name, displayName:cfg.name, disableSecrets:true,
        seedFiles:[{path:'frontbase-serve.sh',contents:boot}],
    }), 'Studio creation');
    const studio=z.object({id:segment,name:z.string()}).parse(await created.json());
    if(studio.name!==cfg.name) throw new HTTPException(409,{message:'Unexpected Lightning Studio identity'});
    cfg.remoteId=studio.id;
    if(!await store.transitionEdgeResource(String(row.id),String(row.config),'configuring',now(),cfg)) throw new HTTPException(409);
    const current=(await store.getEdgeResource(String(row.id)))!;
    const path='/cloudspaces/'+studio.id;
    await (await requireOk(await call(path+'/runs','POST',{clusterId:cfg.cluster,localSource:true}), 'Studio setup')).body?.cancel();
    return configureStudioEndpoint(store,current,call,now);
}

export async function configureStudioEndpoint(store:Phase2Store,current:Row,call:ProjectCall,now:()=>string) {
    const cfg=await store.decodeEdgeResourceConfig(current.config);
    const studioId=segment.parse(cfg.remoteId);
    const endpoint=await requireOk(await call('/endpoints','POST',{
        name:cfg.name, ports:['8000'],auth:{enabled:true,token:cfg.key},
        cloudspace:{cloudspaceId:studioId,port:'8000',type:'ENDPOINT_PLUGIN_PORT',autoStart:false},
    }), 'Studio endpoint creation');
    const exposed=z.object({urls:z.array(z.string()).min(1),cloudspace:z.object({cloudspaceId:segment})}).parse(await endpoint.json());
    if(exposed.cloudspace.cloudspaceId!==studioId) throw new HTTPException(409);
    cfg.base=checkedExternalUrl(exposed.urls[0]!).href.replace(/\/+$/,'')+'/v1';
    if(!await store.transitionEdgeResource(String(current.id),String(current.config),'stopped',now(),cfg)) throw new HTTPException(409);
    return startStudio(store,(await store.getEdgeResource(String(current.id)))!,call,now);
}

export async function startStudio(store:Phase2Store,row:Row,call:ProjectCall,now:()=>string) {
    const cfg=await store.decodeEdgeResourceConfig(row.config);
    if(row.status!=='stopped'||!cfg.base||!cfg.remoteId) throw new HTTPException(409,{message:'The Studio must be configured and stopped.'});
    cfg.startedAt=now();
    delete cfg.bootInstance;
    if(!await store.transitionEdgeResource(String(row.id),String(row.config),'starting',now(),cfg)) throw new HTTPException(409);
    const response=await call('/cloudspaces/'+segment.parse(cfg.remoteId)+'/start','POST',{
        computeConfig:{name:'lit-l4-1',spot:false,requestedRunDurationSeconds:'1800'},
    });
    if(!response.ok && response.status>=400 && response.status<500 && response.status!==408){
        const current=(await store.getEdgeResource(String(row.id)))!;
        if(current.status==='starting') await store.transitionEdgeResource(String(row.id),String(current.config),'stopped',now(),cfg);
    }
    await (await requireOk(response,'GPU start')).body?.cancel();
    return 'starting';
}

export async function refreshStudio(store:Phase2Store,row:Row,call:ProjectCall,request:CompatFetch,now:()=>string,stop:boolean) {
    const cfg=await store.decodeEdgeResourceConfig(row.config);
    if(!cfg.remoteId || !cfg.base) return String(row.status);
    const path='/cloudspaces/'+segment.parse(cfg.remoteId);
    if(stop) await (await requireOk(await call(path+'/stop','POST',{}),'Studio stop')).body?.cancel();
    const response=await requireOk(await call(path+'/codestatus'),'Studio status');
    const previousBoot=cfg.bootInstance;
    const instance=z.object({phase:z.string(),cloudSpaceInstanceId:segment.nullish()}).nullish();
    const state=z.object({inUse:instance,requested:instance}).parse(await response.json());
    const instances=[state.inUse,state.requested].filter(i=>i!=null);
    const active=instances.find(i=>i.phase.endsWith('_RUNNING'));
    let status=String(row.status);
    if(instances.every(i=>/_(STOPPED|DELETED)$/.test(i.phase))){
        if(status!=='starting'||Date.parse(now())-Date.parse(String(cfg.startedAt))>120000) status='stopped';
    } else if(status!=='stopping'){
        if(active?.cloudSpaceInstanceId && cfg.bootInstance!==active.cloudSpaceInstanceId){
            // flock also prevents duplicate servers if acknowledgement is lost.
            await (await requireOk(await call(path+'/execute','POST',{
                command:'flock -n /tmp/frontbase-qwen.lock bash frontbase-serve.sh',detached:true,
            }),'model startup')).body?.cancel();
            cfg.bootInstance=active.cloudSpaceInstanceId;
            status='loading';
        } else if(active){
            const response=await guardedExternalFetch(request,String(cfg.base)+'/models',{headers:{Authorization:'Bearer '+cfg.key}});
            const listing=response.ok ? await response.json().catch(()=>null) as {data?:{id:string}[]} | null : null;
            if(!response.ok) await response.body?.cancel();
            status=listing?.data?.some(m=>m.id===model)?'ready':'loading';
        } else if(instances.some(i=>i.phase.endsWith('_FAILED'))) status='failed';
    }
    if(status!==row.status || cfg.bootInstance!==previousBoot)
        await store.transitionEdgeResource(String(row.id),String(row.config),status,now(),cfg);
    return String((await store.getEdgeResource(String(row.id)))?.status);
}
