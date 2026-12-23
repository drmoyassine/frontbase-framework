import type {KnowledgeCard} from './knowledge-discovery.ts';
import type {MemoryDestination, ResolveMemory} from './memory.ts';
import type {ProposedAdvice, ProposalPlan, ProposalBook} from './proposals.ts';

/** Host-only facts, never parsed from model output. A reference points to an
 * independent, immutable check. Corrections name the evaluation they replace. */
export type LearningReceipt = {
    id:string;
    trial:string;
    source:'application'|'tool';
    verifier:string;
    /** Keyed digest of the immutable source in a production verification. */
    evidence?:string;
    time:number;
} & (
    | {kind:'applied'; decision:string}
    | {kind:'outcome'; previous:string; result:string; harm:boolean; reason:string}
);
export type LearningTarget = {
    task:string;
    run:string;
    revision:number;
    destination:MemoryDestination;
    skillId?:string;
    qualifiers?:readonly string[];
    /** SHA-256 of the frozen task input, excluding expected answers and model output. */
    scenario:string;
    expected:string;
};
export type LearningPlan = LearningTarget & {
    /** Private user or record, separate from the library's shared audience. */
    resolve:ResolveMemory;
    /** Look up an independent receipt. Return null on failure or revocation. */
    verify:(id:string)=>Promise<LearningReceipt|null>;
};
export type LearningTrace = LearningTarget & {
    topic:string;
    /** Server-issued identifiers bind a case, assignment, audience and exact revision. */
    cohort:string;
    versionKey:string;
    trial:string;
    preparedAt:number;
    receipts:readonly (LearningReceipt & {recordedAt:number})[];
    status:'prepared'|'unknown'|'passed'|'failed'|'harm';
};
export interface LearningRun {
    /** Only called for the selected revision at the model boundary. */
    prepare:(card:KnowledgeCard,signal:AbortSignal)=>Promise<boolean>;
    /** The application associates independent verifier records with this ID. */
    read():Promise<LearningTrace|null>;
    /** Only a private rule draft. Requires matching, independently recorded episode evidence. */
    propose(op:string,plan:ProposalPlan):ReturnType<ProposalBook['submit']>;
    record(id:string):Promise<'accepted'|'denied'|'conflict'>;
}

// Compare only complete, internally consistent snapshots. A caller can hold a
// stale status after merging corrections. Authenticity and current permissions
// still require the host's LearningRun.read() before the comparison.
function consistentTrace(row:LearningTrace, trials:Set<string>){
    if(!row.trial || trials.has(row.trial) || !Number.isSafeInteger(row.preparedAt) ||
        !Array.isArray(row.receipts))return false;
    trials.add(row.trial);
    const ids=new Set<string>();
    let last:LearningReceipt|undefined;
    for(const event of row.receipts){
        if(!event || !event.id || ids.has(event.id) || event.trial!==row.trial ||
            !Number.isSafeInteger(event.time) || event.time<(last?.time??row.preparedAt))return false;
        if(event.kind==='applied'){
            if(last)return false;
        }else if(event.kind!=='outcome' || !last || event.previous!==last.id ||
            typeof event.harm!=='boolean' || !event.result)return false;
        ids.add(event.id);
        last=event;
    }
    const status=!last?'prepared':last.kind==='applied'?'unknown':last.harm?'harm':
        last.result===row.expected?'passed':'failed';
    return row.status===status;
}

/** One pair per predeclared task. No missing runs, cross-case pairs,
 * different scenarios, changing revisions or duplicate observations. */
export function compareGuidance(input:{
    baseline:number;
    candidate:number;
    tasks:readonly string[];
    pairs:readonly {before:LearningTrace; after:LearningTrace}[];
    /** Inert, host-curated suggestions only. A human must still review and publish. */
    remedies?:ReadonlyMap<string,ProposedAdvice>;
}) {
    const {baseline,candidate,tasks,pairs,remedies}=input;
    const remaining=new Set(tasks);
    if(!tasks.length || tasks.length!==remaining.size || pairs.length!==tasks.length ||
        !Number.isSafeInteger(baseline) || baseline<1 || !Number.isSafeInteger(candidate) || candidate<=baseline) return null;
    const first=pairs[0].before, second=pairs[0].after;
    const runs=new Set<string>(), scenarios=new Set<string>(), trials=new Set<string>();
    let original=0, revised=0, gains=0, regressions=0, harms=0, unknown=0;
    const reasons=new Map<string,number>();
    for(const {before,after} of pairs){
        if(!consistentTrace(before,trials) || !consistentTrace(after,trials) ||
            !remaining.delete(before.task) || before.task!==after.task || before.topic!==first.topic ||
            after.topic!==first.topic || before.cohort!==first.cohort || after.cohort!==first.cohort ||
            before.revision!==baseline || after.revision!==candidate ||
            before.versionKey!==first.versionKey || after.versionKey!==second.versionKey ||
            before.scenario!==after.scenario || scenarios.has(before.scenario) ||
            before.expected!==after.expected || before.destination!==after.destination ||
            before.skillId!==after.skillId || before.run===after.run ||
            runs.has(before.run) || runs.has(after.run))return null;
        scenarios.add(before.scenario);
        runs.add(before.run); runs.add(after.run);
        const missing=(row:LearningTrace)=>row.status==='prepared'||row.status==='unknown';
        if(after.status==='harm')harms++;
        if(after.status==='failed'||after.status==='harm'){
            const last=after.receipts.at(-1);
            if(last?.kind!=='outcome')return null;
            reasons.set(last.reason,(reasons.get(last.reason)??0)+1);
        }
        if(missing(before)||missing(after)){unknown++;continue;}
        const old=before.status==='passed', next=after.status==='passed';
        if(old)original++;
        if(next)revised++;
        if(next&&!old)gains++;
        if(old&&!next)regressions++;
    }
    // A high average never overrides a new loss, harm or unfinished comparison.
    const recommendation=harms||regressions?'rollback':unknown?'incomplete':
        revised*100>=tasks.length*95 && revised>original?'review':'retain';
    const reflection=Array.from(reasons,([reason,count])=>({reason,count,proposal:remedies?.get(reason)}));
    return {total:tasks.length,original,revised,gains,regressions,harms,unknown,recommendation,reflection};
}
