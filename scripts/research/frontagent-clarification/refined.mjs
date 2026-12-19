// Final corrections take precedence over the tentative choice. For an
// explicit subset, resolve ordinals against the last question in its order.
export function refined(text,choices,prior,advice){
    if(text.length>240||/[\r\n]/.test(text))return interpret(text,choices,prior);
    const q=text.trim().replace(/[.?!]$/,'').replace(/,? please$/i,'')
        .replace(/^(?:can|could|would) you (?:please )?|^please /i,'');
    if(/^(cancel|drop|forget)(?: (?:it|that|the request))?$|^never ?mind$|^stop$/i.test(q))return {kind:'cancel'};
    if(/^(?:change|edit|update) (?:a|the|my) page title$/i.test(q))return {kind:'begin',key:'pages_update',field:'title'};
    if(/^(?:get|show|what is|find|fetch|read)(?: me)? (?:the |a |my )?(title|slug) of (?:my |a |the )?(?:workspace )?page$/i.test(q))
        return {kind:'begin',key:'pages_get',field:q.toLowerCase().match(/\b(title|slug)\b/)[1]};
    const normalized=q.replace(/^what is /i,'get ');
    const parsed=interpret(normalized,choices,prior);
    if(parsed.kind==='begin'||parsed.kind==='cancel')return parsed;
    const subset=prior?.ids.length>1?prior.ids.map(id=>choices.find(c=>c.id===id)).filter(Boolean):choices;
    const parts=q.split(/,\s*(?:actually|sorry(?:,? i meant)?|i mean)\s+|^(?:actually|no|sorry|i meant),? +/i);
    const correcting=parts.length===2||/ instead$/i.test(q);
    if(parts.length>2)return {kind:'uncertain'};
    const s=parts.at(-1).trim().replace(/ instead$/i,'').replace(/^(?:the )?(?:page )?id is /i,'');
    const visible=correcting?choices:subset;
    const relative=/^(?:the )?(former|latter)$/i.exec(s);
    const numbered=/^(?:number |#)([1-9]\d?)$/i.exec(s);
    if(relative||numbered){
        if(relative&&(!prior||prior.ids.length!==2))return {kind:'uncertain'};
        const at=relative?(relative[1].toLowerCase()==='former'?0:1):Number(numbered[1])-1;
        return visible[at]?{kind:'answer',ids:[visible[at].id],correct:correcting}:{kind:'uncertain'};
    }
    const result=interpret(s,visible,prior);
    if(result.kind==='answer')return {...result,correct:correcting||result.correct};
    if(correcting)return {kind:'uncertain'};
    return result;
}
