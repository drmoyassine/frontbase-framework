import {z} from 'zod';
import {memoryBinding,resolveMemoryAccess,type LearningPlan,type LearningRun,type LearningTrace,
    type LearningTarget,type MemoryResolution,type ResolveMemory,type AgentMemorySession} from '@frontbase/agent/control-plane';
import type {OfflineStore,offlineSigner} from './offline-store.js';

const id=z.string().uuid().transform(s=>s.toLowerCase());
const code=z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const time=z.number().int().safe().nonnegative();
const target=z.object({
    task:code,run:id,scenario:hash,expected:code,revision:time.min(1),destination:z.enum(['browser','docker','remote']),
    skillId:code.optional(),qualifiers:z.array(z.string().regex(/^[a-z0-9]{1,64}$/)).max(8).default([]),
}).strict();
const ref={id,trial:hash,verifier:code,evidence:hash.optional(),time,source:z.enum(['application','tool'])};
const receipt=z.discriminatedUnion('kind',[
    z.object({...ref,kind:z.literal('applied'),decision:code}).strict(),
    z.object({...ref,kind:z.literal('outcome'),previous:id,result:code,harm:z.boolean(),reason:code}).strict(),
]);
type Entry=z.infer<typeof receipt>;
export type LearningStorage={
    open:(resolve:ResolveMemory)=>Promise<AgentMemorySession|null>;
    topic:string;
    audience:string;
    sign:ReturnType<typeof offlineSigner>;
    member:()=>Promise<MemoryResolution|null>;
    revision:(target:LearningTarget,active:boolean)=>Promise<string|null>;
    store:(scope:string,check:()=>Promise<boolean>)=>OfflineStore;
};

type Journal=Omit<LearningRun,"record"> & {record:(id:string,kind?:Entry["kind"])=>ReturnType<LearningRun["record"]>};
type Effect={
    waitMs:number;
    id:string;
    policy:string;
    correlation:string;
    bind:(trial:string,ticket:string,permit:(active:boolean,write?:boolean)=>Promise<boolean>)=>void;
};

