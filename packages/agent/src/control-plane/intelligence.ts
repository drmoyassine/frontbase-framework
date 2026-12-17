import {requestedField} from './working-state.ts';
import type { CapturedInteraction } from './episodes.ts';
import type { MemoryKind, MemoryReference } from './memory.ts';

/** Only an explicit, single-field English read. Date-only queries refer
 * to the end of that UTC day. Never downgrade an ambiguous past question
 * to a current lookup. A host can pass an exact instant to lookup instead. */
export function intelligenceQuery(text:string):{field:string;asOf?:number}|undefined{
    const input=text.trim();
    if(/\b(?:original|previous|earlier|formerly|before|after|last)\b/i.test(input))return;
    const dated=/^what was (.{1,60}?) (?:on|as of) (\d{4}-\d{2}-\d{2})\??$/i.exec(input);
    if(dated){
        const field=requestedField('what is '+dated[1]);
        const asOf=Date.parse(dated[2]+'T23:59:59.999Z');
        if(field&&Number.isSafeInteger(asOf)&&new Date(asOf).toISOString().slice(0,10)===dated[2])return {field,asOf};
        return;
    }
    const field=requestedField(input);
    if(field)return {field};
}

/** Registered by the trusted host once per authorized entity. Missing tasks
 * must never be silently omitted to make a disagreement disappear. */
export type IntelligenceKind = Exclude<MemoryKind,'note'>;
export type IntelligencePlan = {
    tasks:readonly string[];
    fields:readonly {field:string;kind:IntelligenceKind}[];
};
export type IntelligenceSource={task:string;id:string};
export type IntelligenceEntry = {
    field:string;
    kind:IntelligenceKind;
    source:IntelligenceSource;
    author:string;
    basis:'explicit'|'observed'|'inferred';
    eventTime:number;
    recordedAt:number;
    validFrom:number;
    validUntil?:number;
    text:string;
    replaces?:IntelligenceSource[];
    status:'current'|'conflict'|'proposed'|'expired'|'superseded'|'future'|'invalidated';
};
export type IntelligenceAnswer =
    | {status:'known'; entry:IntelligenceEntry}
    | {status:'unknown'|'conflict'};
export interface IntelligenceProfile {
    lookup(field:string,asOf?:number):Promise<IntelligenceAnswer|null>;
    history(field:string):Promise<IntelligenceEntry[]|null>;
    summary():Promise<string|null>;
    reference(field:string,asOf?:number):MemoryReference;
    forget(field:string):Promise<'erased'|'denied'|'retry'>;
}
export type IntelligenceEvent=CapturedInteraction & {task:string;recordedAt:number};

/** Resolve one field at a point in effective time. A timeline belongs to one
 * basis. The most recent change ends its predecessor even if the new value
 * has since expired. Receipt order and model prose have no voting rights. */
export function resolveIntelligence(field:string,kind:IntelligenceKind,events:readonly IntelligenceEvent[],at:number){
    const history:IntelligenceEntry[]=[];
    const active:IntelligenceEntry[]=[];
    for(const basis of ['explicit','observed','inferred'] as const){
        const lane=events.filter(e=>e.kind!=='assistant'&&e.kind!=='finish'&&e.field===field &&
            (e.kind==='user'?'explicit':e.kind==='proposal'?'inferred':'observed')===basis)
            .sort((a,b)=>(a.validFrom??a.time)-(b.validFrom??b.time)||
                (a.task===b.task?a.order-b.order:a.task<b.task?-1:1));
        let peers:IntelligenceEntry[]=[];
        for(const event of lane){
            const start=event.validFrom??event.time;
            const failed=event.kind==='tool'&&event.outcome!=='ok';
            const entry:IntelligenceEntry={field,kind,source:{task:event.task,id:event.id},author:event.author,
                basis,eventTime:event.time,recordedAt:event.recordedAt,validFrom:start,text:failed?'':event.text,
                ...(event.validUntil!==undefined?{validUntil:event.validUntil}:{}),
                status:start>at?'future':failed?'invalidated':event.validUntil!==undefined&&at>=event.validUntil?
                    'expired':basis==='inferred'?'proposed':'current'};
            // Ties within a task have sequence numbers. Ties between
            // independent tasks remain competing evidence, in either order.
            const prior=peers.filter(row=>row.validFrom<start||row.source.task===event.task);
            const replaced=prior.filter(row=>row.validUntil===undefined||row.validUntil>start);
            if(replaced.length)entry.replaces=replaced.map(row=>row.source);
            for(const row of replaced){
                row.validUntil=start;
                if(start<=at)row.status='superseded';
            }
            peers=peers.filter(row=>!prior.includes(row));
            peers.push(entry);
            history.push(entry);
        }
        for(const row of history)if(row.basis===basis&&row.status==='current')active.push(row);
    }
    const conflict=new Set(active.map(e=>e.text)).size>1;
    if(conflict)for(const entry of active)entry.status='conflict';
    // Equal values from independent channels corroborate one another.
    const preferred=kind==='fact'?'observed':'explicit';
    const entry=active.find(e=>e.basis===preferred)??active[0];
    const answer:IntelligenceAnswer=conflict?{status:'conflict'}:entry?{status:'known',entry}:{status:'unknown'};
    return {answer,history:history.sort((a,b)=>a.validFrom-b.validFrom)};
}
