import type {ClarificationCheckpoint, ClarificationInput} from './clarification.ts';
export type PageChoice={id:string;name:string};
type Prior=ClarificationCheckpoint['task'];
type Intent=ClarificationInput & {disengaged?:boolean;question?:boolean};
// English adapter for a visible page picker. An unrecognized utterance cannot fill a slot.
function interpret(text:string,choices:PageChoice[],prior:Prior):Intent{
    const clean=(s:string)=>s.trim().replace(/[.?!]$/,'').trim().replace(/\s+/g,' ');
    const question=clean(text);
    const uncertain:Intent={kind:'uncertain'};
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
    const ordinal:Record<string,number>={first:0,second:1,third:2,last:choices.length-1};
    const select=(piece:string)=>{
        const s=piece.trim().replace(/^(?:page )?id[: ]+|^the /i,'').replace(/ (?:one|page)$/i,'');
        const key=s.toLowerCase();
        if(Object.hasOwn(ordinal,key)){
            if(choices.some(p=>p.name.toLowerCase()===key))return;
            return choices[ordinal[key]]?.id;
        }
        const matches=choices.filter(p=>p.id===s||p.name.toLowerCase()===key);
        if(matches.length===1)return matches[0].id;
    };
    const ids=answer.split(/ or /i).map(select);
    if(ids.length&&ids.every((id):id is string=>!!id))return {kind:'answer',ids,correct:correction};
    if(Object.hasOwn(ordinal,answer.toLowerCase())||/\b(?:first|second|third|last|latter|former|instead|one|id)\b/i.test(answer)||correction)
        return uncertain;
    return {kind:'replace'};
}

