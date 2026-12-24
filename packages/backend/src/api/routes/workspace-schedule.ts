import {z} from 'zod';
import {
    reviewFields, reviewFieldLine, reviewQuestion, workspaceTransferAllowed, workspaceReviewLimit, streamWorkspaceHarnessReply, WORKSPACE_MAX_TURN_MS,
    type ReviewStatus, type WorkspaceReviewer, type WorkspaceReview,
} from '@frontbase/agent/control-plane';
import type {DbRunner} from '@frontbase/edge-infra';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import {UserStore} from '../../db/users.js';
import {KeyValueStore} from '../store.js';
import {workspaceHistory, workspaceProfile} from '../agent-revisions.js';
import {profileKey,workspaceRunGrant} from './workspace-agent-profile.js';
import {runDockerReview} from './workspace-harness.js';
import type {WorkspaceAI,WorkspaceAIInput} from './workspace-models.js';

const tenant='_root';
const prefix='frontagent-review-v1:';
const minute=60000, grace=5*minute;
const uuid=z.string().uuid();
const plan=z.object({
    fields:z.array(z.string().min(1).max(60)).min(1).max(2).optional(),
    reviewers:z.array(z.object({id:uuid,revision:z.number().int().positive()}).strict()).min(1).max(2),
    model:z.string().min(1).max(200),text:z.string().max(4000).refine(v=>!!v.trim()),
    timeZone:z.string().min(1).max(80).refine(timeZone=>{
        try { new Intl.DateTimeFormat('en',{timeZone}); return true; } catch { return false; }
    }),
    first:z.number().int().positive(),intervalMinutes:z.union([z.literal(15),z.literal(60),z.literal(1440)]),
    limit:z.number().int().min(1).max(12),policy:z.enum(['fixed','pause-on-difference','finish-on-agreement']),
}).strict();
const schema=z.union([
    z.object({hybrid:z.literal('schedule'),action:z.literal('status')}).strict(),
    z.object({hybrid:z.literal('schedule'),action:z.literal('approve'),after:uuid.nullable(),plan}).strict(),
    z.object({hybrid:z.literal('schedule'),action:z.enum(['pause','resume','cancel','clear']),version:uuid}).strict(),
]);
type Entry=ReviewStatus & {
    user:string;role:string;generation:number;parent:number;text?:string;deadline?:number;
};
type Reviewer=WorkspaceReviewer & {name:string;instructions:string};
const active=(s:Entry)=>['ready','running','paused'].includes(s.state);
const deny=(status=409)=>Response.json({detail:'Review schedule changed or unavailable.'},{status});
function transition(s:Entry,time:number,state:Entry['state'],event:string=state):Entry {
    const next={...s,state,version:crypto.randomUUID(),events:[...s.events.slice(-47),{at:time,event}]};
    if(state!=='running')delete next.deadline;
    if(!active(next)){delete next.text;delete next.fields;}
    if(['unverified','cancelled','revoked','cleared','expired','interrupted'].includes(state))next.reviews=[];
    if(state==='cleared')next.events=[];
    return next;
}

/** One separate grant per local owner. Only the Docker host drives the clock.
 * Claim before dispatch. Charge even uncertain attempts and never retry them. */
