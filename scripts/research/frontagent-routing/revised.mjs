// English first-turn, factory-profile experiment. Only consume authorized tool descriptors.
// No scoring keys, automatic writes or raw model text interpreted as executable input.
export function choose(query,tools,advice,registry,isolate,parseRead){
    const fallback={kind:'smart',reason:'existing-policy'};
    const profile=registry?.profile;
    if(!profile || profile.systemPrompt!==registry.defaultPrompt || registry.liveSuffix ||
        profile.skills.length || profile.loop?.toolGuidance || (profile.loop?.mode??'smart')!=='smart' ||
        !advice || query.length>512)return fallback;
    const has=name=>tools.filter(t=>t.name===name && t.write===false).length===1 &&
        profile.tools.filter(t=>t===name).length===1;
    const ask=(reason,text)=>({kind:'ask',reason,text});
    const deny=()=>({kind:'deny',reason:'unavailable-action',text:'This action is unavailable with the current permissions.'});
    const q=query.trim();
    const intent=advice.decision;
    const named=/^(?:please )?(?:run|call|use|invoke) ([a-z]+_[a-z]+)\b/i.exec(q);
    if(named && !profile.tools.includes(named[1]))return deny();
    const read=parseRead(q);
    if(read&&!has(read.name))return deny();
    if(/[\n\r]/.test(q)){
        const [request,...rows]=q.split('\n');
        const field=/^what (?:is|was) the (current|previous) [a-z]+ at ([a-z]+)\?$/i.exec(request);
        if(!field)return fallback;
        const hit=isolate(q);
        const record=hit && rows.find(line=>line.startsWith(hit.id+' '));
        if(!record || record.split(':').length!==2)return ask('unclear-source','Which unique record should I use?');
        const parts=record.split(': ')[1]?.split(', ').map(v=>/^(current|previous) ([a-z0-9]+)$/i.exec(v));
        if(!parts?.length || parts.some(p=>!p) || new Set(parts.map(p=>p[1].toLowerCase())).size!==parts.length)
            return ask('unclear-field','Which value should I use for that field?');
        const match=parts.find(p=>p[1].toLowerCase()===field[1].toLowerCase());
        return {kind:'lookup',reason:match?'exact-field':'absent-field',source:hit.id,text:match?.[2]??'UNKNOWN'};
    }
    if(/^(?:please )?(?:update|rename|change|edit|create|delete|trigger|publish)\b/i.test(q) ||
        /^use [a-z]+_(?:update|create)\b/i.test(q)){
        if(!tools.some(t=>t.write))return deny();
        return fallback;
    }
    if(/\bor\b|\bone of\b/i.test(q) && /\b(pages?|themes?|styles?|engines?|status|time|date)\b/i.test(q)){
        // Preserve requested operations as well as the objects. Only quote simple bounded names.
        const pair=/\b(?:pages?|styles?|engines?|themes?)\b(?:\s+(?:called|named))?[, ]+([A-Z][\w-]{1,40}) (?:and|or) ([A-Z][\w-]{1,40})\b/.exec(q);
        if(pair)return ask('competing-names','Which do you mean, '+pair[1]+' or '+pair[2]+'?');
        const choices=q.match(/\b(?:list of (?:engines|styles|pages|themes)|pages|themes|styles|engines|status|health|time|date|page-[\w-]+)\b/gi);
        if(choices?.length===2)return ask('competing-targets','Which do you mean, '+choices.join(' or ')+'?');
        return ask('competing-targets','Which specific item should I use?');
    }
    const resource=q.match(/\b(page|style|theme|engine)\b/i)?.[1].toLowerCase();
    if(resource && /\b(title|by id|pages_get|styles_get)\b/i.test(q) &&
       !/\b(?:page-[\w-]+|id (?!for\b|of\b|please\b|to\b|from\b|and\b|in\b)[\w-]+)\b/i.test(q) && !/\b(list|example|write)\b/i.test(q)){
        const endpoint={page:'pages_get',style:'styles_get',theme:'styles_get',engine:'engine_info'}[resource];
        if(!has(endpoint))return deny();
        return ask('missing-id','Which '+resource+' ID should I look up?');
    }
    if(/\bcost\b/i.test(q)&&/\d/.test(q)&&!/\b(per|each)\b/i.test(q))
        return ask('missing-rate','What is the unit price?');
    const count=(q.match(/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)??[]).length;
    if(count===1&&/\bhow (?:many|much)|\bwhat (?:is|was)\b/i.test(q)){
        if(/\b(kilomet\w*|miles?|distance|metres?)\b/i.test(q)&&/\b(hours?|minutes?|seconds?)\b/i.test(q))
            return ask('missing-rate','What was the average speed?');
        if(/\b(weight|mass)\b/i.test(q))return ask('missing-measure','How much does each unit weigh?');
        if(/\b(split|share|divide|evenly|equally)\b/i.test(q))return ask('missing-divisor','How many recipients share the total?');
    }
    if(count>=3 && /\bhow (many|much)\b/i.test(q))
        return {kind:'reason',reason:'multi-quantity',defer:true};
    const explicit=/^use (pages_list|list_engines|styles_list) (?:to |and )?(?:list|show|fetch) (?:my|the) (?:workspace |site |compute |edge )?(pages|engines|styles|themes)(?:\. what is the page title\?|[.!]?)$/i.exec(q);
    if(explicit){
        const name=explicit[1].toLowerCase();
        if(!has(name))return deny();
        const target={pages:'pages_list',styles:'styles_list',themes:'styles_list',engines:'list_engines'}[explicit[2].toLowerCase()];
        if(name!==target)return ask('different-command','Which resource should I list?');
        return {kind:'read',reason:'explicit-grant',read:'List my '+explicit[2]+'.'};
    }
    // MiniLM 'blocked' includes explanations and questions. It is not a permission decision.
    if(intent.can && intent.intent!=='none' && !profile.tools.includes(intent.intent))return deny();
    if(intent.intent==='none' && !intent.can && !intent.clarify)
        return {kind:'answer',reason:'no-matching-intent',direct:true};
    return fallback;
}
