// Semantic relevance to an available read does not establish a request to read.
// Apply only to the unmodified Smart fixture. Never override an existing decision
// to reject, clarify, read, or transfer. A non-definition keeps its original route.
export function purpose(plan,query,advice,catalog,registry,describe){
    const profile=registry?.profile;
    if(!profile||profile.systemPrompt!==registry.defaultPrompt||registry.liveSuffix||
        profile.skills?.length||profile.loop?.toolGuidance||(profile.loop?.mode??'smart')!=='smart'||
        !advice||query.length>180)return plan;
    const candidate=plan.kind==='smart'&&plan.reason==='existing-policy'?
        {kind:'answer',direct:true}:plan;
    const definition=describe(candidate,query,advice,catalog);
    if(definition.reason!=='catalog-type'||profile.tools?.filter(t=>t===definition.topic).length!==1)return plan;
    return definition;
}
