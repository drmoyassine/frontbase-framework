// The encoder can find a resource even when an explanation never needs a call.
// Carry over only an eligible built-in display label. Never send tool arguments,
// connected descriptions, records or data to the definition prompt.
export function groundConcept(plan,query,advice,catalog){
    if(plan.kind!=='answer'||!plan.direct||!/\bid\b/i.test(query)||
        !/^(?:(?:please |can you )?(?:define|explain)|how (?:would|do) you define|what (?:is|does))\b/i.test(query)||
        /[\r\n\d]|\b(?:my|our|this|that|their|your|and|fetch|use)\b/i.test(query))return plan;
    const top=advice?.ranking?.[0];
    if(!top || top.similarity<0.45 || !['engine_info','styles_get','pages_get'].includes(top.name))return plan;
    const matches=catalog.filter(t=>t.name===top.name);
    if(matches.length!==1 || matches[0].write!==false)return plan;
    const label=matches[0].label?.match(/^Get ([a-z ]{2,32})$/i)?.[1];
    if(!label)return plan;
    return {...plan,reason:'catalog-concept',topic:top.name,
        instruction:'Context: Frontbase website builder software. The relevant workspace resource is a '+label+
            '. Explain the ID in one sentence, including which software resource it identifies.'};
}
