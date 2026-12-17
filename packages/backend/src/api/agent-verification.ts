import {z} from 'zod';
import {contextReader,evaluateCondition,isJsonValue,parseCondition,type Condition} from '@frontbase/edge-core';
import type {ExecutionEvent,WorkflowEvents} from '@frontbase/edge-core/workflow';
import type {OutcomeVerifier,VerificationKey,VerificationPlan,VerificationRule,
    VerificationResult,VerifiedOutcome} from '@frontbase/agent/control-plane';
import {openLearning,type LearningStorage} from './agent-learning.js';

const code=z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/);
const uuid=z.string().uuid().transform(s=>s.toLowerCase());
const time=z.number().int().safe().nonnegative();
const delay=time.max(365*86400000);
const authority=z.enum(['application','tool','feedback']);
const condition=z.string().min(1).max(2048);
const policySchema=z.object({
    actionSource:code, actionAuthority:z.enum(['application','tool']), precondition:condition.optional(),
    rules:z.array(z.object({
        id:code, version:time.min(1), source:code, authority,
        trigger:z.enum(['immediate','event','scheduled']),
        waitMs:delay.optional(), deadlineMs:delay.optional(),
        condition:condition.optional(), custom:code.optional(), harmIf:condition.optional(),
    }).strict()).min(1).max(8),
}).strict();
const hintSchema=z.object({id:uuid,rule:code}).strict();
type Data=Record<string,unknown>;
function validRecord(value:unknown):value is Data{
    return !!value && typeof value==='object' && !Array.isArray(value) && isJsonValue(value)
        && JSON.stringify(value).length<=16384;
}
const identity={
    id:uuid, source:code, time, ticket:z.string().length(64), correlation:code,
    record:z.custom<Data>(validRecord),
};
const envelope=z.discriminatedUnion('kind',[
    z.object({...identity,kind:z.literal('applied'),authority:z.enum(['application','tool']),decision:code}).strict(),
    z.object({...identity,kind:z.literal('observation'),authority,rule:code,version:time.min(1),previous:uuid,reason:code}).strict(),
]);

// Only record bindings are meaningful here. Check all referenced fields before
// evaluation so an incomplete read cannot turn into a negative observation.
function compile(expression:string){
    const tree=parseCondition(expression);
    const fields=new Set<string>();
    function visit(node:Condition){
        if('all' in node)return node.all.forEach(visit);
        if('any' in node)return node.any.forEach(visit);
        for(const arg of [node.left,node.right]){
            if(arg?.kind!=='variable')continue;
            if(!arg.path.startsWith('record.'))throw Error('Expected a record binding');
            fields.add(arg.path.slice(7));
        }
    }
    if(!tree)throw Error('Invalid condition');
    visit(tree);
    if(!fields.size)throw Error('Missing record binding');
    return (record:Data)=>{
        const read=contextReader({record});
        for(const key of fields)if(read('record',key)==null)return null;
        return evaluateCondition(tree,read);
    };
}

