import {z} from 'zod';
import {
    workspaceTransferAllowed, streamWorkspaceHarnessReply, WORKSPACE_MAX_TURN_MS,
    type WorkspaceDestination, type WorkspaceRun, type WorkspaceRunMode,
} from '@frontbase/agent/control-plane';
import type {KeyValueStore} from '../store.js';
import type {workspaceRunGrant} from './workspace-agent-profile.js';

const id=z.string().uuid();
const pair=z.object({source:z.string().min(1).max(400),model:z.string().min(1).max(200)}).strict();
const command=z.union([
    z.object({hybrid:z.literal('status')}).strict(),
    z.object({hybrid:z.enum(['cancel','clear']),id}).strict(),
    z.object({hybrid:z.literal('start'),id,after:id.nullable(),mode:z.enum(['handoff','recovery']),
        tag:z.string().length(64),targets:z.array(pair).min(1).max(4),text:z.string().max(32000).refine(s=>!!s.trim())}).strict(),
]);
type Slot=WorkspaceRun & {tag:string;until:number};
export type Attempt={
    mode:WorkspaceRunMode; tag:string; signal:AbortSignal;
    beforeSend:()=>Promise<void>;
    /** A provider explicitly declined this request before streaming. */
    refused:()=>void;
};
type Inputs={
    store:KeyValueStore; owner:string; now:()=>string;
    grant:()=>ReturnType<typeof workspaceRunGrant>;
    dispatch:(pair:WorkspaceDestination,text:string,attempt:Attempt)=>Promise<Response>;
    defer:(task:Promise<void>)=>void;
};
const stop=new Map<string,AbortController>();
const unavailable=(status=409)=>Response.json({detail:'Run changed or unavailable. Refresh before trying again.'},{status});

/** One bounded slot per tenant and authenticated workspace owner. Transitions
 * use the raw database value, including when taking over an expired run.
 * Disconnects detach the viewer. An ambiguous dispatch is never replayed. */
export async function workspaceRun(input:unknown,ctx:Inputs){
    const parsed=command.safeParse(input);
    if(!parsed.success)return unavailable(400);
    const cmd=parsed.data;
    const {store,now}=ctx;
    const key='workspace-background-v1:'+ctx.owner;
    const auth=await ctx.grant();
    if(!auth)return unavailable(403);
    const existing=await store.readJson<Slot>(key);
    const prior=existing?.value;
    const clock=()=>Date.parse(now());
    const running=prior?.state==='running' && prior.until>clock();
    const owned=prior?.tag===auth.tag;
    const response=(slot:Slot|undefined)=>{
        if(!slot || slot.state==='cleared'||slot.tag!==auth.tag)
            return Response.json({after:slot?.id??null,run:null});
        const {tag,until,...run}=slot;
        return Response.json({after:run.id,run});
    };
    const handle=(slot:Slot)=>JSON.stringify([slot.tag,slot.id]);
    if(cmd.hybrid==='status'){
        if(owned && prior?.state==='running' && !running){
            const expired:Slot={...prior,state:'interrupted'};
            if(!await store.compareJson(key,existing!.raw,expired,now()))return unavailable();
            stop.get(handle(prior))?.abort();
            return response(expired);
        }
        return response(prior);
    }
    if(cmd.hybrid!=='start'){
        if(!prior||!owned||prior.id!==cmd.id)return unavailable();
        if(cmd.hybrid==='clear' && prior.state==='running')return unavailable();
        if(cmd.hybrid==='cancel' && prior.state!=='running')return response(prior);
        const next:Slot={...prior,state:cmd.hybrid==='cancel'?'cancelled':'cleared'};
        delete next.reply;
        if(!await store.compareJson(key,existing!.raw,next,now()))return unavailable();
        stop.get(handle(prior))?.abort();
        return response(next);
    }
    const {tag,mode,targets,text}=cmd;
    if(auth.tag!==tag||!workspaceTransferAllowed(auth.loop,mode,targets))return unavailable(403);
    if(prior?.id===cmd.id)return owned?response(prior):unavailable();
    if((prior?.id??null)!==cmd.after || running)return unavailable();
    const duration=Math.min(auth.loop?.turnBudgetMs??WORKSPACE_MAX_TURN_MS,WORKSPACE_MAX_TURN_MS);
    const first:Slot={id:cmd.id,mode,tag,until:clock()+duration,state:'running',destination:targets[0]!,attempt:1};
    if(!await store.compareJson(key,existing?.raw??null,first,now()))return unavailable();
    if(prior)stop.get(handle(prior))?.abort();
    const controller=new AbortController();
    const signal=controller.signal;
    const timeout=setTimeout(()=>controller.abort(),duration);
    stop.set(handle(first),controller);
    async function work(){
        let cursor=first;
        const transition=async(next:Slot)=>{
            if(!await store.compareJson(key,JSON.stringify(cursor),next,now()))return false;
            cursor=next;
            return true;
        };
        async function validate(){
            signal.throwIfAborted();
            const live=await ctx.grant();
            if(!live || live.tag!==tag || !workspaceTransferAllowed(live.loop,mode,targets) ||
                clock()>=cursor.until || (await store.readJson<Slot>(key))?.raw!==JSON.stringify(cursor))
                throw Error('Run is no longer current.');
            signal.throwIfAborted();
        }
        try{
            for(const [index,target] of targets.entries()){
                if(index && !await transition({...cursor,destination:target,attempt:index+1}))return;
                await validate();
                let dispatched=false,rejected=false,answer='';
                const attempt:Attempt={mode,tag,signal,async beforeSend(){
                    await validate();
                    if(dispatched)throw Error('Already dispatched.');
                    dispatched=true;
                },refused(){rejected=true;}};
                const stream=await ctx.dispatch(target,text,attempt);
                if(!stream.ok && !dispatched && [404,503].includes(stream.status)){
                    await stream.body?.cancel();
                    continue;
                }
                try{
                    await streamWorkspaceHarnessReply(stream,signal,value=>{
                        if(value.length>64000)throw Error('Reply too large.');
                        answer=value;
                    });
                }catch(error){
                    if(rejected&&!answer)continue;
                    throw error;
                }
                if(!dispatched||rejected)throw Error('Invalid completion.');
                await validate();
                await transition({...cursor,state:'completed',reply:answer});
                return;
            }
            await transition({...cursor,state:'unavailable'});
        }catch{
            await transition({...cursor,state:'interrupted'}).catch(()=>false);
        }finally{
            clearTimeout(timeout);
            stop.delete(handle(first));
        }
    }
    ctx.defer(work());
    return response(first);
}
