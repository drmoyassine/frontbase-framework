// The encoder can find a resource even when an explanation never needs a call.
// Carry over only an eligible built-in display label. Never send tool arguments,
// connected descriptions, records or data to the definition prompt.
export function describeIdentifier(plan,query,advice,catalog){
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
    // Render the type, never a value. Avoid matching concrete IDs, unrelated
    // domains, extra commands or identifiers used as part of a longer name.
    const term=query.toLowerCase().replace(/[.!?]$/,'')
        .replace(/^(?:(?:please |can you )?(?:define|explain)|how (?:would|do) you define|what (?:is|does)) (?:what )?(?:an? |the term )?/,'')
        .replace(/ (?:means?|refer to|stand for|for)$/,'')
        .replace(/ in (?:plain (?:words|english|language)|one (?:line|sentence))$/,'');
    if(term!==nouns[0]+' id' && term!==label+' id')return plan;
    const article=/^[aeiou]/.test(label)?'an':'a';
    return {kind:'answer',reason:'catalog-type',topic:name,
        text:'In Frontbase, an ID is a unique identifier for '+article+' '+label+'. It lets the workspace distinguish one '+label+' from another.'};
}
