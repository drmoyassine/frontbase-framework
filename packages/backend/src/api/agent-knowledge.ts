import {openVerification} from './agent-verification.js';
import {openLearning,type LearningStorage} from './agent-learning.js';
import { z } from 'zod';
import {
    contextPermissions, guidanceText, memoryBinding, resolveMemoryAccess, type KnowledgeCard, type AgentMemorySession, type KnowledgeCommand,
    type KnowledgeLibrary, type KnowledgeOrigin, type KnowledgePolicy, type KnowledgeSelection, type PublishedKnowledge,
    type ResolveMemory,
} from '@frontbase/agent/control-plane';
import { offlineRequest, OfflineStore, type offlineSigner } from './offline-store.js';
import { publicWording } from './knowledge-redaction.js';
import type { SecretCipher } from '../db/secret-cipher.js';
import type { DbRunner } from '@frontbase/edge-infra';

const key=z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const id=z.string().uuid().transform(s=>s.toLowerCase());
const integer=z.number().nonnegative().int().safe();
const selection=z.object({source:key,basis:hash,draft:id,suggestion:integer.max(15)}).strict();
const base={op:id,version:integer};
const command=z.discriminatedUnion('action',[
    z.object({...base,action:z.enum(['approve','reject']),selection,ticket:hash}).strict(),
    z.object({...base,action:z.literal('publish'),approval:id}).strict(),
    z.object({...base,action:z.literal('rollback'),revision:integer.min(1)}).strict(),
    z.object({...base,action:z.literal('withdraw')}).strict(),
]);
const proof={selection, seal:hash, by:hash, expiresAt:integer, decidedAt:integer};
const decision=z.object({...proof,action:z.enum(['approve','reject']),op:id}).strict();
const revision=z.object({...proof,publishedBy:hash,revision:integer,publishedAt:integer,restoredFrom:integer.optional()}).strict();
const journal=z.object({
    last:hash, next:integer, active:integer.nullable(), decision:decision.optional(),
    revisions:z.array(revision).max(32),
}).strict();
type Journal=z.infer<typeof journal>;
type Revision=z.infer<typeof revision>;

/** One encrypted journal per shared audience and topic. Keep only receipts,
 * never a second copy of an approved lesson or a private draft. */
