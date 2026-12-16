import {
    adviceKey, matchProposal, type ProposedAdvice, type DraftInput, type IntelligenceEvent,
    type ProposalBook, type ProposalEvidence, type ProposalPlan, type ProposalSheet,
} from '@frontbase/agent/control-plane';
import { z } from 'zod';
import { offlineRequest, type OfflineStore, type offlineSigner } from './offline-store.js';

const key = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/);
const text = z.string().trim().min(1).max(384).refine(value => !value.includes('\0'));
const stance = z.enum(['require','avoid']);
const advice = z.discriminatedUnion('kind', [
    z.object({kind:z.literal('knowledge'), stance, guidance:text}).strict(),
    z.object({kind:z.literal('skill'), stance, steps:z.array(text).min(1).max(6)}).strict(),
]);
export { advice as proposalAdvice };
const policy = z.object({
    tasks:z.array(key).min(1).max(8),
    topic:key, appliesWhen:text, exceptions:z.array(text).max(8),
    requires:z.array(z.object({field:key, equals:key}).strict()).max(8),
    outcomeField:key,
    outcomes:z.array(z.object({code:key, advice}).strict()).min(1).max(16),
}).strict().refine(p => new Set(p.tasks).size === p.tasks.length &&
    new Set([...p.requires.map(r => r.field), p.outcomeField]).size === p.requires.length + 1 &&
    new Set(p.outcomes.map(r => r.code)).size === p.outcomes.length);
const draft = z.object({
    op:z.string().uuid().transform(value => value.toLowerCase()),
    basis:z.string().regex(/^[a-f0-9]{64}$/), origin:z.enum(['manual','agent','rule']), advice,
}).strict().refine(d => new TextEncoder().encode(JSON.stringify(d)).length <= 6144);
const maxDrafts = 16;
const entries = z.array(draft).max(maxDrafts);

type SourcePage = {
    episode: {status:string; completion?:string} | null;
    events: {id:string; kind:string; time:number}[];
    evidence: IntelligenceEvent[];
    revision: string;
    current: () => Promise<boolean>;
};
export type ProposalStorage = {
    sign: ReturnType<typeof offlineSigner>;
    store: (scope:string, recheck:() => Promise<boolean>) => OfflineStore;
};

/** Private to the initiating user, agent revision and memory assignment.
 * Nothing here is a memory reference, executable procedure or published rule. */
