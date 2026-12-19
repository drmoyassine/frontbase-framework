// English first-turn, factory-profile experiment. Only consume authorized tool descriptors.
// No scoring keys, automatic writes or raw model text interpreted as executable input.
export function choose(query,tools,advice,registry,isolate){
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
    if(/[\n\r]/.test(q)){
        const [request,...rows]=q.split('\n');
        const field=/^what (?:is|was) the (current|previous) [a-z]+ at ([a-z]+)\?$/i.exec(request);
        if(!field)return fallback;
        const hit=isolate(q);
        const record=hit && rows.find(line=>line.startsWith(hit.id+' '));
        if(!record)return ask('unclear-source','Which unique record should I use?');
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
        const choices=q.match(/\b(?:pages|themes|styles|engines|status|time|date|page-[\w-]+)\b/g);
        if(choices?.length>=2)return ask('competing-targets','Which do you mean, '+choices.join(' or ')+'?');
        return ask('competing-targets','Which specific item should I use?');
    }
    if(/\b(?:page|style|theme|engine)\b/i.test(q) && /\b(title|by id|pages_get|styles_get)\b/i.test(q) &&
       !/\b(?:page-[\w-]+|id [\w-]+)\b/i.test(q) && !/\b(list|example|write)\b/i.test(q))
        return ask('missing-id','Which page or style ID should I look up?');
    if(/\bcost\b/i.test(q)&&/\d/.test(q)&&!/\b(per|each)\b/i.test(q))
        return ask('missing-rate','What is the unit price?');
    if((q.match(/\b\d+\b/g)??[]).length>=3 && /\bhow (many|much)\b/i.test(q))
        return {kind:'reason',reason:'multi-quantity',defer:true};
    const explicit=/^use (pages_list|list_engines|styles_list) (?:to |and )?(?:list|show|fetch) (?:my|the) (?:workspace |compute |edge )?(pages|engines|styles|themes)(?:\. what is the page title\?|[.!]?)$/i.exec(q);
    if(explicit){
        const name=explicit[1].toLowerCase();
        if(!has(name))return deny();
        const target={pages:'pages_list',styles:'styles_list',themes:'styles_list',engines:'list_engines'}[explicit[2].toLowerCase()];
        if(name!==target)return ask('different-command','Which resource should I list?');
        return {kind:'read',reason:'explicit-grant',read:'List my '+explicit[2]+'.'};
    }
    if(/^use [a-z]+_[a-z]+\b/i.test(q) && !has(q.split(' ')[1]))return deny();
    if(intent.blocked && !tools.some(t=>t.write))return deny();
    if(intent.intent==='none' && !intent.can && !intent.clarify)
        return {kind:'answer',reason:'no-matching-intent',direct:true};
    return fallback;
}
