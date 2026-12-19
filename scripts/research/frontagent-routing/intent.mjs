// Surgical follow-up. An ID is irrelevant to a definition.
// Called only after the existing first-turn factory checks and authorization guards.
export function refine(plan,query,advice){
    if(plan.reason!=='missing-id'||!advice || /[\r\n]/.test(query) ||
        /\b(?:my|that|this|our|these|those|its|your|and|then|or|please also)\b/i.test(query))return plan;
    const explains=/^(?:please |(?:could|can|would) you )?(?:explain|describe|define|what (?:does|do|is a|is an|is the meaning of))\b/i.test(query.trim());
    if(!explains || advice.decision.can)return plan;
    return {kind:'answer',reason:'explanation',direct:true};
}
