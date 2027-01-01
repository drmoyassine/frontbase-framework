import {contextPermissions, memoryBinding, resolveMemoryAccess, type MemoryResolution, smartDiscoveryEnabled,
    type FrontbaseWorkspaceDraft, type KnowledgeDiscovery, type MemoryDestination} from '@frontbase/agent/control-plane';

/** A consumer resolves approved library cards using its own live assignments.
 * Inputs come from the authenticated session and published revision only. */
export type WorkspaceDiscovery=(context:{
    tenant:string;user:string;agent:{id:string;revision:string};
    destination:MemoryDestination;signal:AbortSignal;
})=>Promise<KnowledgeDiscovery|null>;

export async function assignedDiscovery(resolve:WorkspaceDiscovery,tenant:string,user:string,revision:number,
    destination:MemoryDestination,signal:AbortSignal){
    const agent={id:'workspace.'+user,revision:String(revision)};
    const bound=await resolve({tenant,user,agent:{...agent},destination,signal});
    signal.throwIfAborted();
    if(!bound)return null;
    const {recipient}=bound;
    if(bound.destination!==destination || !memoryBinding(recipient) || recipient.scope.tenant!==tenant ||
        recipient.scope.preset!=='shared' || recipient.actor.kind!=='user' || recipient.actor.issuer!=='frontbase' ||
        recipient.actor.id!==user || recipient.agent.id!==agent.id || recipient.agent.revision!==agent.revision)
        throw Error('Workspace guidance assignment changed.');
    // Some host adapters return a full resolution in place of the identity tuple.
    // An explicit denial must narrow access even when the card has another live resolver.
    // This check never replaces the per-card authorization and final read checks.
    if (('actorGrant' in recipient || 'agentGrant' in recipient) &&
        !resolveMemoryAccess(recipient as MemoryResolution,destination))
        throw Error('Workspace guidance assignment changed.');
    return bound;
}

export function guidanceEnabled(draft:FrontbaseWorkspaceDraft){
    return smartDiscoveryEnabled(draft.loop) && (!draft.context?.memory || draft.context.memory.preset==='personal');
}

/** Stateless browser bridge. Return cleared labels first, then only the
 * requested revision from the same live catalog. No browser field grants access. */
export async function browserGuidance(binding:KnowledgeDiscovery,draft:FrontbaseWorkspaceDraft,
    read:string|null,signal:AbortSignal){
    const {recipient,destination}=binding;
    const permissions=contextPermissions(recipient,destination);
    if(!permissions || destination!=='browser' || binding.prepare)return null;
    const skills=draft.loop?.skillMode==='off'?[]:draft.skills.filter(s=>binding.skills.includes(s));
    const cards=(await binding.catalog(signal)).filter(c=>c.matches(recipient,destination) &&
        (c.kind==='knowledge'||(!!c.skillId && skills.includes(c.skillId))));
    if(cards.length>24 || new Set(cards.map(c=>c.topic)).size!==cards.length)return null;
    for(const card of cards){
        signal.throwIfAborted();
        if(!await card.authorize(card,recipient,destination,signal))return null;
    }
    signal.throwIfAborted();
    if(!permissions.matches(recipient,destination) || !cards.every(c=>c.matches(recipient,destination)))return null;
    const labels=cards.map(({topic,revision,stamp,kind,skillId,qualifiers,appliesWhen})=>
        ({topic,revision,stamp,kind,skillId,qualifiers,appliesWhen}));
    const bytes=new TextEncoder().encode(JSON.stringify([memoryBinding(recipient),labels]));
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const pool=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    if(read===null){
        const {actor,agent,scope}=recipient;
        if(scope.preset!=='shared')return null;
        return {recipient:{
            actor:{kind:actor.kind,id:actor.id,issuer:actor.issuer},agent:{id:agent.id,revision:agent.revision},
            scope:{tenant:scope.tenant,workspace:scope.workspace,preset:scope.preset,space:scope.space,audience:scope.audience},
        },labels,pool,skills};
    }
    const target=cards.find((_,i)=>read===pool+'.'+i);
    if(!target)return null;
    const value=await permissions.guard(target.source).read(recipient,destination,signal);
    return value?{value}:null;
}
