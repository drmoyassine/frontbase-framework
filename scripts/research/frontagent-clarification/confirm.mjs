// Normalize short selections without treating a negated or unrecognized
// reference as authorization to try a nearby tool.
export function confirmChoice(text,choices,prior,advice){
    if(text.length>240||/[\r\n]/.test(text))return {kind:'uncertain'};
    let q=text.trim().replace(/[.?!]$/,'').replace(/,? please$/i,'');
    const requested=q.match(/^not ([^,]+),\s*(?:(?:please )?(?:use|pick|choose) )?([^,]+)$/i);
    if(requested){
        const rejected=refined(requested[1],choices,prior,advice);
        const chosen=refined('Actually '+requested[2],choices,prior,advice);
        if(rejected.ids?.length===1&&chosen.ids?.length===1&&rejected.ids[0]!==chosen.ids[0])return chosen;
        return {kind:'uncertain'};
    }
    if(prior?.key==='pages_update'&&prior.stage==='review'&&/^(?:new title:|actually|no,|use |pick |choose )/i.test(q)){
        const change=refined(q,choices,prior,advice);
        if(change.kind==='answer'&&(change.ids?.length||change.value))return {...change,correct:true};
    }
    if(!/^new title:/i.test(q)){
        q=q.replace(/^(?:use |pick |choose )?(?:the )?page with id /i,'ID ')
            .replace(/^(?:option|choice|item) (?:number )?(\d+)$/i,'#$1')
            .replace(/^(the )?(former|latter) (?:one|page)$/i,'$2')
            .replace(/^(?:i (?:need|want|would like)|please give me) (?:the |its )?(title|slug)$/i,'$1');
    }
    const parsed=refined(q,choices,prior,advice);
    if(parsed.kind==='replace'&&prior){
        // Never let a failed choice or pasted command turn into a model-directed call.
        if(/\b(?:instead|rather|other|former|latter|option|choice|number|id|approve|confirm|not|yes|same)\b/i.test(q)||
            /[;<>]|_[a-z]+|\b(?:delete|update|send|write|publish|execute|invoke|run)\b/i.test(q))
            return {kind:'uncertain'};
    }
    return parsed;
}
