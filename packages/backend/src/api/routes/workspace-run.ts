import {z} from 'zod';
import {
    workspaceTransferAllowed, workspaceReviewLimit, streamWorkspaceHarnessReply, reviewExactReply, reviewFields, reviewQuestion,
    WORKSPACE_MAX_TURN_MS,
    type WorkspaceReviewer, type WorkspaceReview, type WorkspaceDestination, type WorkspaceRun, type WorkspaceRunMode,
} from '@frontbase/agent/control-plane';
import type {KeyValueStore} from '../store.js';
import type {workspaceRunGrant} from './workspace-agent-profile.js';

const id=z.string().uuid();
const pair=z.object({source:z.string().min(1).max(400),model:z.string().min(1).max(200)}).strict();
const command=z.union([
    z.object({hybrid:z.literal('status')}).strict(),
    z.object({hybrid:z.enum(['cancel','clear']),id}).strict(),
    z.object({hybrid:z.literal('start'),id,after:id.nullable(),mode:z.enum(['handoff','recovery']),
        reviewers:z.array(z.object({id,revision:z.number().int().positive()}).strict()).min(1).max(2).optional(),
        // One assigned field label per reviewer, checked with the scheduled
        // review's rule. It never selects a field on the model's behalf.
        fields:z.array(z.string().min(1).max(60)).min(1).max(2).optional(),
        tag:z.string().length(64),targets:z.array(pair).min(1).max(4),text:z.string().max(32000).refine(s=>!!s.trim())}).strict(),
]);
type Slot=WorkspaceRun & {tag:string;until:number};
export type Attempt={
    mode:WorkspaceRunMode; tag:string; signal:AbortSignal;
    review?:WorkspaceReview;
    beforeSend:()=>Promise<void>;
    /** A provider explicitly declined this request before streaming. */
    refused:()=>void;
};
type Inputs={
    store:KeyValueStore; owner:string; now:()=>string;
    grant:()=>ReturnType<typeof workspaceRunGrant>;
    reviewers?:()=>Promise<(WorkspaceReviewer & {name:string})[]>;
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
    const resolveReviews=async (list:WorkspaceReviewer[])=>{
        if(list.length>workspaceReviewLimit(auth.loop,auth.maxOutputTokens))return;
        const live=await ctx.reviewers?.();
        const cap=Math.floor((auth.maxOutputTokens??1024)/list.length);
        if(!live || cap<1 || new Set(list.map(r=>r.id)).size!==list.length)return;
        const verified:WorkspaceReview[]=[];
        for(const {id,revision} of list){
            const row=live.find(r=>r.id===id && r.revision===revision);
            if(!row)return;
            verified.push({id,revision,name:row.name,maxOutputTokens:cap});
        }
        return verified;
    };
    const response=async(slot:Slot|undefined)=>{
        if(slot?.reviews && slot.tag===auth.tag && slot.state==='completed' && !await resolveReviews(slot.reviews))
            return Response.json({after:slot.id,run:{id:slot.id,mode:slot.mode,attempt:slot.attempt,
                state:'withdrawn',destination:slot.destination}});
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
        delete next.reviews;
        if(!await store.compareJson(key,existing!.raw,next,now()))return unavailable();
        stop.get(handle(prior))?.abort();
        return response(next);
    }
    const {tag,mode,targets,text}=cmd;
    if(auth.tag!==tag||!workspaceTransferAllowed(auth.loop,mode,targets))return unavailable(403);
    if(prior?.id===cmd.id)return owned?response(prior):unavailable();
    if((prior?.id??null)!==cmd.after || running)return unavailable();
    // A child is always an explicit, pinned Docker second opinion. Never a
    // fallback, tool call or an expansion of an earlier approval.
    const reviews=cmd.reviewers && mode==='handoff' && targets[0]?.source==='binding:local-edge'
        ? await resolveReviews(cmd.reviewers) : undefined;
    if(cmd.reviewers && !reviews)return unavailable(403);
    // An exact-field check needs a reviewer per field. Without one it is never
    // an unchecked handoff in disguise. Stale and unauthorized starts were
    // refused above, in the same order as a scheduled review.
    const fields=cmd.fields;
    if(fields && (!reviews || fields.length!==reviews.length ||
        fields.some(name=>!reviewFields(text).some(r=>r.label===name)) ||
        text.length+2+Math.max(...fields.map(name=>reviewQuestion(name).length))>32000))return unavailable(400);
    const duration=Math.min(auth.loop?.turnBudgetMs??WORKSPACE_MAX_TURN_MS,WORKSPACE_MAX_TURN_MS);
    const first:Slot={...(reviews && {reviews}),id:cmd.id,mode,tag,until:clock()+duration,state:'running',destination:targets[0]!,attempt:1};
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
            if(!live || live.tag!==tag || (reviews && !await resolveReviews(reviews)) || !workspaceTransferAllowed(live.loop,mode,targets) ||
                clock()>=cursor.until || (await store.readJson<Slot>(key))?.raw!==JSON.stringify(cursor))
                throw Error('Run is no longer current.');
            signal.throwIfAborted();
        }
        try{
            const results:WorkspaceReview[]=[];
            // Run serially on the same model. No output from one reviewer is
            // given to the other. Publish only after the entire set validates.
            const queue=reviews?reviews.map(()=>targets[0]!):targets;
            for(const [index,target] of queue.entries()){
                const review=reviews?.[index];
                if(index && !await transition({...cursor,destination:target,attempt:index+1}))return;
                await validate();
                let dispatched=false,rejected=false,answer='';
                const attempt:Attempt={mode,tag,signal,review,async beforeSend(){
                    await validate();
                    if(dispatched)throw Error('Already dispatched.');
                    dispatched=true;
                },refused(){rejected=true;}};
                // With an exact-field check each reviewer is asked for its own
                // field, exactly as a scheduled review asks.
                const stream=await ctx.dispatch(target,review && fields ? text+'\n\n'+reviewQuestion(fields[index]!) : text,attempt);
                if(!stream.ok && !dispatched && [404,503].includes(stream.status)){
                    await stream.body?.cancel();
                    if(review)break;
                    continue;
                }
                try{
                    await streamWorkspaceHarnessReply(stream,signal,value=>{
                        if(value.length>64000)throw Error('Reply too large.');
                        answer=value;
                    });
                }catch(error){
                    if(rejected&&!answer){if(review)break;continue;}
                    throw error;
                }
                if(!dispatched||rejected)throw Error('Invalid completion.');
                await validate();
                if(review){
                    results.push({...review,reply:answer});
                    if(results.length<reviews!.length)continue;
                    // Check the whole set before publishing any of it. One
                    // mismatch withholds every reply. Nothing is retried and no
                    // value is ever filled in from the source text.
                    if(fields){
                        const checked=results.map((result,i)=>{
                            const out=reviewExactReply(text,fields[i]!,result.reply!);
                            return out && {...result,...out};
                        });
                        if(checked.some(item=>!item)){
                            const next:Slot={...cursor,state:'unverified'};
                            delete next.reviews;
                            await transition(next);
                            return;
                        }
                        results.splice(0,results.length,...checked as WorkspaceReview[]);
                    }
                    await transition({...cursor,state:'completed',reviews:results});
                    return;
                }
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