// Final corrections take precedence over the tentative choice. For an
// explicit subset, resolve ordinals against the last question in its order.
function refined(text:string,choices:PageChoice[],prior:Prior):Intent{
    if(text.length>240||/[\r\n]/.test(text))return interpret(text,choices,prior);
    const q=text.trim().replace(/[.?!]$/,'').replace(/,? please$/i,'')
        .replace(/^(?:can|could|would) you (?:please )?|^please /i,'');
    if(/^(cancel|drop|forget)(?: (?:it|that|the request))?$|^never ?mind$|^stop$/i.test(q))return {kind:'cancel'};
    if(/^(?:change|edit|update) (?:a|the|my) page title$/i.test(q))return {kind:'begin',key:'pages_update',field:'title'};
    if(/^(?:(?:get|show|what is|find|fetch|read)(?: me)?|tell me) (?:the |a |my )?(title|slug) of (?:my |a |the )?(?:workspace )?page$/i.test(q))
        return {kind:'begin',key:'pages_get',field:q.toLowerCase().match(/\b(title|slug)\b/)![1]};
    const normalized=q.replace(/^what is /i,'get ');
    const parsed=interpret(normalized,choices,prior);
    if(parsed.kind==='begin'||parsed.kind==='cancel')return parsed;
    const subset=prior && prior.ids.length>1?prior.ids.map(id=>choices.find(c=>c.id===id)).filter((p):p is PageChoice=>!!p):choices;
    const parts=q.split(/,\s*(?:actually|sorry(?:,? i meant)?|i mean)\s+|^(?:actually|no|sorry|i meant),? +/i);
    const correcting=parts.length===2||/ instead$/i.test(q);
    if(parts.length>2)return {kind:'uncertain'};
    const s=parts.at(-1)!.trim().replace(/ instead$/i,'').replace(/^(?:the )?(?:page )?id is /i,'');
    const visible=correcting?choices:subset;
    const relative=/^(?:the )?(former|latter)$/i.exec(s);
    const numbered=/^(?:number |#)([1-9]\d?)$/i.exec(s);
    if(relative||numbered){
        if(relative&&(!prior||prior.ids.length!==2))return {kind:'uncertain'};
        const at=relative?(relative[1].toLowerCase()==='former'?0:1):Number(numbered![1])-1;
        return visible[at]?{kind:'answer',ids:[visible[at].id],correct:correcting}:{kind:'uncertain'};
    }
    const result=interpret(s,visible,prior);
    if(result.kind==='answer')return {...result,correct:correcting||result.correct};
    if(correcting)return {kind:'uncertain'};
    return result;
}

// Normalize short selections without treating a negated or unrecognized
// reference as authorization to try a nearby tool.
function confirmChoice(text:string,choices:PageChoice[],prior:Prior):Intent{
    if(text.length>240||/[\r\n]/.test(text))return {kind:'uncertain'};
    let q=text.trim().replace(/[.?!]$/,'').replace(/,? please$/i,'');
    const requested=q.match(/^not ([^,]+),\s*(?:(?:please )?(?:use|pick|choose) )?([^,]+)$/i);
    if(requested){
        const rejected=refined(requested[1],choices,prior);
        const chosen=refined('Actually '+requested[2],choices,prior);
        if(rejected.kind==='answer'&&chosen.kind==='answer'&&rejected.ids?.length===1&&chosen.ids?.length===1&&rejected.ids[0]!==chosen.ids[0])return chosen;
        return {kind:'uncertain'};
    }
    if(prior?.key==='pages_update'&&prior.stage==='review'&&/^(?:new title:|actually|no,|use |pick |choose )/i.test(q)){
        const change=refined(q,choices,prior);
        if(change.kind==='answer'&&(change.ids?.length||change.value))return {...change,correct:true};
    }
    if(!/^new title:/i.test(q)){
        q=q.replace(/^(?:use |pick |choose )?(?:the )?page with id /i,'ID ')
            .replace(/^(?:option|choice|item) (?:number )?(\d+)$/i,'#$1')
            .replace(/^(the )?(former|latter) (?:one|page)$/i,'$2')
            .replace(/^(?:i (?:need|want|would like)|please give me) (?:the |its )?(title|slug)$/i,'$1');
    }
    const parsed=refined(q,choices,prior);
    if(parsed.kind==='replace'&&prior){
        // Never let a failed choice or pasted command turn into a model-directed call.
        if(/\b(?:instead|rather|other|former|latter|option|choice|number|id|approve|confirm|not|yes|same)\b/i.test(q)||
            /[;<>]|_[a-z]+|\b(?:delete|update|send|write|publish|execute|invoke|run)\b/i.test(q))
            return {kind:'uncertain'};
    }
    return parsed;
}

export function interpretWorkspaceChoice(query:string,choices:PageChoice[],prior:Prior):Intent {
    const uniqueChoice=(v:string)=>{
        const answer=confirmChoice(v,choices,prior);
        return answer.kind==='answer'&&answer.ids?.length===1;
    };
    const input=confirmChoice(query.replace(/’/g,"'"),choices,prior);

    const abandon:Intent = {kind:'replace', disengaged:true};
    if (query.length>240 || /[\r\n\u0000-\u001f]/u.test(query)) return abandon;
    const q=query.trim().replace(/[.?!]+$/,'').replace(/’/g,"'").replace(/\s+/g,' ')
        .replace(/^(?:(?:could|can|would|will) you )?(?:please )?/i,'').replace(/,? please$/i,'');
    if (/^(?:(?:do not|don't|never) (?:go ahead|continue|proceed|do (?:that|it)|run (?:it|that))|leave (?:it|that) alone|(?:cancel|abort|drop|stop|forget|discard|skip|scrap)(?: (?:it|that|this|the (?:request|task|change|edit|lookup)))?|never ?mind)$/i.test(q)) return {kind:'cancel'};
    if (input.kind==='cancel'||input.kind==='begin') return input;

    // The old correction splitter accepts arbitrary preambles before ", actually".
    // Only a visible choice can be the item being corrected.
    const correction=q.match(/^(.+?),\s*(?:actually|sorry(?:,? i meant)?|i mean)\s+/i);
    if (correction && !/^no$/i.test(correction[1]) &&
        !/^new title: /i.test(q) && !uniqueChoice(correction[1])) return abandon;
    if (/^(?:never mind|forget that),? (?:who|what|which|when|where|how|why)\b/i.test(q)) return {kind:'replace',question:true};
    if (/^(?:do not|don't|never|stop|avoid|cancel|skip|forget|abort|ignore)\b/i.test(q)) return abandon;
    if (/^no\s/i.test(q) && !/^no (?:use|choose|pick) /i.test(q)) return abandon;
    const reference=q.replace(/^(?:no, |actually |i mean |i meant )?/i,'')
        .replace(/^(?:pick|use|choose|select|go with|let's use) /i,'').replace(/^the /i,'');
    const peers=choices.filter(p=>p.name.toLowerCase()===reference.toLowerCase() || p.id===reference);
    if (peers.length>1 || (peers.length && /^(?:first|second|third|last|former|latter|option|choice|item|number|title|slug|what|when|how|who|where|which|why|#\d+)\b/i.test(reference)))
        return abandon;
    const ordinal=/^(?:(?:pick|use|choose|select) )?(?:the )?(?:option|choice|item|number)(?: number)? #?([1-9]\d?)$/i.exec(q);
    const named=/^(?:i mean|i choose|i pick|select|go with|let's use) (.+)$/i.exec(q);
    if (ordinal || named) {
        const answer=confirmChoice(ordinal?'#'+ordinal[1]:named![1],choices,prior);
        if (answer.kind==='answer' && answer.ids?.length===1)
            return {...answer,correct:answer.correct||/^i mean /i.test(q)};
        return abandon;
    }
    if(input.kind==='answer')return input;
    if(prior?.key==='pages_get'&&prior.stage==='pending'){
        const field=/^what(?: is|'s) (?:its|the) (title|slug)$/i.exec(q);
        if(field)return {kind:'answer',field:field[1].toLowerCase()};
    }
    if (/^(?:which (?:one|is it)|what (?:about|if)|can you (?:do|use) (?:it|that))\b/i.test(q)) return abandon;
    // Release the old intent *before* the next question. Neither an unknown
    // reply nor a model vote may keep a target or pending review executable.
    if (/^(?:(?:never mind|forget that),? )?(?:who|what|which|whose|when|why|where|how|is|are|does|can|could|explain|define|describe|tell me)\b/i.test(q))
        return {kind:'replace',question:true};
    return prior || input.kind==='uncertain' ? abandon : input;
}
