import {discoverKnowledge, guidanceSubject, type KnowledgeDiscovery} from './knowledge-discovery.ts';
import type {LoopSettings} from './types.ts';
import {requestedWorkspaceSkill,relevantEntries} from './workspace-policy.ts';

/** Selection can only narrow a pre-authorized collection. Preserve catalog
 * order when injecting selected tools and skills into a stable prefix. */
export function eligibleSimilarity(score:number,minimum=0.45){
    return Number.isFinite(score) && score>=minimum && score>=-1.00001 && score<=1.00001;
}
export function selectedNames(rows:readonly {name:string;similarity:number}[],allowed:readonly string[],limit=3){
    const grant=new Set(allowed),chosen=new Set<string>();
    for(const row of rows){
        if(chosen.size>=limit)break;
        if(grant.has(row.name)&&eligibleSimilarity(row.similarity))
            chosen.add(row.name);
    }
    return chosen;
}

export function smartDiscoveryEnabled(loop?:LoopSettings){
    return (loop?.mode??'smart')==='smart' && loop?.maxModelPasses!==1;
}

export const clarifyGuidance='Which topic or version do you mean? Please include the detail that distinguishes it.';
export const splitGuidance='Please ask about the guidance and the workspace action separately so I can verify each result.';

type Entry={name:string;description:string};
type Skill=Entry & {id:string};
export async function discoverSmartTurn(input:KnowledgeDiscovery,query:string,loop:LoopSettings|undefined,
    skills:Skill[],tools:Entry[],signal:AbortSignal,onQuery?:(text:string,vector:Float32Array)=>void){
    if(!smartDiscoveryEnabled(loop) || !query.trim() || query.length>2048)return;
    const subject=guidanceSubject(query);
    const rank=!input.rank?input.embeddings?.turn(input.recipient,input.destination,signal,onQuery):undefined;
    const binding={...input,skills:skills.filter(s=>input.skills.includes(s.id)).map(s=>s.id)};
    let reason:string='denied';
    const memory=await discoverKnowledge(binding,query,loop?.skillMode==='off',signal,{
        ...(rank&&{rank}),decline:value=>{reason=value;},
    });
    signal.throwIfAborted();
    if(memory){
        // A strict evidence turn cannot also execute a separate workspace
        // operation. Keep those requests out of generation until 9E.
        const clauses=query.split(/\b(?:also|and then|then|and)\b|[?;]\s+/i);
        if(clauses.length>1 && clauses.some(c=>relevantEntries(c,tools).length))
            return {clarification:splitGuidance};
        return {memory};
    }
    if(reason==='denied')throw Error('Workspace guidance is unavailable.');
    if(reason==='ambiguous')return {clarification:clarifyGuidance};
    // A match on the current request never grants access on a later one.
    if(!rank)return;
    // An empty library clears stale cached labels. Open a fresh turn for
    // separately granted tools and skills, even before the first publication.
    if(reason==='empty')return {rank:input.embeddings!.turn(input.recipient,input.destination,signal,onQuery),subject};
    return {rank,subject};
}

/** Use only approved metadata after the guidance check. Exact skill names
 * and the existing lexical fallback remain authoritative. */
export async function discoverHostedEntries(discovery:Awaited<ReturnType<typeof discoverSmartTurn>>,
    query:string,tools:Entry[],skills:Skill[],loop:LoopSettings|undefined){
    if(!discovery?.rank)return;
    const candidates=loop?.skillMode==='relevant'&&!requestedWorkspaceSkill(query,skills)?skills:[];
    const inputs=[...tools.map(t=>({key:t.name,category:'tool',entry:t})),
        ...candidates.map(s=>({key:s.id,category:'skill',entry:s}))];
    if(!inputs.length || inputs.length>24)return;
    const batch=inputs.map(({key,category,entry})=>({
        topic:category+'.'+key,revision:1,stamp:'granted-'+category,
        appliesWhen:(entry.name.replace(/_/g,' ')+' '+entry.description).slice(0,1024),
    }));
    const {scores}=await discovery.rank(discovery.subject,batch,true);
    if(!scores)return;
    function matching(category:string){
        const ranked=inputs.flatMap(({key,category:type},i)=>type===category?[{name:key,similarity:scores![i]!}]:[])
            .sort((a,b)=>b.similarity-a.similarity);
        return selectedNames(ranked,ranked.map(r=>r.name));
    }
    return {tools:matching('tool'),skills:candidates.length?matching('skill'):undefined};
}
