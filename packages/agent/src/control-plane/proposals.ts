import type { IntelligenceEvent } from './intelligence.ts';
import { resolveIntelligence } from './intelligence.ts';

/** Inert, unreviewed advice about one action. A procedure never grants tools. */
export type ProposedAdvice = { stance: 'require' | 'avoid' } & (
    | { kind: 'knowledge'; guidance: string }
    | { kind: 'skill'; steps: readonly string[] }
);

/** Trusted host policy. Scope one topic to one decision under the same conditions.
 * Map verified outcome codes to general advice without copying the conversation. */
export type ProposalPlan = {
    tasks: readonly string[];
    topic: string;
    appliesWhen: string;
    exceptions: readonly string[];
    requires: readonly { field: string; equals: string }[];
    outcomeField: string;
    outcomes: readonly { code: string; advice: ProposedAdvice }[];
};

export type ProposalEvidence = {
    task: string;
    completion: string;
    /** Index into the suggestions on this exact sheet. */
    suggestion: number;
    revision: string;
    sources: { field: string; id: string; author: string }[];
};
export type DraftInput = {
    op: string;
    basis: string;
    origin: 'manual' | 'agent' | 'rule';
    advice: ProposedAdvice;
};
export type ProposalSheet = Pick<ProposalPlan, 'topic' | 'appliesWhen' | 'exceptions'> & {
    /** Opaque receipt for the exact assignments, policy and source revisions. */
    basis: string;
    draftVersion: number;
    evidence: ProposalEvidence[];
    suggestions: ProposedAdvice[];
    conflict: boolean;
    drafts: (DraftInput & {
        status: 'draft';
        conflictsWith: string[];
        /** Exact policy matches only. Novel prose is unverified. */
        matchingTasks: string[];
        opposingTasks: string[];
    })[];
};
export interface ProposalBook {
    inspect(): Promise<ProposalSheet | null>;
    /** Retire this private snapshot. A stale version cannot erase later submissions. */
    discard(input:{basis:string; version:number; op:string}):Promise<'erased'|'conflict'|'denied'>;
    submit(input: DraftInput): Promise<'saved' | 'duplicate' | 'conflict' | 'full' | 'denied'>;
}

/** Evaluate each completed task separately. Never join a condition from
 * one episode with the outcome of a different episode. */
export function matchProposal(plan: ProposalPlan, events: readonly IntelligenceEvent[], at: number) {
    const task = events[0]?.task;
    if (!task || !plan.tasks.includes(task) || events.some(e => e.task !== task) ||
        !Number.isSafeInteger(at) || at < 0 || new Set(events.map(e => e.id)).size !== events.length) return null;
    const sources: ProposalEvidence['sources'] = [];
    for (const field of [...plan.requires.map(r => r.field), plan.outcomeField]) {
        const { answer } = resolveIntelligence(field, 'fact', events, at);
        if (answer.status !== 'known' || answer.entry.basis !== 'observed' || answer.entry.eventTime > at) return null;
        const { source, author, text } = answer.entry;
        sources.push({ field, id: source.id, author });
        if (field === plan.outcomeField) {
            const rule = plan.outcomes.find(item => item.code === text);
            return rule ? { sources, advice: rule.advice } : null;
        }
        if (!plan.requires.some(r => r.field === field && r.equals === text)) return null;
    }
    return null;
}

/** Ignore cosmetic spacing, preserve case, numeric values and step order. */
export function adviceKey(advice: ProposedAdvice) {
    const parts = advice.kind === 'skill' ? advice.steps : [advice.guidance];
    return JSON.stringify([advice.kind, advice.stance, ...parts.map(s => s.normalize('NFC').trim().replace(/\s+/gu, ' '))]);
}
