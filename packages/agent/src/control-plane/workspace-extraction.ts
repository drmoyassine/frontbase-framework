// An explicit scalar fallback is a formatting preference, never evidence.
export function fieldFallback(message:string) {
    const clause=message.trim().split(/[.?!]\s+/).at(-1)??'';
    return /^(?:if|when) (?:missing|absent|unspecified|unavailable|not (?:given|found|listed|supplied|provided|stated)),? (?:return|output|reply(?: with)?|say|write|print) (["']?)([\w-]{1,32})\1[.!]?$/i.exec(clause)?.[2];
}

// This is a format for a single, explicitly closed record question. It is not
// a search of the workspace. All record text stays in the user message.
export const EXTRACTION_INSTRUCTIONS='Extract a literal value. Return only the words copied from the requested record. Never answer with an identifier for a different field.';
const locator=/\b(?:reference|identifier|id|serial|ref)\b(?:\s*[:=#]\s*|\s+)([a-z0-9][\w-]*)\b/gi;
const key=(s:string)=>s.toLowerCase();
const locators=(s:string)=>Array.from(s.matchAll(locator),m=>m[1]);
const mismatch={kind:'clarify'} as const;
const clean=(s:string)=>s.trim().replace(/^[*"\x60]+|[*"\x60]+$/g,'').trim();
export const EXTRACTION_UNVERIFIED='I couldn’t verify that value from the supplied information. Please clarify the field or provide the record.';

function literal(source:string, candidate:string) {
    if(!candidate || candidate.length>160)return;
    const normalized=key(source), needle=key(candidate);
    const word=/[\p{L}\p{N}_-]/u;
    for(let i=normalized.indexOf(needle);i!==-1;i=normalized.indexOf(needle,i+1)){
        if(word.test(source[i-1]??'') || word.test(source[i+candidate.length]??''))continue;
        const actual=source.slice(i,i+candidate.length);
        if(key(actual)===needle)return actual;
    }
}

/** Select whole record sentences before asking a model for a value. Never
 * match ID substrings or supply a runner-up record to break a tie. */
function selectSource(sentences:string[], target?:string){
    const groups=new Map<string,string[]>();
    let record:string[]=[];
    for(const line of sentences){
        const ids=locators(line);
        if(ids.length>1)return;
        if(ids.length){
            const id=ids[0];
            if(groups.has(id))return;
            record=[];
            groups.set(id,record);
        }
        record.push(line);
    }
    if(!groups.size)return target?undefined:sentences;
    if(target)return groups.get(target);
    return groups.size===1 ? sentences:undefined;
}

// A literal substring check alone would accept a first name, one word of
// a location, or the integer portion of a decimal. For simple declarations
// require the complete scalar. Never synthesize a value from this match.
function declaredSpan(clause:string, field:string) {
    const offset=key(clause).indexOf(field);
    if(offset<0)return;
    const tail=clause.slice(offset+field.length);
    const m=/^(?: (?:is|was|reads|of|as|named|called)(?: (?:listed as|called|named))? | *[:=] *)(.+)$/i.exec(tail);
    // Inverse declarations place the complete span before the label.
    // Only anchor to a reporting verb when the label closes the clause.
    const inverse=!tail && /\b(?:names?|lists?|specifies|identifies|records?|recorded|gives?|entered|assigns?|selected) (.+) (?:as|for) (?:its |the )?$/i.exec(clause.slice(0,offset));
    const value=(m?.[1] || (inverse?inverse[1]:undefined))?.trim().replace(/^["“]|[.”"]+$/g,'');
    if(!value || /\b(?:and|or|from|in|at|for|as|by|until|when|not|under|on|is|was|may|will|should|listed|pending approval)\b/i.test(value))return;
    if(/^[\p{L}\p{N}_'’-]+(?:\.\d+)?(?: [\p{L}\p{N}_'’-]+){0,4}$/u.test(value))return value;
}

// Split adjacent field predicates, preserving e.g. a name containing "and".
const boundary=/;\s*|(?:,\s*|\s+(?:and|but)\s+)(?=(?:the |a |its )?[\w-]+(?: [\w-]+){0,2} (?:is|was|of|has|reads|as|named|called)\b)/i;
function selectField(selected:string[], field:string) {
    const clauses=selected.flatMap(s=>s.split(boundary));
    let relevant=clauses.filter(s=>literal(s,field));
    // A requested compound can refer to a subject which occurs by itself
    // ("instrument material" vs. "material used for the instrument"). Only
    // consider a definite, standalone subject. Never match just a common
    // suffix like "date" across unrelated fields.
    let label=field;
    if(!relevant.length && field.includes(' ')){
        label=field.split(' ')[0];
        relevant=clauses.filter(s=>{
            const subject=literal(s,'the '+label)??literal(s,'its '+label);
            if(!subject)return false;
            const tail=s.slice(s.indexOf(subject)+subject.length);
            return /^(?:[.,;"]|$| (?:is|was|has|at|on|in|from)\b)/i.test(tail);
        });
    }
    if(relevant.length>1)return;
    if(!relevant.length)return {evidence:selected.join('. '),labelled:false,missing:false};
    const evidence=relevant[0];
    const offset=key(evidence).indexOf(label);
    const rest=evidence.slice(offset+label.length);
    if(literal(rest,label))return;
    if(label!==field)return {evidence,labelled:true,missing:false};
    const missing=/^(?: field)? (?:is (?:still )?(?:empty|unnamed|unspecified|unknown|missing)|(?:is |was )?not (?:given|assigned|recorded|provided|listed|known)|has yet to be [a-z]+)[.”"]*$/i.test(rest) ||
        (/\bno $/i.test(evidence.slice(0,offset)) && /^ (?:is|was|has been) (?:assigned|on file|chosen|listed|provided|recorded)$/i.test(rest));
    return {evidence,labelled:true,missing};
}

export type FieldExtraction=Extract<ReturnType<typeof prepareExtraction>,{kind:"extract"}>;
export function prepareExtraction(input:string) {
    if(input.length>2048 || /[\r\n]/.test(input))return;
    const fallback=fieldFallback(input);
    if(!fallback)return;
    const parts=input.trim().split(/(?<=[.!?]["”’'])\s+|[.!?]\s+/);
    const format=parts.pop();
    const scope=parts.pop();
    if(!format || !scope || !/^use only (?:the )?(?:supplied|provided) (?:information|data|record)$/i.test(scope))return;
    const ask=parts.pop();
    if(!ask || !parts.length || !/^(?:what is|who is|show|return|give|which) /i.test(ask))return;
    const targets=locators(ask);
    const attribute=ask.replace(locator,'').replace(/\s+(for|of|on|in)\s*$/i,'')
        .replace(/^(?:what is|who is|show|return|give|which) (?:(?:its|the) )?/i,'').trim();
    if(!/^[a-z][\w-]*(?: [a-z][\w-]*){0,4}$/i.test(attribute) ||
        /\b(?:and|or|id|reference|ref|identifier|number|serial|locator)\b/i.test(attribute))return;
    const ids=parts.flatMap(locators);
    if(targets.length>1 || new Set(ids.map(key)).size!==ids.length || ids.some(id=>key(id)===key(fallback)))return mismatch;
    const selected=selectSource(parts,targets[0]);
    if(!selected)return mismatch;
    const source=selected.join('. ');
    const field=key(attribute).replace(/ (?:called|on file|is recorded|is listed)$/,'');
    const focus=selectField(selected,field);
    if(!focus)return mismatch;
    const {evidence,labelled,missing}=focus;
    const declared=labelled?declaredSpan(evidence,field):undefined;
    // With a positive field cue keep the user's sentinel out of the copy
    // instruction. The formatter still owns it. Otherwise preserve the
    // explicit missing-value request at the end of the user message.
    const cue=labelled || /\b(?:from|marked|known as)\b/i.test(source);
    const subject=targets.length?ask.replace(/\s+(?:for|of|on|in)\s+(?:reference|identifier|id|serial|ref)\b.*$/i,''):ask;
    const content=cue && !missing
        ? scope+'.\nRecord: '+source+'.\n'+subject+'?\nAnswer:'
        : source+'. '+ask+'? '+scope+'. '+format;
    return {
        kind:'extract' as const, content,
        validate(text:string){
            const raw=clean(text).replace(/\.$/,'').trim();
            const prefix=['answer:','the '+field+' is ',field+' is ',field+':'].find(p=>key(raw).startsWith(p));
            const value=prefix?clean(raw.slice(prefix.length)):raw;
            if(key(value)===key(fallback) || missing)return fallback;
            if(!cue || !value || literal(field,value) || ids.some(id=>literal(value,id)))return EXTRACTION_UNVERIFIED;
            if(declared && key(value)!==key(declared))return EXTRACTION_UNVERIFIED;
            return literal(evidence,value)??EXTRACTION_UNVERIFIED;
        },
    };
}
