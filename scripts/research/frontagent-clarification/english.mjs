// English adapter for a visible page picker. An unrecognized utterance cannot fill a slot.
export function interpret(text,choices,prior){
    const clean=s=>s.trim().replace(/[.?!]$/,'').trim().replace(/\s+/g,' ');
    const question=clean(text);
    const uncertain={kind:'uncertain'};
    if(question.length>240||/[\r\n]/.test(text))return prior?uncertain:{kind:'replace'};
    if(/^(cancel( that)?|stop|never mind)$/i.test(question))return {kind:'cancel'};
    const request=question.replace(/^please /i,'');
    const read=/^(?:get|show|read|look up|find|fetch)(?: me)?(?: the| a| my)? (?:workspace )?page(?: (?:title|slug|by id))?$/i;
    if(read.test(request))return {kind:'begin',key:'pages_get',field:request.match(/\b(title|slug)\b/i)?.[1].toLowerCase()};
    if(/^rename (?:a|the|my) page$/i.test(request))return {kind:'begin',key:'pages_update',field:'title'};
    const correction=/^(?:no,? |actually )/i.test(question);
    const answer=question.replace(/^(?:no,? |actually )?(?:use |choose |pick )?/i,'');
    const field=answer.match(/^(?:show |give me )?(?:its |the )?(title|slug)$/i);
    if(field)return {kind:'answer',field:field[1].toLowerCase(),correct:correction};
    const value=answer.match(/^new title: (.{1,100})$/i);
    if(value&&prior?.key==='pages_update')return {kind:'answer',value:value[1],correct:correction};
    const ordinal={first:0,second:1,third:2,last:choices.length-1};
    const select=piece=>{
        const s=piece.trim().replace(/^(?:page )?id[: ]+|^the /i,'').replace(/ (?:one|page)$/i,'');
        const key=s.toLowerCase();
        if(Object.hasOwn(ordinal,key))return choices[ordinal[key]]?.id;
        const matches=choices.filter(p=>p.id===s||p.name.toLowerCase()===key);
        if(matches.length===1)return matches[0].id;
    };
    const ids=answer.split(/ or /i).map(select);
    if(ids.every(Boolean))return {kind:'answer',ids,correct:correction};
    if(ordinal[answer.toLowerCase()]!==undefined||/\b(?:first|second|third|last|latter|former|instead|one|id)\b/i.test(answer)||correction)
        return uncertain;
    return {kind:'replace'};
}
