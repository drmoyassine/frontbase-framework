import type {EmbeddingIndex,EmbeddingResult} from './embeddings.ts';
import {contextPermissions} from './context-permissions.ts';
import {type MemoryDestination, type MemoryRecipient, type MemoryReference} from './memory.ts';
import type {PublishedKnowledge} from './knowledge.ts';

export type KnowledgeUse = {
    topic:string; revision:number; kind:'knowledge'|'skill'; skillId?:string;
};
/** Host-only reference. A ranker sees only the cleared applicability text. */
export type KnowledgeCard = KnowledgeUse & {
    /** Signed identity of the authorized revision, never sent to the model. */
    stamp:string;
    /** Explicit host qualifiers remain mandatory even when a rival is hidden. */
    qualifiers:readonly string[];
    matches:(recipient:MemoryRecipient,destination:MemoryDestination)=>boolean;
    /** Revalidate the approved revision and both grants before revealing this label. */
    authorize:(card:KnowledgeCard,recipient:MemoryRecipient,destination:MemoryDestination,signal:AbortSignal)=>Promise<boolean>;
    appliesWhen:string;
    source:MemoryReference;
};
export type KnowledgeRanker = (query:string,labels:readonly string[],signal:AbortSignal)=>
    Promise<readonly number[]|undefined>;
export type KnowledgeDiscovery = {
    recipient:MemoryRecipient;
    destination:MemoryDestination;
    /** Resolve only the topics assigned to this published profile and case. */
    catalog:(signal:AbortSignal)=>Promise<readonly KnowledgeCard[]>;
    /** Approved skill IDs from this profile, again restricted by the host. */
    skills:readonly string[];
    /** Local similarity scores in input order. Never send this input to a provider. */
    rank?:KnowledgeRanker;
    /** Optional host-owned index. Explicit legacy rankers retain precedence. */
    embeddings?:EmbeddingIndex;
    onEmbedding?:(result:EmbeddingResult & {elapsedMs:number})=>void;
    /** Optional, trusted preparation observer. Cannot report a successful application. */
    prepare?:import('./learning.ts').LearningRun['prepare'];
    onUse?:(receipt:KnowledgeUse & {cost:number;measurement:string})=>void;
};

/** Keep conditions, exceptions, polarity and step order inseparable. */
export function guidanceText(entry:PublishedKnowledge) {
    const {advice}=entry;
    const steps=advice.kind==='skill'?advice.steps:[advice.guidance];
    return [ ...steps.map((line,i)=>(advice.stance==='avoid'?'Avoid: ':i?'Step '+(i+1)+': ':'Action: ')+line),
        'When: '+entry.appliesWhen,
        ...entry.exceptions.map(e=>'Except: '+e)].join('\n');
}

const terms=(text:string)=>new Set((text.toLowerCase().match(/[a-z0-9]+/g)??[])
    .filter(w=>!['a','an','the','what','how','when','which','should','i','we','do','is','it','please','for','to','of','in','and','on','my','our','next','step'].includes(w)));

/** Select at most one whole revision. Ambiguity is not a reason to guess. */
export function chooseGuidance(query:string,labels:readonly string[],scores?:readonly number[]) {
    if (!query.trim() || !labels.length || labels.length>24 || (scores && (scores.length!==labels.length ||
        Array.from(scores).some(n=>!Number.isFinite(n)||Math.abs(n)>1.00001)))) return -1;
    const words=terms(query);
    if (!words.size) return -1;
    const candidates=labels.map((label,index)=>{
        const tokens=terms(label);
        const matches=[...tokens].filter(t=>words.has(t)).length;
        const exact=!!matches && matches===tokens.size;
        return {index,exact,tokens:[...tokens],score:scores?.[index]??0};
    });
    const exact=candidates.filter(c=>c.exact);
    if(exact.length>1)return -1;
    const [first,second]=candidates.sort((a,b)=>b.score-a.score);
    const best=exact[0]??first;
    if(!best.exact && (best.score<0.45 || (second && best.score-second.score<0.08)))return -1;
    // A generic subject cannot establish an unspoken qualifier, even
    // when there is no competing card. A paraphrase can still introduce
    // distinct terms and qualify on score and margin.
    if(!best.exact && best.tokens.length>1){
        const subject=[...words].filter(t=>!['action','first','start','check','about','tell','me','help','with','steps'].includes(t));
        if(!subject.length||candidates.some(c=>subject.every(t=>c.tokens.includes(t))))return -1;
    }
    // A semantic score cannot choose a city, year or other differing value
    // between parallel labels. Require the distinguishing term explicitly.
    if(best.tokens.length>=2)for(const rival of candidates){
        if(rival.index===best.index || rival.tokens.length!==best.tokens.length)continue;
        const changed=best.tokens.flatMap((t,i)=>rival.tokens[i]===t?[]:[i]);
        if(!changed.length)return -1;
        if(changed.length===1 && (!words.has(best.tokens[changed[0]]) || words.has(rival.tokens[changed[0]])))return -1;
    }
    return best.index;
}

export function guidanceSubject(query:string){
    return query.replace(/\?\s*(?:copy|reply|respond|answer|return|format|output)\b[^?]*$/i,'').trim()||query;
}

