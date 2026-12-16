import type { MemoryReference } from './memory.ts';

/** One immutable observation, within a host-assigned task in a single
 * authorized partition. Order is causal, never arrival time or wall time. */
export type Interaction = {
    id: string;
    order: number;
    time: number;
    text: string;
    validFrom?:number;
    validUntil?:number;
} & (
    | {kind:'user'; field?:string; retryOf?:string}
    | {kind:'application'; field?:string}
    | {kind:'assistant'; replyTo:string; outcome:'ok'|'failed'|'cancelled'}
    | {kind:'tool'; replyTo:string; outcome:'ok'|'failed'; field?:string}
    | {kind:'proposal';field:string}
    | {kind:'finish'}
);
export type CapturedInteraction = Interaction & {author:string};
export type EpisodeClaim = {
    field:string; source:string; author:string; time:number; text:string;
    kind:'user'|'application'|'tool';
};
export type Episode = {
    task:string;
    status:'open'|'incomplete'|'complete';
    count:number;
    missing:number[];
    pending:string[];
    claims:EpisodeClaim[];
    completion?:string;
};

export const maxEpisodeEvents=256;
export const maxEpisodeClaims=16;

export interface EpisodeSession {
    capture(task:string, event:Interaction): Promise<'accepted'|'denied'|'conflict'>;
    read(task:string): Promise<Episode|null>;
    source(task:string, id:string): Promise<CapturedInteraction|null>;
    reference(task:string, field:string): MemoryReference;
}

/** Input is already validated, deduplicated by the log, and restricted to
 * one task. Ambiguous identity or structure fails closed. Never concatenate
 * neighboring subjects to compensate for missing evidence. */
export function assembleEpisode(task:string, input: readonly CapturedInteraction[]): Episode|null {
    if(!input.length || input.length>maxEpisodeEvents)return null;
    const ids=new Set<string>();
    const slots=new Map<number,CapturedInteraction>();
    for(const event of input) {
        if(!Number.isInteger(event.order)||event.order<1||event.order>maxEpisodeEvents||
            slots.has(event.order)||ids.has(event.id))return null;
        ids.add(event.id);
        slots.set(event.order,event);
    }
    const count=input.length;
    const last=Math.max(...slots.keys());
    const missing:number[]=[];
    for(let n=1;n<=last;n++)if(!slots.has(n))missing.push(n);
    // A hole may contain a correction or a failed result. Preserve the
    // immutable observations, but withhold claims until it is repaired.
    if(missing.length)return {task,count,missing,status:'incomplete',pending:[],claims:[]};
    const open=new Set<string>();
    const failed=new Set<string>();
    const claims=new Map<string,EpisodeClaim>();
    let completion:string|undefined;
    let observed=false;
    for(let n=1;n<=last;n++){
        const event=slots.get(n)!;
        if(event.kind==='finish'){
            // Only a trusted host can close the task. Neither a reply nor
            // a single successful operation proves the objective was met.
            // A premature close must never erase the evidence that explains
            // why work is unfinished. A later observation reopens the task.
            if(n===last && observed && !open.size && !failed.size)completion=event.id;
            continue;
        }
        if(event.kind==='proposal')continue;
        observed=true;
        if(event.kind==='user'){
            if(event.retryOf && (open.has(event.retryOf)||!failed.delete(event.retryOf)))return null;
            open.add(event.id);
        }
        if(event.kind==='assistant'||event.kind==='tool'){
            if(!open.has(event.replyTo))return null;
            if(event.outcome!=='ok')failed.add(event.replyTo);
            if(event.kind==='assistant'){
                open.delete(event.replyTo);
                continue;
            }
        }
        if(event.field){
            claims.delete(event.field);
            if(event.kind==='tool'&&event.outcome!=='ok')continue;
            claims.set(event.field,{field:event.field,source:event.id,author:event.author,
                time:event.time,text:event.text,kind:event.kind});
        }
    }
    const pending=Array.from(new Set([...open,...failed]));
    const premature=slots.get(last)?.kind==='finish'&&!completion;
    return {task,count,missing,pending,status:completion?'complete':pending.length||premature?'incomplete':'open',
        claims:[...claims.values()].slice(-maxEpisodeClaims),...(completion&&{completion})};
}