export function proposalBook(input: ProposalPlan, author: string, storage: ProposalStorage,
    scan:(task:string) => Promise<SourcePage | null>, permitted:(write?:boolean) => Promise<boolean>): ProposalBook {
    const plan = policy.parse(input);
    plan.tasks.sort();
    plan.requires.sort((a,b) => a.field < b.field ? -1 : 1);
    plan.outcomes.sort((a,b) => a.code < b.code ? -1 : 1);

    async function open() {
        if (!await permitted()) return null;
        const pages: {task:string; page:SourcePage; completion:string}[] = [];
        for (const task of plan.tasks) {
            const page = await scan(task);
            if (!page || page.episode?.status !== 'complete' || !page.episode.completion) return null;
            const close = page.events.find(e => e.id === page.episode?.completion);
            if (close?.kind !== 'finish' || close.time > Date.now()) return null;
            pages.push({task, page, completion:page.episode.completion});
        }
        function project() {
            const now = Date.now();
            const evidence: ProposalEvidence[] = [];
            const suggestions: ProposedAdvice[] = [];
            for (const {task,page,completion} of pages) {
                const match = matchProposal(plan,page.evidence,now);
                if (!match) return null;
                const key = adviceKey(match.advice);
                let suggestion = suggestions.findIndex(s => adviceKey(s) === key);
                if (suggestion < 0) suggestion = suggestions.push(match.advice) - 1;
                evidence.push({task, completion, revision:page.revision, sources:match.sources, suggestion});
            }
            return {evidence, suggestions};
        }
        const projection = project();
        if (!projection) return null;
        const basis = await storage.sign('proposal-basis-v1', author, plan, projection.evidence);
        const scope = await storage.sign('private-proposals-v1', author, basis);
        async function current(write=false) {
            for (const {page} of pages) if (!await page.current()) return false;
            if (!await permitted(write)) return false;
            // Validity can change even with exactly the same storage revisions.
            const fresh = project();
            return !!fresh && JSON.stringify(fresh.evidence) === JSON.stringify(projection?.evidence);
        }
        const store = storage.store(scope, () => current(true));
        const result = await store.sync({scope, changes:[]}, new Date().toISOString());
        if (result.more || result.records.length > 1) return null;
        const row = result.records[0];
        if (row && (row.kind !== 'record' || row.key !== 'drafts' || row.deleted)) return null;
        const drafts = entries.parse(row ? row.value : []);
        if (drafts.some(d => d.basis !== basis) || !await current()) return null;
        return {basis, projection, drafts, store, scope, current, version:row?.version ?? 0};
    }

    async function inspect(): Promise<ProposalSheet | null> {
        try {
            const state = await open();
            if (!state) return null;
            const {basis,projection,drafts} = state;
            const tasksFor = (matches:(s: ProposedAdvice) => boolean) => projection.evidence
                .filter(e => matches(projection.suggestions[e.suggestion]!)).map(e => e.task);
            const positions = [...projection.suggestions, ...drafts.map(d=>d.advice)];
            return {
                topic:plan.topic, appliesWhen:plan.appliesWhen, exceptions:[...plan.exceptions],
                ...structuredClone(projection), basis, draftVersion:state.version,
                conflict:new Set(positions.map(p => p.stance)).size > 1,
                drafts:drafts.map(d => ({...d, status:'draft',
                    matchingTasks:tasksFor(s => adviceKey(s) === adviceKey(d.advice)),
                    opposingTasks:tasksFor(s => s.stance !== d.advice.stance),
                    conflictsWith:drafts.filter(other => d.advice.stance !== other.advice.stance).map(other => other.op)})),
            };
        } catch { return null; }
    }

    async function submit(input: DraftInput): ReturnType<ProposalBook['submit']> {
        const parsed = draft.safeParse(input);
        if (!parsed.success || !await permitted(true)) return 'denied';
        const item = parsed.data;
        const key = adviceKey(item.advice);
        try {
            for (let attempt=0; attempt<3; attempt++) {
                const state = await open();
                if (!state || state.basis !== item.basis || !await permitted(true)) return 'denied';
                if (item.origin === 'rule' && !state.projection.suggestions.some(s => adviceKey(s) === key)) return 'denied';
                const prior = state.drafts.find(d => d.op === item.op);
                if (prior) return JSON.stringify(prior) === JSON.stringify(item) ? 'duplicate' : 'conflict';
                if (state.drafts.some(d => adviceKey(d.advice) === key)) return 'duplicate';
                if (state.drafts.length >= maxDrafts) return 'full';
                const response = await state.store.sync(offlineRequest.parse({
                    scope:state.scope, changes:[{key:'drafts',kind:'record',deleted:false,
                        op:item.op,base:state.version,value:[...state.drafts,item]}],
                }),new Date().toISOString());
                if (!await state.current(true)) return 'denied';
                if (response.accepted.includes(item.op)) return 'saved';
            }
            return 'conflict';
        } catch { return 'denied'; }
    }
    async function discard(input:Parameters<ProposalBook['discard']>[0]):ReturnType<ProposalBook['discard']> {
        try {
            const {basis,version,op}=z.object({
                basis:z.string().regex(/^[a-f0-9]{64}$/), version:z.number().int().positive(),
                op:z.string().uuid().transform(value=>value.toLowerCase()),
            }).strict().parse(input);
            if (!await permitted(true)) return 'denied';
            // A revoked or corrected source may no longer be projectable. The
            // owner can still erase by retained receipt in this author partition.
            const scope=await storage.sign('private-proposals-v1', author, basis);
            const store=storage.store(scope,()=>permitted(true));
            const change={key:'drafts',kind:'record',op,base:version,deleted:true,value:null};
            const result=await store.sync(offlineRequest.parse({scope,changes:[change]}),new Date().toISOString());
            if (!await permitted(true)) return 'denied';
            return result.accepted.includes(op)?'erased':'conflict';
        } catch { return 'denied'; }
    }
    return {inspect, submit, discard};
}