export type DiscoveryProbe={
    decline:(reason:'empty'|'unrelated'|'ambiguous'|'denied')=>void;
    rank?:ReturnType<EmbeddingIndex['turn']>;
};
export async function discoverKnowledge(input:KnowledgeDiscovery,query:string,skillsOff:boolean,signal:AbortSignal,probe?:DiscoveryProbe) {
    const {recipient,destination,catalog,rank,onUse,prepare}=input;
    const index=rank?undefined:input.embeddings;
    const deny=()=>{index?.clear();probe?.decline('denied');return null;};
    const permissions=contextPermissions(recipient,destination);
    if (!permissions || recipient.scope.preset!=='shared' || !query.trim() || query.length>2048) return deny();
    const eligible=(card:KnowledgeCard)=>card.matches(recipient,destination) &&
        (card.kind==='knowledge' || (!skillsOff && !!card.skillId && input.skills.includes(card.skillId)));
    signal.throwIfAborted();
    // A failed authorization lookup makes the previous cache just as stale
    // as a denial. Propagate the error so a caller cannot treat it as a miss.
    async function checked<T>(read:()=>Promise<T>){
        try{return await read();}
        catch(error){deny();throw error;}
    }
    const load=(abort:AbortSignal)=>checked(async()=>(await catalog(abort)).filter(eligible));
    const cards=await load(signal);
    if (!cards.length){index?.clear();probe?.decline('empty');return null;}
    if (cards.length>24 || new Set(cards.map(c=>c.topic)).size!==cards.length) return deny();
    // A stale competitor can change the winner or the ambiguity margin. Reject the
    // pool rather than retrying with a smaller set. Check serially to bound DB work.
    // A host may reuse and mutate card objects between reads. Pin scalar
    // identities before authorization so a change cannot update both sides.
    const identity=(c:KnowledgeCard)=>JSON.stringify([c.topic,c.stamp,c.revision,c.kind,c.skillId,c.appliesWhen,c.qualifiers]);
    const versions=new Set(cards.map(identity));
    async function cleared(pool:readonly KnowledgeCard[],abort:AbortSignal) {
        for (const card of pool) {
            abort.throwIfAborted();
            if (!permissions?.matches(recipient,destination) || typeof card.authorize!=='function' ||
                !await checked(()=>card.authorize(card,recipient,destination,abort))) return false;
        }
        return !abort.aborted && permissions?.matches(recipient,destination) && pool.every(c=>eligible(c) && versions.has(identity(c)));
    }
    if (!await cleared(cards,signal)) return deny();
    const labels=cards.map(c=>c.appliesWhen);
    signal.throwIfAborted();
    // A trailing format request can drown out a short subject in MiniLM.
    // Preserve the full message at the model boundary.
    const subject=guidanceSubject(query);
    const started=index?performance.now():0;
    const report=await (probe?.rank??index?.turn(recipient,destination,signal))?.(subject,cards);
    if(report)input.onEmbedding?.({...report,elapsedMs:performance.now()-started,
        ...(report.scores && {scores:[...report.scores]})});
    const scores=report?.scores ?? await rank?.(subject||query,labels,signal);
    signal.throwIfAborted();
    if(cards.some(c=>!versions.has(identity(c))))return deny();
    const picked=cards[chooseGuidance(subject||query,labels,scores)];
    const words=terms(subject);
    // A formatting suffix may contain another requested qualifier. Removing
    // it for similarity must never turn two competing choices into one.
    const full=terms(query);
    const conflict=picked && subject!==query && cards.some(c=>c!==picked &&
        c.qualifiers.some(t=>!picked.qualifiers.includes(t) && full.has(t) && !words.has(t)));
    if (!picked || conflict || !picked.qualifiers.every(t=>words.has(t))) {
        // Missing qualifiers and competing references require clarification.
        // An unrelated request can still use the normal workspace route.
        const plausible=!!picked || labels.some((label,i)=>{
            const tokens=[...terms(label)];
            const common=tokens.filter(t=>words.has(t)).length;
            const subject=tokens.filter(t=>!cards[i].qualifiers.includes(t));
            return !!common && (common===tokens.length || common>=2 ||
                (subject.length>0 && subject.every(t=>words.has(t))) || (scores?.[i]??0)>=0.45);
        }) || !!scores?.some(v=>v>=0.45);
        probe?.decline(plausible?'ambiguous':'unrelated');
        return null;
    }
    const {topic,revision,kind,skillId}=picked;
    const receipt:KnowledgeUse={topic,revision,kind,...(skillId && {skillId})};
    const source:MemoryReference={
        async read(who,where,abort) {
            abort.throwIfAborted();
            if (!permissions.matches(who,where) || !eligible(picked)) return deny();
            const current=await load(abort);
            // Do not reuse a result from a different candidate pool, or
            // silently try a lower-ranked topic on revocation or replacement.
            if(current.length!==versions.size || new Set(current.map(identity)).size!==versions.size ||
                current.some(row=>!versions.has(identity(row))))return deny();
            const winner=current.find(row=>row.topic===topic)!;
            // The winner's read performs its own live check. Revalidate rivals too.
            if (!await cleared(current.filter(row=>row!==winner),abort)) return deny();
            const value=await checked(()=>winner.source.read(who,where,abort));
            abort.throwIfAborted();
            return value && permissions.matches(who,where) && eligible(picked) &&
                current.every(c=>versions.has(identity(c)))?value:deny();
        },
    };
    return {recipient,destination,source,guidance:{receipt,onUse,prepare:prepare && ((signal:AbortSignal)=>prepare(picked,signal))}};
}
