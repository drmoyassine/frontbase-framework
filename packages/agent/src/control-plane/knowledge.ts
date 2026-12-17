import type {MemoryDestination, MemoryRecipient, MemoryScope, ResolveMemory} from './memory.ts';
import type {ProposalPlan, ProposedAdvice, ProposalSheet} from './proposals.ts';

/** Only these fields can leave the private case. No prompt, grants or executable code. */
export type KnowledgeText = {
    appliesWhen:string;
    exceptions:readonly string[];
    advice:ProposedAdvice;
};
export type KnowledgeSelection = {source:string; basis:string; draft:string; suggestion:number};

/** Trusted host bindings. Resolve the original author's live assignment
 * separately from the reviewer and the intended shared readership. */
export type KnowledgeOrigin = {
    /** One explicitly submitted, not implicitly related, proposal. */
    nominated:KnowledgeSelection;
    plan:ProposalPlan;
    author:ResolveMemory;
    /** Only supply to a human explicitly authorized to review this source. */
    reviewer?:ResolveMemory;
    audience:Extract<MemoryScope,{preset:'shared'}>;
    /** Confidential strings to suppress, and exact editorially cleared wording.
     * Both come from application policy, never from a draft or model. */
    privateTerms:readonly string[];
    cleared:readonly KnowledgeText[];
};
export type KnowledgePolicy = {
    topic:string;
    audience:ResolveMemory;
    origin:(key:string) => Promise<KnowledgeOrigin|null>;
    retentionMs:number;
    keepRevisions:number;
};
export type PublishedKnowledge = KnowledgeText & {
    revision:number;
    publishedAt:number;
    expiresAt:number;
    restoredFrom?:number;
};
export type KnowledgePreview = {
    version:number;
    ticket:string;
    draft:Omit<ProposalSheet['drafts'][number], 'conflictsWith'>;
    evidence:ProposalSheet['evidence'];
    candidate:KnowledgeText|null;
    conflicts:boolean;
};
export type KnowledgeCommand = {op:string; version:number} & (
    | {action:'approve'|'reject'; selection:KnowledgeSelection; ticket:string}
    | {action:'publish'; approval:string}
    | {action:'rollback'; revision:number}
    | {action:'withdraw'}
);
export interface KnowledgeLibrary {
    verification(plan:import('./verification.ts').VerificationPlan):Promise<import('./verification.ts').OutcomeVerifier|null>;
    learning(plan:import('./learning.ts').LearningPlan):Promise<import('./learning.ts').LearningRun|null>;
    preview(selection:KnowledgeSelection):Promise<KnowledgePreview|null>;
    decide(command:KnowledgeCommand):Promise<'saved'|'duplicate'|'conflict'|'denied'>;
    current(destination:MemoryDestination):Promise<PublishedKnowledge|null>;
    /** Materialize from live, authorized content. Private evidence stays in the host. */
    card(recipient:MemoryRecipient,destination:MemoryDestination,skillId?:string,qualifiers?:readonly string[]):Promise<import('./knowledge-discovery.ts').KnowledgeCard|null>;
    history():Promise<{
        version:number;
        decision?:{action:'approve'|'reject'; op:string; expiresAt:number; selection:KnowledgeSelection};
        /** Nominated references are visible only to authorized human reviewers. */
        active:number|null;
        revisions:(PublishedKnowledge & {selection:KnowledgeSelection})[];
    }|null>;
    prune():Promise<boolean>;
    close():void;
}
