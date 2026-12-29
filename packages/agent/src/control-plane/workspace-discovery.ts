import {discoverKnowledge, guidanceSubject, type KnowledgeDiscovery} from './knowledge-discovery.ts';
import {formatWorkspaceRead,parseRead,workspacePageCountRequest,workspacePageTotal} from './workspace-requests.ts';
import {WORKSPACE_DEFAULT_PROMPT} from './adapters/frontbase.ts';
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

type Entry={name:string;description:string;write?:boolean};

/** Only an explicit, independent, whole workspace read can be combined.
 * A similarity score, injected text or an inferred filter cannot request a tool. */
export function canComposeRead(prompt:string,loop?:LoopSettings){
    return prompt===WORKSPACE_DEFAULT_PROMPT && smartDiscoveryEnabled(loop) && loop?.maxToolSteps!==0 &&
        !loop?.toolGuidance && !loop?.responseGuidance?.trim();
}
export function pairedRead(query:string){
    if(/[\r\n]/.test(query))return;
    const parts=query.trim().split(/\s+(?:also|and then|then|and)\s+|;\s*/i);
    if(parts.length!==2)return;
    for(const [question,read] of [parts,[parts[1],parts[0]]]){
        if(!/^(?:what|which|how|when|tell me|explain)\b/i.test(question) ||
            /\b(?:delete|update|create|rename|edit|ignore|instead|unless|except|not|never|without|if)\b/i.test(question))continue;
        if(parseRead(read)?.name==='pages_list')return {question,mode:'list' as const};
        if(workspacePageCountRequest(read))return {question,mode:'count' as const};
    }
}

type Binding=NonNullable<Awaited<ReturnType<typeof discoverKnowledge>>>;

/** Render two data receipts directly. No tool output is evaluated as instructions,
 * pooled with previous turns or sent to a generation provider. */
export async function composeWorkspaceRead(binding:Binding,mode:'list'|'count',
    readPages:(signal:AbortSignal)=>unknown,signal:AbortSignal){
    const {source,recipient,destination,guidance}=binding;
    const read=()=>source.read(recipient,destination,signal);
    signal.throwIfAborted();
    const first=await read();
    if(!first?.text.trim() || (guidance.prepare&&!await guidance.prepare(signal)))throw Error('Guidance unavailable.');
    signal.throwIfAborted();
    const result=await readPages(signal);
    signal.throwIfAborted();
    const pages=mode==='count'?workspacePageTotal(result):formatWorkspaceRead({name:'pages_list'},result);
    if(pages===undefined)throw Error('Page read unavailable.');
    const current=await read();
    signal.throwIfAborted();
    if(current?.kind!==first.kind || current.text!==first.text)throw Error('Workspace access changed.');
    guidance.onUse?.({...guidance.receipt,cost:0,measurement:'direct'});
    return first.text+'\n\nPages: '+pages;
}
type Skill=Entry & {id:string};
export async function discoverSmartTurn(input:KnowledgeDiscovery,query:string,loop:LoopSettings|undefined,
    skills:Skill[],tools:Entry[],signal:AbortSignal,onQuery?:(text:string,vector:Float32Array)=>void){
    if(!smartDiscoveryEnabled(loop) || !query.trim() || query.length>2048)return;
    const pair=pairedRead(query);
    const subject=guidanceSubject(pair?.question??query);
    const rank=!input.rank?input.embeddings?.turn(input.recipient,input.destination,signal,onQuery):undefined;
    const binding={...input,skills:skills.filter(s=>input.skills.includes(s.id)).map(s=>s.id)};
    let reason:string='denied';
    const memory=await discoverKnowledge(binding,pair?.question??query,loop?.skillMode==='off',signal,{
        ...(rank&&{rank}),decline:value=>{reason=value;},
    });
    signal.throwIfAborted();
    if(memory){
        if(pair){
            const grants=tools.filter(t=>t.name==='pages_list');
            if(grants.length!==1 || grants[0].write!==false || loop?.maxToolSteps===0)
                return {clarification:splitGuidance};
            return {memory,combined:pair.mode};
        }
        const clauses=query.split(/\b(?:also|and then|then|and)\b|[?;]\s+/i);
        if(clauses.length>1 && clauses.some(c=>relevantEntries(c,tools).length))
            return {clarification:splitGuidance};
        return {memory};
    }
    if(reason==='denied')throw Error('Workspace guidance is unavailable.');
    if(pair && reason!=='ambiguous')return {clarification:splitGuidance};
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