export async function openKnowledge(db:DbRunner,cipher:SecretCipher,sign:ReturnType<typeof offlineSigner>,
    open:(resolve:ResolveMemory)=>Promise<AgentMemorySession|null>, policy:KnowledgePolicy):Promise<KnowledgeLibrary|null> {
    const {topic, audience, origin, retentionMs, keepRevisions}=policy;
    if (!key.safeParse(topic).success || !Number.isSafeInteger(retentionMs) || retentionMs<1 ||
        retentionMs>Number.MAX_SAFE_INTEGER-Date.now() || !Number.isInteger(keepRevisions) ||
        keepRevisions<1 || keepRevisions>32) return null;
    const membership=async()=>{
        try { return await audience(); }
        catch { return null; }
    };
    const first=await membership();
    const initial=resolveMemoryAccess(first);
    if (!initial || first?.scope.preset!=='shared') return null;
    const {tenant,binding,partition}=initial;
    const workspace=first.scope.workspace;
    const scope=await sign('knowledge-library-v1',partition,topic);
    const by=await sign('knowledge-reviewer-v1',binding);
    let closed=false;
    async function access(write=false) {
        if (closed) return null;
        const member=await membership();
        const grant=resolveMemoryAccess(member);
        if (!grant || grant.binding!==binding) closed=true;
        if (closed || !member || !grant || (write && (!grant.writable || member.actor.kind!=='user'))) return null;
        return member;
    }
    function store(verify?:()=>Promise<boolean>) {
        return new OfflineStore(db,cipher,sign,tenant,scope,async()=>{
            if (!verify || !await verify() || !await access(true)) throw Error('Knowledge access changed');
        });
    }
    async function load(write=false) {
        if (!await access(write)) return null;
        const result=await store().sync({scope,changes:[]},new Date().toISOString());
        const row=result.records[0];
        if (result.more || result.records.length>1 || (row && (row.kind!=='record' || row.key!=='history' || row.deleted))) return null;
        const state:Journal=row?journal.parse(row.value):{last:'',next:1,active:null,revisions:[]};
        return {state,version:row?.version??0};
    }
    function live(entry:{expiresAt:number;decidedAt:number}) {
        return Date.now()<Math.min(entry.expiresAt,entry.decidedAt+retentionMs);
    }
    function trim(state:Journal) {
        if (state.decision && !live(state.decision)) delete state.decision;
        state.revisions=state.revisions.filter(live).slice(-keepRevisions);
        if (!state.revisions.some(r=>r.revision===state.active)) state.active=null;
    }

    // Review is an explicit host grant for the same human and agent on the
    // source. Ordinary readers need only the named audience. They never get
    // this result, which contains private evidence and review details.
    const policyStamp=(source:KnowledgeOrigin) => sign('knowledge-policy-v1', source.nominated, source.plan, source.audience,
        source.privateTerms, source.cleared);
    type Recheck=()=>Promise<boolean>;
    async function evidence(ref:KnowledgeSelection,review:boolean,guards?:Recheck[]) {
        const member=await access(review);
        if (!member) return null;
        const source=await origin(ref.source);
        if (!source || source.nominated.source!==ref.source || source.nominated.basis!==ref.basis ||
            source.nominated.draft!==ref.draft || source.nominated.suggestion!==ref.suggestion ||
            source.plan.topic!==topic || source.audience.preset!=='shared' ||
            memoryBinding({...member,scope:source.audience})!==binding) return null;
        const stamp=await policyStamp(source);
        const owner=await source.author();
        const grant=resolveMemoryAccess(owner);
        if (!grant || !owner || grant.tenant!==tenant || owner.scope.workspace!==workspace) return null;
        const reviewer=async(record:KnowledgeOrigin)=>{
            const assignment=await record.reviewer?.();
            const permit=resolveMemoryAccess(assignment??null);
            return permit?.partition===grant.partition &&
                memoryBinding({...member,scope:owner.scope})===permit.binding;
        };
        if (review && !await reviewer(source)) return null;
        const session=await open(async()=>{
            const live=await source.author();
            return resolveMemoryAccess(live)?.binding===grant.binding ? live : null;
        });
        if (!session) return null;
        try {
            const sheet=await session.proposals(source.plan).inspect();
            if (!sheet || sheet.basis!==ref.basis || sheet.topic!==topic) return null;
            const draft=sheet.drafts.find(d=>d.op===ref.draft);
            const chosen=sheet.suggestions[ref.suggestion];
            if (!draft || !chosen) return null;
            // A reviewer may replace novel private prose only with the
            // matching registered wording. Never serialize arbitrary prose.
            const supports=sheet.evidence.filter(e=>e.suggestion===ref.suggestion);
            if (!supports.length || (draft.matchingTasks.length &&
                !supports.some(e=>draft.matchingTasks.includes(e.task)))) return null;
            const compatible=draft.advice.kind===chosen.kind && draft.advice.stance===chosen.stance;
            const candidate=compatible ? publicWording({appliesWhen:sheet.appliesWhen,exceptions:sheet.exceptions,advice:chosen},
                source.privateTerms,source.cleared) : null;
            const conflicts=sheet.suggestions.some(s=>s.stance!==chosen.stance);
            const seal=await sign('knowledge-evidence-v1',scope,ref,draft.advice,supports,candidate);
            // The host may revoke the sharing policy itself, even when both
            // underlying memory assignments remain valid.
            const permitted=async()=>{
                const latest=await origin(ref.source);
                return !!latest && await policyStamp(latest)===stamp &&
                    resolveMemoryAccess(await latest.author())?.binding===grant.binding &&
                    (!review || await reviewer(latest)) && !!await access(review);
            };
            if (!await permitted()) return null;
            guards?.push(permitted);
            const {conflictsWith,...selected}=draft;
            return {seal,candidate,conflicts,draft:selected,evidence:sheet.evidence};
        } finally { session.close(); }
    }
    async function ticket(version:number, proof:NonNullable<Awaited<ReturnType<typeof evidence>>>) {
        return sign('knowledge-preview-v1',scope,by,version,proof.seal,proof.draft,proof.conflicts,retentionMs,keepRevisions);
    }
    async function resolve(entry:Revision,review:boolean,guards?:Recheck[]):Promise<PublishedKnowledge|null> {
        if (!live(entry)) return null;
        const proof=await evidence(entry.selection,review,guards);
        if (!proof?.candidate || proof.conflicts || proof.seal!==entry.seal || !live(entry)) return null;
        return {...proof.candidate,revision:entry.revision,publishedAt:entry.publishedAt,
            expiresAt:Math.min(entry.expiresAt,entry.decidedAt+retentionMs),
            ...(entry.restoredFrom!==undefined && {restoredFrom:entry.restoredFrom})};
    }
    async function save(version:number,state:Journal,op:string,verify:()=>Promise<boolean>) {
        trim(state);
        const change={kind:'record',key:'history',deleted:false,op,base:version,value:journal.parse(state)};
        const response=await store(verify).sync(offlineRequest.parse({scope,changes:[change]}),new Date().toISOString());
        return response.accepted.includes(op);
    }

    async function decide(input:KnowledgeCommand):ReturnType<KnowledgeLibrary['decide']> {
        try {
            const parsed=command.safeParse(input);
            if (!parsed.success) return 'denied';
            const cmd=parsed.data;
            const snapshot=await load(true);
            if (!snapshot) return 'denied';
            const {state,version}=snapshot;
            const digest=await sign('knowledge-decision-v1',by,cmd);
            if (version!==cmd.version) return state.last===digest?'duplicate':'conflict';
            trim(state);
            const now=Date.now();
            let verify:()=>Promise<boolean>;
            if ('selection' in cmd) {
                const proof=await evidence(cmd.selection,true);
                if (!proof || cmd.ticket!==await ticket(version,proof)) return 'denied';
                if (cmd.action==='approve' && (!proof.candidate || proof.conflicts)) return 'denied';
                state.decision={selection:cmd.selection,seal:proof.seal,op:cmd.op,by,action:cmd.action,
                    decidedAt:now,expiresAt:now+retentionMs};
                verify=async()=>{
                    const fresh=await evidence(cmd.selection,true);
                    return !!fresh && await ticket(version,fresh)===cmd.ticket && now+retentionMs>Date.now();
                };
            } else if (cmd.action==='withdraw') {
                const active=state.revisions.find(r=>r.revision===state.active);
                if (!active) return 'denied';
                verify=async()=>!!await evidence(active.selection,true);
                state.active=null;
                delete state.decision;
            } else {
                const prior=cmd.action==='publish'?state.decision:state.revisions.find(r=>r.revision===cmd.revision);
                if (!prior || (cmd.action==='publish' &&
                    (!('action' in prior) || prior.action!=='approve' || prior.op!==cmd.approval))) return 'denied';
                const next:Revision={revision:state.next++,publishedAt:now,selection:prior.selection,
                    by:prior.by,publishedBy:by,seal:prior.seal,decidedAt:prior.decidedAt,expiresAt:prior.expiresAt,
                    ...(cmd.action==='rollback' && {restoredFrom:cmd.revision})};
                verify=async()=>!!await resolve(next,true);
                state.revisions.push(next);
                state.active=next.revision;
                delete state.decision;
            }
            state.last=digest;
            if (!await verify()) return 'denied';
            if (!await save(version,state,cmd.op,verify)) return 'conflict';
            return await access(true)?'saved':'denied';
        } catch { return 'denied'; }
    }

    async function routingKey(entry:PublishedKnowledge,destination:string,qualifiers:readonly string[],skillId?:string) {
        const digest=await sign('knowledge-card-v1',scope,entry);
        return sign('knowledge-routing-v1',digest,binding,destination,qualifiers,skillId??null);
    }
    const storage:LearningStorage={
        topic,sign,open,audience:scope,member:()=>access(),
        store:(partition,guard)=>new OfflineStore(db,cipher,sign,tenant,partition,async()=>{
            if(!await guard())throw Error('Learning access changed');
        }),
        async revision(spec,active) {
            // Applications require the live revision. An outcome may
            // arrive later, while its original evidence is retained.
            const snapshot=await load();
            if(!snapshot?.state.active || (active && snapshot.state.active!==spec.revision))return null;
            const row=snapshot.state.revisions.find(r=>r.revision===spec.revision);
            if(!row)return null;
            const entry=await resolve(row,false);
            if(!entry || (entry.advice.kind==='skill')!==!!spec.skillId ||
                (await load())?.version!==snapshot.version)return null;
            return routingKey(entry,spec.destination,spec.qualifiers??[],spec.skillId);
        },
    };
    const library:KnowledgeLibrary={
        async learning(plan) {
            try{return await openLearning(plan,storage);}catch{return null;}
        },
        async verification(plan) {
            try{return await openVerification(plan,storage);}catch{return null;}
        },
        close(){closed=true;},
        decide,
        async preview(input) {
            try {
                const ref=selection.parse(input);
                const snapshot=await load(true);
                if (!snapshot) return null;
                const proof=await evidence(ref,true);
                if (!proof || !await access(true)) return null;
                const {seal,...details}=proof;
                return {...details,version:snapshot.version,ticket:await ticket(snapshot.version,proof)};
            } catch { return null; }
        },
        async current(destination) {
            try {
                if (!destination || !resolveMemoryAccess(await access(),destination)) return null;
                const snapshot=await load();
                if (!snapshot) return null;
                const {state,version}=snapshot;
                const active=state.revisions.find(r=>r.revision===state.active);
                if (!active) return null;
                const guards:Recheck[]=[];
                const result=await resolve(active,false,guards);
                if (!result || (await load())?.version!==version) return null;
                for (const check of guards) if (!await check()) return null;
                if (!resolveMemoryAccess(await access(),destination) || !live(active)) return null;
                return result;
            } catch { return null; }
        },
        async card(recipient,destination,skillId,required=[]) {
            if (memoryBinding(recipient)!==binding) return null;
            const permissions=contextPermissions(recipient,destination);
            if (!permissions) return null;
            const current=library.current;
            const entry=await current(destination);
            if (!entry || memoryBinding(recipient)!==binding) return null;
            const kind=entry.advice.kind;
            if (kind==='skill' ? !skillId : skillId!==undefined) return null;
            const {revision,appliesWhen,expiresAt}=entry;
            if(!Array.isArray(required) || required.length>8 || required.some(t=>
                typeof t!=='string'||!/^[a-z0-9]{1,64}$/i.test(t)))return null;
            const qualifiers=Object.freeze(required.map(t=>t.toLowerCase()));
            const matches=(who:typeof recipient,where:typeof destination)=>
                !closed && Date.now()<expiresAt && permissions.matches(who,where);
            // Keep no guidance body or source evidence in the discovery index.
            // A version number alone cannot distinguish a restored database.
            const stamp=await routingKey(entry,destination,qualifiers,skillId);
            const verified=async(who:typeof recipient,where:typeof destination,signal:AbortSignal)=>{
                if (signal.aborted || !matches(who,where)) return null;
                const active=await current(where);
                if (!active || active.revision!==revision || stamp!==await routingKey(active,destination,qualifiers,skillId)
                    || !permissions.allows(await access()) || signal.aborted || !matches(who,where)) return null;
                return active;
            };
            const authorize:KnowledgeCard['authorize']=async(card,who,where,signal)=>
                card.topic===topic && card.stamp===stamp && card.revision===revision && card.kind===kind &&
                card.skillId===skillId && card.appliesWhen===appliesWhen &&
                card.qualifiers.length===qualifiers.length && qualifiers.every((word,i)=>word===card.qualifiers[i]) &&
                !!await verified(who,where,signal);
            return Object.freeze({topic,revision,kind,appliesWhen,matches,stamp,qualifiers,authorize,...(skillId && {skillId}),
                source:Object.freeze({
                    async read(who:typeof recipient,where:typeof destination,signal:AbortSignal) {
                        const active=await verified(who,where,signal);
                        return active ? {kind:'fact' as const,text:guidanceText(active)} : null;
                    },
                }),
            });
        },
        async history() {
            try {
                const snapshot=await load(true);
                if (!snapshot) return null;
                const {version,state}=snapshot;
                trim(state);
                const revisions:(PublishedKnowledge & {selection:KnowledgeSelection})[]=[];
                const guards:Recheck[]=[];
                for (const row of state.revisions) {
                    const result=await resolve(row,true,guards);
                    if (result) revisions.push({...result,selection:row.selection});
                }
                const d=state.decision;
                const decision=d && (await evidence(d.selection,true,guards))?.seal===d.seal && live(d)
                    ? {op:d.op,action:d.action,selection:d.selection,expiresAt:Math.min(d.expiresAt,d.decidedAt+retentionMs)}:undefined;
                if (!decision && !revisions.length) return null;
                if ((await load(true))?.version!==version || !await access(true)) return null;
                // Do not return a previously permitted source if inspecting
                // another entry took us past its grant or retention window.
                for (const check of guards) if (!await check()) return null;
                if (revisions.some(r=>r.expiresAt<=Date.now()) || (decision && decision.expiresAt<=Date.now())) return null;
                const active=revisions.some(r=>r.revision===state.active)?state.active:null;
                return {version,active,revisions,decision};
            } catch { return null; }
        },
        async prune() {
            try {
                const snapshot=await load(true);
                if (!snapshot) return false;
                const {version,state}=snapshot;
                const before=JSON.stringify(state);
                trim(state);
                if (before===JSON.stringify(state)) return true;
                state.last=await sign('knowledge-prune-v1',by,version);
                return await save(version,state,crypto.randomUUID(),async()=>true);
            } catch { return false; }
        },
    };
    return library;
}
