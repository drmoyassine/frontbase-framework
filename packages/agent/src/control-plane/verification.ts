import type {LearningRun, LearningTarget, LearningTrace} from './learning.ts';
import type {ResolveMemory} from './memory.ts';

export type VerificationRule = {
    id:string;
    version:number;
    source:string;
    /** An authenticated feedback source can only produce a review signal. */
    authority:'application'|'tool'|'feedback';
    trigger:'immediate'|'event'|'scheduled';
    waitMs?:number;
    deadlineMs?:number;
    /** Either a Frontbase record condition or a registered host check. */
    condition?:string;
    custom?:string;
    harmIf?:string;
};

export type VerificationPolicy = {
    actionSource:string;
    actionAuthority:'application'|'tool';
    precondition?:string;
    rules:readonly VerificationRule[];
};
export type VerificationKey = {
    /** Server-issued, private to this assignment, policy and action. */
    ticket:string;
    correlation:string;
};
export type VerificationEvidence = VerificationKey & {
    id:string;
    source:string;
    time:number;
    record:Record<string,unknown>;
} & (
    | {kind:'applied'; authority:'application'|'tool'; decision:string}
    | {kind:'observation'; authority:VerificationRule['authority']; rule:string; version:number;
        previous:string; reason:string}
);
export type VerificationLookup = VerificationKey & {
    rule:string; version:number; source:string; previous:string;
};
export type VerificationPlan = Omit<LearningTarget,'expected'> & {
    resolve:ResolveMemory;
    correlation:string;
    policy:VerificationPolicy;
    /** Host callbacks resolve authorized, immutable data. Never take evidence from a notification. */
    evidence:(id:string,key:VerificationKey)=>Promise<VerificationEvidence|null>;
    before?:(key:VerificationKey)=>Promise<Record<string,unknown>|null>;
    find?:(lookup:VerificationLookup)=>Promise<string|null>;
    custom?:ReadonlyMap<string,(record:Readonly<Record<string,unknown>>)=>boolean|null>;
};
export type VerificationHint = {rule:string; id:string};
export type VerificationResult = 'accepted'|'denied'|'conflict'|'pending';
export type VerifiedOutcome = {
    id:string; version:number;
    state:'pending'|'overdue'|'verified'|'failed'|'harm'|'feedback';
    dueAt?:number;
    deadline?:number;
    /** Only authoritative results participate in comparisons or proposals. */
    trace?:LearningTrace;
    feedback?:{positive:boolean; id:string};
};
export interface OutcomeVerifier {
    prepare:LearningRun['prepare'];
    /** Check immediately before a host-authorized action. Never grants permission to act. */
    beforeAction():Promise<VerificationKey|null>;
    applied(id:string):Promise<VerificationResult>;
    observe(hint:VerificationHint):Promise<VerificationResult>;
    /** Called by a trusted scheduler or a workflow trigger. Safe to resume after restart. */
    check(rule:string):Promise<VerificationResult>;
    /** Poll only due rules on a host scheduler tick, including delayed corrections. */
    scheduled():Promise<{rule:string;result:VerificationResult}[]|null>;
    read():Promise<VerifiedOutcome[]|null>;
    propose(rule:string,...args:Parameters<LearningRun['propose']>):ReturnType<LearningRun['propose']>;
}

// The scoped browser store encrypts these opaque references with the same
// device key as other private local items. No action or verdict is queued.
type Device={
    putLocal(key:string,value:unknown):Promise<void>;
    listLocal<T>(prefix:string):Promise<{key:string;value:T}[]>;
    removeLocal(key:string):Promise<void>;
};
const validId=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function verificationOutbox(device:Device,run:string){
    if(!validId.test(run))throw Error('Invalid verification run');
    const prefix='verify:'+run.toLowerCase()+':';
    function normalize({id,rule}:VerificationHint){
        if(typeof id!=='string'||!validId.test(id)||typeof rule!=='string'||!/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/.test(rule))
            throw Error('Invalid verification hint');
        return {id:id.toLowerCase(),rule};
    }
    async function key(hint:VerificationHint){
        const bytes=new TextEncoder().encode(JSON.stringify(hint));
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        return prefix+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    }
    return {
        async capture(input:VerificationHint){
            const hint=normalize(input);
            await device.putLocal(await key(hint),hint);
        },
        async replay(send:(hint:VerificationHint)=>Promise<VerificationResult>){
            const rows=await device.listLocal<VerificationHint>(prefix);
            let accepted=0;
            for(const row of rows){
                const hint=normalize(row.value);
                if(await key(hint)!==row.key)throw Error('Verification hint changed');
                if(await send(hint)!=='accepted')continue;
                await device.removeLocal(row.key);
                accepted++;
            }
            return {accepted,remaining:rows.length-accepted};
        },
        async discard(input:VerificationHint){
            await device.removeLocal(await key(normalize(input)));
        },
    };
}
