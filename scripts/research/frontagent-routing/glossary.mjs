// The encoder can find a resource even when an explanation never needs a call.
// Carry over only an eligible built-in display label. Never send tool arguments,
// connected descriptions, records or data to the definition prompt.
export function glossary(plan,query,advice,catalog){
    if(plan.kind!=='answer'||!plan.direct||!/\bid\b/i.test(query)||
        !/^(?:(?:please |can you )?(?:define|explain)|how (?:would|do) you define|what (?:is|does))\b/i.test(query)||
        /[\r\n\d]|\b(?:my|our|this|that|their|your|and|fetch|use)\b/i.test(query))return plan;
    // A nearby read is useful only when its resource matches the term.
    const nouns=query.toLowerCase().match(/\b(page|style|engine)\b/g);
    if(nouns?.length!==1)return plan;
    const [name,label]={engine:['engine_info','edge engine'],style:['styles_get','theme'],page:['pages_get','page']}[nouns[0]];
    const permitted=catalog.filter(t=>t.name===name);
    if(permitted.length!==1||permitted[0].write!==false||permitted[0].label!=='Get '+label)return plan;
    if(!advice?.ranking?.slice(0,3).some(t=>t.name===name && Number.isFinite(t.similarity) && t.similarity>=.45))return plan;
    return {...plan,reason:'catalog-definition',topic:name,
        instruction:'Write a one-sentence glossary definition for a Frontbase software user. An ID means a unique identifier. The resource type is '+label+'. Define the term without examples or values.'};
}
