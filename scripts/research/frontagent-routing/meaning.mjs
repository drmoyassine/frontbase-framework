// Preserve the missing-ID question for a concrete target. A concept alone
// does not identify a resource, even when a read scores highly.
export function resolveMeaning(plan,query,advice){
    if(plan.reason!=='missing-id'||!advice||query.length>180||
        /[\r\n\d;:]|\b(?:my|that|this|our|these|those|its|your|and|then|or|open|fetch|get|read|use|show|find|update)\b/i.test(query))return plan;
    const generic=/^(?:please )?(?:(?:could|can|would) you |how (?:would|do) you )?(?:explain|describe|define|what (?:does|do|is (?:a|an|meant by|the meaning of)))\b/i;
    if(!generic.test(query.trim()))return plan;
    return {kind:'answer',reason:'concept',direct:true,
        instruction:'Give a short plain-language definition. Explain what the term means and give one example. Do not just repeat the term.'};
}