// The encrypted append log is private to this actor, agent, case and audience.
// The application retains the underlying evidence, not a copy of the prompt.
// One prepared item plus 15 linked observations fits a single offline page.
export async function openLearning(plan:LearningPlan,host:LearningStorage,effect?:Effect):Promise<Journal|null>{
    const {resolve,verify,...input}=plan;
    const parsed=target.safeParse(input);
    if(!parsed.success||typeof resolve!=='function'||typeof verify!=='function')return null;
    const spec=parsed.data;
    const {topic,sign}=host;
    const {run,destination}=spec;
    const first=await resolve();
    const origin=resolveMemoryAccess(first,destination);
    if(!first||first.scope.preset==='shared'||!origin)return null;
    const {tenant,binding}=origin;
    let closed=false;
    async function allowed(write=false){
        if(closed)return false;
        const member=await host.member();
        const current=await resolve();
        const grant=resolveMemoryAccess(current,destination);
        if(!member||!current||!grant||grant.binding!==binding||
            member.scope.tenant!==tenant||member.scope.workspace!==current.scope.workspace||
            memoryBinding({...member,scope:current.scope})!==binding||
            !resolveMemoryAccess(member,destination))closed=true;
        return !closed && !!grant && (!write||grant.writable);
    }
    if(!await allowed())return null;
    // One append log per effect. A changed policy or action cannot reinterpret a prepared run.
    const cohort=effect
        ? await sign('verification-cohort-v1',binding,host.audience,topic,destination,spec.skillId??null,spec.qualifiers,effect.policy,effect.id)
        : await sign('learning-cohort-v1',binding,host.audience,topic,destination,spec.skillId??null,spec.qualifiers);
    const scope=effect
        ? await sign('verification-log-v1',binding,host.audience,run,effect.id)
        : await sign('learning-log-v1',binding,host.audience,run);
    const stamp=await host.revision(spec,false);
    if(!stamp||!await allowed())return null;
    const versionKey=stamp;
    const trial=effect
        ? await sign('verification-trial-v1',cohort,versionKey,spec,effect.correlation)
        : await sign('learning-trial-v1',cohort,spec,versionKey);
    async function authorized(active:boolean,write=false){
        return await host.revision(spec,active)===versionKey && await allowed(write);
    }
    if(effect){
        const ticket=await sign('verification-action-v1',binding,host.audience,topic,spec,versionKey,effect.policy,effect.correlation);
        effect.bind(trial,ticket,authorized);
    }
    async function verified(op:string){
        const checked=receipt.safeParse(await verify(op));
        if(!checked.success)return null;
        const event=checked.data;
        return event.id===op && event.trial===trial && event.time<=Date.now()?event:null;
    }
    async function authentic(event:Entry){
        const current=await verified(event.id);
        return current!==null && JSON.stringify(current)===JSON.stringify(event);
    }
    function follows(event:Entry,last:Entry|undefined,at:number){
        return event.time>=(last?.time??at) && (event.kind==='applied'?!last:event.previous===last?.id);
    }
    async function inspect():Promise<LearningTrace|null>{
        if(!await allowed())return null;
        const times=new Map<string,number>();
        const store=host.store(scope,async()=>false);
        const page=await store.sync({scope,changes:[]},new Date().toISOString(),
            (op,at)=>times.set(op,at));
        const [head,...rows]=page.records;
        if(!head||page.more||head.op!==run||head.key!=='prepared'||(head.value as {trial:string})?.trial!==trial||
            page.records.some(r=>r.deleted||r.kind!=='record'||r.version!==1))return null;
        const preparedAt=time.parse(times.get(run));
        const receipts:(Entry & {recordedAt:number})[]=[];
        for(const row of rows){
            const event=receipt.parse(row.value);
            if(row.op!==event.id||row.key!=='receipt:'+receipts.length||
                !follows(event,receipts.at(-1),preparedAt)||!await authentic(event))return null;
            receipts.push({...event,recordedAt:time.parse(times.get(event.id))});
        }
        if(!await authorized(false))return null;
        // A verification callback may have awaited an external application.
        // A later correction invalidates this snapshot, even if it is valid in isolation.
        const tail=await store.sync({scope,cursor:page.cursor,changes:[]},new Date().toISOString());
        if(tail.records.length || !await allowed())return null;
        const last=receipts.at(-1);
        const status=!last?'prepared':last.kind==='applied'?'unknown':last.harm?'harm':
            last.result===spec.expected?'passed':'failed';
        return {...structuredClone(spec),topic,cohort,versionKey,trial,preparedAt,receipts,status};
    }
    return {
        async prepare(card,signal){
            try{
                if(card.topic!==topic||card.revision!==spec.revision||card.stamp!==versionKey||
                    signal.aborted||!await allowed(true))return false;
                const check=async()=>await authorized(true,true)&&!signal.aborted;
                return await host.store(scope,check).appendRecord('prepared',run,{trial,topic,versionKey,...spec},new Date().toISOString()) &&
                    await allowed(true)&&!signal.aborted;
            }catch{return false;}
        },
        async read(){
            try{return await inspect();}catch{return null;}
        },
        async propose(op,policy){
            let session:AgentMemorySession|null=null;
            try{
                const state=await inspect();
                const last=state?.receipts.at(-1);
                if(!state || (state.status!=='failed' && state.status!=='harm') || last?.kind!=='outcome' ||
                    policy.topic!==topic || policy.tasks.length!==1 || policy.tasks[0]!==spec.task ||
                    !await allowed(true))return 'denied';
                // Do not turn text or a reason code into a new fact. Require the
                // same outcome on a completed, authorized application episode.
                session=await host.open(async()=>{
                    const current=await resolve();
                    return resolveMemoryAccess(current,destination)?.binding===binding && await allowed(true)?current:null;
                });
                if(!session)return 'denied';
                const book=session.proposals(policy);
                const sheet=await book.inspect();
                const evidence=sheet?.evidence[0];
                const outcome=await session.episodes.source(spec.task,last.id);
                if(!sheet || sheet.conflict || !evidence || !outcome || outcome.kind!==last.source ||
                    outcome.time!==last.time || outcome.text!==last.reason ||
                    !evidence.sources.some(s=>s.field===policy.outcomeField && s.id===last.id))return 'denied';
                const advice=sheet.suggestions[evidence.suggestion];
                if(!advice || (await inspect())?.receipts.at(-1)?.id!==last.id)return 'denied';
                return await book.submit({op,basis:sheet.basis,advice,origin:'rule'});
            }catch{return 'denied';}
            finally{session?.close();}
        },
        async record(input,kind){
            try{
                const op=id.parse(input);
                if(op===run||!await allowed(true))return 'denied';
                const state=await inspect();
                if(!state)return 'denied';
                const prior=state.receipts;
                const seen=prior.find(e=>e.id===op);
                if(seen)return !kind||seen.kind===kind?'accepted':'denied';
                const event=await verified(op);
                if(!event||event.time<state.preparedAt||(kind&&kind!==event.kind))return 'denied';
                if(effect&&event.kind==='outcome'&&(!prior[0]||event.time<prior[0].time+effect.waitMs))return 'denied';
                if(prior.length>=15||!follows(event,prior.at(-1),state.preparedAt))return 'conflict';
                const active=event.kind==='applied';
                const check=async()=>{
                    for(const priorEvent of prior)if(!await authentic(omitTime(priorEvent)))return false;
                    return await authentic(event)&&await authorized(active,true);
                };
                const ok=await host.store(scope,check).appendRecord('receipt:'+prior.length,op,event,new Date().toISOString());
                return !ok?'conflict':await allowed(true)?'accepted':'denied';
            }catch{return 'denied';}
        },
    };
}

function omitTime({recordedAt,...event}:Entry & {recordedAt:number}){return event;}