export function reviewSchedules(db:DbRunner,binding:WorkspaceAI,now:()=>string,reviewers:()=>Promise<Reviewer[]>){
    const store=new KeyValueStore(db,tenant),users=new UserStore(db,tenant);
    const clock=()=>Date.parse(now());
    const running=new Map<string,AbortController>();
    async function authority(s:Entry){
        const owner=profileKey({user:{id:s.user,role:s.role}});
        if(!owner || !binding.hosted || binding.model!==s.model ||
            await users.currentSessionVersion(s.user,s.role)!==s.generation)return;
        const current=(await workspaceHistory(store,owner,tenant)).value.revisions.at(-1);
        if(!current?.definition || current.revision!==s.parent)return;
        const profile=workspaceProfile(current.definition);
        const {context,loop,generation}=profile;
        if(context?.saveChats===false || (context?.memory && context.memory.preset!=='personal') ||
            !workspaceTransferAllowed(loop,'handoff',[{source:'binding:local-edge',model:s.model}]) ||
            !s.reviews.length || s.reviews.length>workspaceReviewLimit(loop,generation?.maxOutputTokens) ||
            new Set(s.reviews.map(r=>r.id)).size!==s.reviews.length)return;
        const catalog=await reviewers();
        const selected:Reviewer[]=[];
        for(const r of s.reviews){
            const live=catalog.find(item=>item.id===r.id && item.revision===r.revision);
            if(!live)return;
            selected.push(live);
        }
        return {profile,selected};
    }
    async function reconcile(s:Entry,time:number){
        if((active(s)||s.state==='completed') && !await authority(s))
            return transition(s,time,'revoked');
        if(!active(s))return s;
        if(s.state==='running')return time>=(s.deadline??0) ? transition(s,time,'interrupted'):s;
        if(time>=s.expires)return transition(s,time,'expired');
        if(time<s.next+grace)return s;
        const step=s.intervalMinutes*minute;
        const skipped=Math.floor((time-s.next-grace)/step)+1;
        const next=s.next+skipped*step;
        return transition({...s,next},time,next>=s.expires?'expired':s.state,'skipped '+skipped+' missed');
    }
    function output(s:Entry|null){
        if(!s||s.state==='cleared')return Response.json({after:s?.version??null,schedule:null});
        const {text,user,role,generation,parent,deadline,...schedule}=s;
        return Response.json({after:s.version,schedule});
    }
    async function command(input:unknown,principal:ConsoleAuthVars['principal'],req:Request){
        const parsed=schema.safeParse(input);
        if(!parsed.success)return deny(400);
        const cmd=parsed.data;
        const account=principal.user as {id?:string;sub?:string;role?:string;session_version?:number}|null;
        const user=account?.id??account?.sub, role=account?.role;
        if(!user||!role||!profileKey(principal)||principal.tenant!==tenant)return deny(403);
        const key=prefix+user;
        const existing=await store.readJson<Entry>(key);
        const prior=existing?.value;
        const time=clock();
        const save=async(next:Entry)=>{
            if(!await store.compareJson(key,existing?.raw??null,next,now()))return deny();
            if(prior)running.get(prior.version)?.abort();
            return output(next);
        };
        if(cmd.action==='approve'){
            const grant=await workspaceRunGrant(req,principal,tenant,store);
            if(!grant?.revision||grant.tag!==req.headers.get('x-frontbase-routing-tag'))return deny(403);
            if((prior && prior.state!=='cleared')||cmd.after!==(prior?.version??null))return deny();
            const {model,text,timeZone,first,intervalMinutes,limit,policy,reviewers:refs}=cmd.plan;
            if(first<=time||first>time+7*86400000||(policy!=='fixed'&&refs.length!==2))return deny(400);
            const fields=cmd.plan.fields;
            if(fields && (fields.length!==refs.length ||
                fields.some(name=>!reviewFields(text).some(r=>r.label===name))))return deny(400);
            const maxOutput=Math.min(1024,grant.maxOutputTokens);
            const initial:Entry={user,role,generation:account?.session_version??0,parent:grant.revision,
                model,text,fields,policy,timeZone,next:first,intervalMinutes,limit,used:0,maxOutput,
                expires:first+(limit-1)*intervalMinutes*minute+grace,
                events:[],state:'ready',version:crypto.randomUUID(),
                reviews:refs.map(ref=>({...ref,name:'',maxOutputTokens:Math.floor(maxOutput/refs.length)}))};
            const live=await authority(initial);
            if(!live)return deny(403);
            initial.reviews.forEach((r,i)=>{r.name=live.selected[i]!.name});
            return save(transition(initial,time,'ready','approved'));
        }
        if(!prior)return cmd.action==='status'?output(null):deny();
        if(prior.user!==user)return deny(403);
        if(cmd.action!=='status' && prior.version!==cmd.version)return deny();
        // A missed interval must never turn a cancellation into a status refresh.
        if(cmd.action==='cancel' && active(prior))return save(transition(prior,time,'cancelled'));
        if(cmd.action==='clear' && !active(prior))return save(transition(prior,time,'cleared'));
        const current=await reconcile(prior,time);
        if(cmd.action==='pause'&&current.state==='ready')return save(transition(current,time,'paused'));
        if(cmd.action==='resume'&&current.state==='paused')return save(transition(current,time,'ready','resumed'));
        if(current!==prior)return save(current);
        if(cmd.action==='status')return output(prior);
        return deny();
    }
    async function processKey(key:string){
        const existing=await store.readJson<Entry>(key);
        if(!existing || prefix+existing.value.user!==key || !active(existing.value))return;
        const s=existing.value,time=clock();
        if((s.state==='running' && time<(s.deadline??0)) || (s.state!=='running' && time<s.next && time<s.expires))return;
        const next=await reconcile(s,time);
        if(next!==s){
            if(await store.compareJson(key,existing.raw,next,now()))running.get(s.version)?.abort();
            return;
        }
        if(s.state!=='ready'||s.used>=s.limit||!s.text)return;
        const live=await authority(s);
        if(!live)return;
        const duration=Math.min(WORKSPACE_MAX_TURN_MS,live.profile.loop?.turnBudgetMs??WORKSPACE_MAX_TURN_MS);
        if(clock()>=s.next+grace)return;
        const claim=transition({...s,used:s.used+1,deadline:Math.min(s.expires,time+duration),
            reviews:s.reviews.map(({reply,...r})=>r)},time,'running','claimed '+(s.used+1));
        if(!await store.compareJson(key,existing.raw,claim,now()))return;
        const controller=new AbortController(),signal=controller.signal;
        running.set(claim.version,controller);
        const timer=setTimeout(()=>controller.abort(),Math.max(0,claim.deadline!-clock()));
        const expected=JSON.stringify(claim);
        const validate=async()=>{
            signal.throwIfAborted();
            if(!await authority(claim)||(await store.readJson<Entry>(key))?.raw!==expected||clock()>=claim.deadline!)
                throw Error('Review no longer authorized');
            signal.throwIfAborted();
        };
        let final:Entry;
        try{
            const results:WorkspaceReview[]=[];
            for(const [i,review] of claim.reviews.entries()){
                await validate();
                let sent=false,reply='';
                const text=s.fields ? s.text+'\n\n'+reviewQuestion(s.fields[i]!) : s.text;
                const response=await runDockerReview(live.selected[i]!,[{role:'user',content:text}],s.model,
                    async(input,init)=>{
                        const request=new Request(input,init);
                        const payload=await request.json() as WorkspaceAIInput;
                        await validate();
                        if(sent||payload.tools?.length||!Number.isInteger(payload.max_tokens)||
                            payload.max_tokens<1||payload.max_tokens>review.maxOutputTokens)throw Error('Review budget exceeded');
                        sent=true;
                        const body=await binding.run(s.model,payload,request.signal);
                        return new Response(body,{headers:{'content-type':'text/event-stream'}});
                    },signal,live.profile,binding.contextWindow,review.maxOutputTokens);
                await streamWorkspaceHarnessReply(response,signal,value=>{
                    if(value.length>64000)throw Error('Review too long');
                    reply=value;
                });
                if(!sent||!reply.trim())throw Error('Incomplete review');
                results.push({...review,reply});
            }
            await validate();
            // Accept the exact value or the exact labeled line, read with the field
            // picker's own rule. Parse the model's own text, never fill in an
            // answer from the source.
            if(s.fields){
                const references=reviewFields(s.text);
                const lines=s.text.split(/\r?\n/);
                for(const [i,result] of results.entries()){
                    const ref=references.find(field=>field.label===s.fields![i]);
                    const raw=result.reply!.trim();
                    // Do not strip a label when the whole reply is itself a
                    // different field's value, or when multiple lines are present.
                    const labeled=reviewFieldLine.exec(raw);
                    if(ref && raw!==ref.value && labeled && labeled[1]!.trim()===ref.label &&
                        lines.some(line=>line.trim()===raw) &&
                        !lines.some(line=>line.includes(':') && line.slice(line.indexOf(':')+1).trim()===raw)){
                        result.reply=labeled[2]!.trim();
                    }
                    if(!ref || result.reply!.trim()!==ref.value){
                        await store.compareJson(key,expected,transition(claim,clock(),'unverified'),now());
                        return;
                    }
                }
            }
            const pair=results.length===2;
            const agree=pair && results[0]!.reply!.trim()===results[1]!.reply!.trim();
            const finished=claim.used>=s.limit || (agree && s.policy==='finish-on-agreement');
            const pause=!agree && s.policy==='pause-on-difference';
            const state=finished?'completed':pause?'paused':'ready';
            final=transition({...claim,next:s.next+s.intervalMinutes*minute,reviews:results},clock(),state,
                (pair?(agree?'matched':'differed'):'answered')+' · '+state);
        }catch{
            controller.abort();
            final=transition(claim,clock(),'interrupted');
        }finally{
            clearTimeout(timer);
            running.delete(claim.version);
        }
        // A remote cancel or revocation wins even if the provider ignored abort.
        await store.compareJson(key,expected,final,now());
    }
    async function tick(){
        let cursor=prefix;
        for(;;){
            const rows=await db.query('SELECT key FROM settings WHERE tenant_slug = ? AND key LIKE ? AND key > ? ORDER BY key LIMIT 32',
                [tenant,prefix+'%',cursor]);
            for(const row of rows){
                cursor=String(row.key);
                try {await processKey(cursor);}
                // Key and error name only: never the approved text.
                catch(error){console.warn('Review schedule could not advance', cursor, error instanceof Error?error.name:undefined);}
            }
            if(rows.length<32)return;
        }
    }
    return {command,tick};
}