type Lane={rule:VerificationRule; run:NonNullable<Awaited<ReturnType<typeof openLearning>>>; permit:(active:boolean,write?:boolean)=>Promise<boolean>};
export async function openVerification(plan:VerificationPlan,host:LearningStorage):Promise<OutcomeVerifier|null>{
    const {policy:input,correlation,resolve,evidence,find,before,custom,...target}=plan;
    const policy=policySchema.parse(input);
    if(!code.safeParse(correlation).success||typeof evidence!=='function'||'expected' in target)return null;
    const pre=policy.precondition && compile(policy.precondition);
    if(pre&&!before)return null;
    const fingerprint=await host.sign('verification-policy-v1',policy);
    const lanes=new Map<string,Lane>();
    let action:string|undefined;
    for(const rule of policy.rules){
        const {id,authority,source,version}=rule;
        if(lanes.has(id)||!!rule.custom===!!rule.condition ||
            (rule.waitMs??0)>(rule.deadlineMs??Infinity) ||
            (rule.trigger!=='scheduled'&&rule.waitMs!==undefined) ||
            (authority==='feedback'&&rule.harmIf))return null;
        const test=rule.condition?compile(rule.condition):custom?.get(rule.custom!);
        const harm=rule.harmIf?compile(rule.harmIf):()=>false;
        if(typeof test!=='function')return null;
        let trial:string, permit:Lane['permit']|undefined;
        const run=await openLearning({...target,resolve,expected:'met',async verify(op){
            const raw=await evidence(op,key());
            if(!raw)return null;
            const event=envelope.parse(structuredClone(raw));
            if(event.id!==op||event.ticket!==action||event.correlation!==correlation)return null;
            const ref={id:op,trial,verifier:event.source,time:event.time,
                source:event.authority==='tool'?'tool' as const:'application' as const,
                evidence:await host.sign('verification-evidence-v1',event)};
            if(event.kind==='applied'){
                // The application records the actual pre-action snapshot in the receipt.
                if(event.source!==policy.actionSource||event.authority!==policy.actionAuthority||(pre && pre(event.record)!==true))return null;
                return {...ref,kind:'applied',decision:event.decision};
            }
            if(event.rule!==id||event.version!==version||event.source!==source||event.authority!==authority)return null;
            const harmful=harm(event.record);
            const met=test(event.record);
            if(typeof met!=='boolean'||typeof harmful!=='boolean')return null;
            return {...ref,kind:'outcome',previous:event.previous,reason:event.reason,harm:harmful,result:met?'met':'missed'};
        }},host,{id,policy:fingerprint,correlation,waitMs:rule.waitMs??0,bind(value,ticket,check){
            if(action && action!==ticket)throw Error('Assignment changed');
            action=ticket;
            trial=value;
            permit=check;
        }});
        if(!run||!permit)return null;
        lanes.set(id,{rule,run,permit});
    }
    function key():VerificationKey{return {ticket:action!,correlation};}
    async function observe(hint:unknown):Promise<VerificationResult>{
        try{
            const {rule,id}=hintSchema.parse(hint);
            const lane=lanes.get(rule);
            if(!lane)return 'denied';
            return await lane.run.record(id,'outcome');
        }catch{return 'denied';}
    }
    async function check(id:string):Promise<VerificationResult>{
        try{
            const lane=lanes.get(id);
            if(!lane||!await lane.permit(false,true))return 'denied';
            const {rule,run}=lane;
            const trace=await run.read();
            if(!trace)return 'denied';
            const first=trace.receipts[0];
            if(!first||!find||Date.now()<first.time+(rule.waitMs??0))return 'pending';
            const next=await find({...key(),rule:id,version:rule.version,source:rule.source,previous:trace.receipts.at(-1)!.id});
            if(!await lane.permit(false,true))return 'denied';
            return next===null?'pending':await observe({id:next,rule:id});
        }catch{return 'denied';}
    }
    return {
        async prepare(card,signal){
            for(const {run} of lanes.values())if(!await run.prepare(card,signal))return false;
            return true;
        },
        async beforeAction(){
            try{
                for(const {run,permit} of lanes.values())if(!await permit(true,true)||(await run.read())?.status!=='prepared')return null;
                if(pre){
                    const record=await before!(key());
                    if(!validRecord(record)||pre(record)!==true)return null;
                }
                for(const {permit} of lanes.values())if(!await permit(true,true))return null;
                return key();
            }catch{return null;}
        },
        async applied(input){
            const op=uuid.safeParse(input);
            if(!op.success)return 'denied';
            // Retrying the same action resumes a partially completed fan-out.
            for(const {run} of lanes.values()){
                const result=await run.record(op.data,'applied');
                if(result!=='accepted')return result;
            }
            for(const {rule} of lanes.values())if(rule.trigger==='immediate')await check(rule.id);
            return 'accepted';
        },
        observe,check,
        async scheduled(){
            const results=[];
            for(const {rule,run} of lanes.values()){
                if(rule.trigger!=='scheduled')continue;
                const state=await run.read();
                if(!state)return null;
                const first=state.receipts[0];
                if(first && Date.now()>=first.time+(rule.waitMs??0))
                    results.push({rule:rule.id,result:await check(rule.id)});
            }
            return results;
        },
        async read(){
            try{
                const rows:VerifiedOutcome[]=[];
                let anchor:string|undefined;
                for(const {rule,run} of lanes.values()){
                    const trace=await run.read();
                    if(!trace)return null;
                    const first=trace.receipts[0],last=trace.receipts.at(-1);
                    if(rows.length && first?.evidence!==anchor)return null;
                    anchor=first?.evidence;
                    const {id,version,waitMs,deadlineMs}=rule;
                    const dueAt=first && rule.trigger==='scheduled'?first.time+(waitMs??0):undefined;
                    const deadline=first && deadlineMs!==undefined?first.time+deadlineMs:undefined;
                    const base={id,version,dueAt,deadline};
                    if(!last||last.kind==='applied'){
                        rows.push({...base,state:deadline!==undefined&&Date.now()>=deadline?'overdue':'pending'});
                    }else if(rule.authority==='feedback'){
                        rows.push({...base,state:'feedback',feedback:{positive:last.result==='met',id:last.id}});
                    }else{
                        rows.push({...base,state:last.harm?'harm':last.result==='met'?'verified':'failed',trace});
                    }
                }
                return rows;
            }catch{return null;}
        },
        async propose(id,op,plan){
            const lane=lanes.get(id);
            return lane&&lane.rule.authority!=='feedback'?lane.run.propose(op,plan):'denied';
        },
    };
}

// Workflow notifications wake the verifier. Only a fresh authorized lookup
// can supply evidence. The host owns the subscription lifetime and retries.
export function verificationEvents(verifier:OutcomeVerifier,
    route:Pick<ExecutionEvent,'type'|'workflowId'|'executionId'> & {rule:string},
    waitUntil:(work:Promise<VerificationResult>)=>void):WorkflowEvents {
    const {type,workflowId,executionId,rule}=route;
    return {emit(event){
        if(event.type===type&&event.workflowId===workflowId&&event.executionId===executionId)
            waitUntil(verifier.check(rule));
    }};
}
