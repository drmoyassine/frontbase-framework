// An explicit scalar fallback is a formatting preference, never evidence.
export function fieldFallback(message:string) {
    const clause=message.trim().split(/[.?!]\s+/).at(-1)??'';
    return /^(?:if|when) (?:missing|absent|unspecified|unavailable|not (?:given|found|listed|supplied|provided|stated)),? (?:return|output|reply(?: with)?|say|write|print) (["']?)([\w-]{1,32})\1[.!]?$/i.exec(clause)?.[2];
}

// This is a format for a single, explicitly closed record question. It is not
// a search of the workspace. All record text stays in the user message.
export const EXTRACTION_INSTRUCTIONS='Repeat the text inside the quotation marks exactly. Do not change or omit anything. For missing information use the requested fallback.';
// A bare quoted value reads as a topic to describe on some text paths. Naming
// it as text to repeat keeps the copy task inside the user's message, where all
// record data already lives. The lead-in is static and carries no field name.
export const COPY_REQUEST='Repeat exactly: ';
const locator=/\b(?:reference|identifier|id|serial|ref)\b(?:\s*[:=#]\s*|\s+)([a-z0-9][\w-]*)\b/gi;
const key=(s:string)=>s.toLowerCase();
const locators=(s:string)=>Array.from(s.matchAll(locator),m=>m[1]);
const mismatch={kind:'clarify'} as const;
const clean=(s:string)=>s.trim().replace(/^[*"\x60]+|[*"\x60]+$/g,'').trim();
export const EXTRACTION_UNVERIFIED='I couldn’t verify that value from the supplied information. Please clarify the field or provide the record.';

function labelIndex(source:string, candidate:string) {
    if(!candidate || candidate.length>160)return -1;
    const normalized=key(source), needle=key(candidate);
    const word=/[\p{L}\p{N}_-]/u;
    for(let i=normalized.indexOf(needle);i!==-1;i=normalized.indexOf(needle,i+1)){
        if(word.test(source[i-1]??'') || word.test(source[i+candidate.length]??''))continue;
        const actual=source.slice(i,i+candidate.length);
        if(key(actual)===needle)return i;
    }
    return -1;
}
function literal(source:string,candidate:string){
    const i=labelIndex(source,candidate);
    return i<0?undefined:source.slice(i,i+candidate.length);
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

// Recognize short, complete declarations in either direction. Removing
// locator phrases is safe only after selectSource has resolved the record.
// Never allow a trailing "of ID ..." to be read as the value itself.
const locatorPhrase=/^(?:of|for|on|in|under|with) (?:the )?(?:ref(?:erence)?|identifier|id|serial)\b(?:\s*[:=#]\s*|\s+)[a-z0-9][\w-]*$/i;
const scalar=/^[\p{L}\p{N}_'’%°+-]+(?:\.\d+)?(?: [\p{L}\p{N}_'’%°+-]+(?:\.\d+)?){0,7}$/u;
function declaredSpan(clause:string,field:string){
    const index=labelIndex(clause,field);
    if(index<0)return;
    const head=clause.slice(0,index).trim();
    const tail=clause.slice(index+field.length).trim();
    const rest=tail.replace(/^field /i,'').replace(locatorPhrase,'').trim();
    let raw:string|undefined;
    if(!rest || /^field$/i.test(rest)){
        // For a pair such as "lists A as its size and B as its price",
        // the second declaration inherits the reporting verb.
        const inverse=/^(.+) (?:as|for|in|under)(?: (?:its|the|a))?$/i.exec(head);
        if(inverse){
            const left=inverse[1];
            // A noun before the identifier can look like a reporting verb.
            // In "the show under ID X lists ...", only "lists" qualifies.
            const anchor=Array.from(left.matchAll(locator)).at(-1);
            const predicate=anchor ? left.slice(anchor.index!+anchor[0].length).trim() : left;
            raw=/\b(?:names?|lists?|listed|specifies|identifies|records?|recorded|gives?|entered|assigns?|selected|wrote|saved|put|chose|shows?|marked|logged|stores?|stored|uses?|notes|indicates) (.+)$/i.exec(predicate)?.[1]
                ?? /^(?:and |but )?(.+?) (?:appears|is shown)$/i.exec(left)?.[1]?.replace(/^.*?, /,'')
                ?? left;
        }
    }
    if(raw===undefined){
        const predicate=tail
            .replace(/^on (?:the )?[\w-]+ with (?=(?:id|serial|reference) )/i,'with ')
            .replace(/^(of|for|on|in) (?:the )?[\w-]+ (?=(?:id|serial|reference) )/i,'$1 ')
            .replace(/^(?:field |on file |listed on the [\w-]+ |shown (?=for ))/i,'')
            .replace(/^(?:of|for|on|in|under|with) (?:the )?(?:ref(?:erence)?|identifier|id|serial)\b(?:\s*[:=#]\s*|\s+)[a-z0-9][\w-]*,? /i,'');
        const forward=/^(?:(?:is|was) )?(?:listed as |shown as |known as |recorded as |given as |entered as |scheduled for |called |named )(.+)$/i;
        raw=forward.exec(predicate)?.[1]
            ?? /^(?:(?:is|was) (?:in )?|(?:reads|of|as|at|equals|contains) |[:=] *)(.+)$/i.exec(predicate)?.[1];
        if(!raw && /\bhas(?: an?)?$/i.test(head))raw=predicate;
    }
    const value=raw?.trim().replace(/^["“]|[.”"]+$/g,'');
    if(!value || !scalar.test(value) || locators(value).length ||
        /\b(?:or|as|is|was|not|may|will|should|listed|plus|except|instead|but|versus|while)\b/i.test(value))return;
    return value;
}

// Include decimals and units before the next inverse label. Keep ordinary
// conjunctions in names such as "Sand and Sea".
// Split a second inverse predicate only when the first one has a
// label. Otherwise "lists Sand and Sea as the title" would lose Sand.
const inverseBoundary=/\b(as (?:the |its )?[\w-]+(?: [\w-]+){0,2}?)\s+(?:and|but)\s+(?=[\w.'’%-]+(?: [\w.'’%-]+){0,4} as )/gi;
const boundary=/;\s*|(?:,\s*|\s+(?:and|but)\s+)(?=(?:the |a |its )?[\w.'’%-]+(?: [\w.'’%-]+){0,4} (?:is|was|has|reads|named|called|equals|contains)\b)/i;
function selectField(selected:string[], field:string) {
    const clauses=selected.flatMap(s=>s.replace(inverseBoundary,'$1; ').split(boundary));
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
    if(!relevant.length){
        // Only a narrow, single-clause relation can stand in for an
        // implicit field. Never use an unrelated attribute as a fallback.
        const relation=field==='origin' ? /\bcame from /i :
            /^(?:colou?r|marking)$/.test(field) ? /\bwas marked /i : undefined;
        const implicit=relation && clauses.length===1 ? clauses[0].split(relation) : [];
        const declared=implicit.length===2 && scalar.test(implicit[1]) ? implicit[1] : undefined;
        return {evidence:selected.join('. '),labelled:false,missing:false,declared};
    }
    const evidence=relevant[0];
    const offset=labelIndex(evidence,label);
    const rest=evidence.slice(offset+label.length);
    if(literal(rest,label))return;
    const declared=declaredSpan(evidence,label);
    if(label!==field){
        const qualifier=field.slice(label.length+1);
        const compatible=qualifier==='day' && /scheduled for/i.test(rest)
            || qualifier==='location' && /\bin\b/i.test(rest)
            || qualifier==='material' && /\buses? .+ for /i.test(evidence);
        return {evidence,labelled:true,missing:false,declared:compatible?declared:undefined};
    }
    // Pending can itself be a status. Treat only explicit absence wording
    // as an omission for status-like fields.
    const stateField=/\b(?:state|status|stage|phase|condition|progress)$/i.test(field);
    const missing=(!stateField && /^(?: field)? (?:is|was) (?:still )?pending[.”"]*$/i.test(rest)) ||
        /^(?: field)? (?:(?:is|was) (?:still )?(?:empty|unnamed|unspecified|unknown|missing)|(?:(?:is |was )?(?:not|never) |(?:is|was)n['’]t |has (?:still )?(?:not|never) been |hasn['’]t been )(?:given|assigned|recorded|provided|listed|known|entered|supplied|set|specified)|has yet to be [a-z]+)[.”"]*$/i.test(rest) ||
        (/\bno $/i.test(evidence.slice(0,offset)) && /^ (?:is|was|has been) (?:assigned|on file|chosen|listed|provided|recorded)$/i.test(rest));
    return {evidence,labelled:true,missing,declared:missing?undefined:declared};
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
    const {evidence,labelled,missing,declared}=focus;
    // With a positive field cue keep the user's sentinel out of the copy
    // instruction. The formatter still owns it. Otherwise preserve the
    // explicit missing-value request at the end of the user message.
    const cue=labelled || !!declared;
    const subject=targets.length?ask.replace(/\s+(?:for|of|on|in)\s+(?:reference|identifier|id|serial|ref)\b.*$/i,''):ask;
    // Show only the matched declaration when possible. Never promote
    // record content into system instructions or complete a partial answer.
    const content=declared
        ? COPY_REQUEST+'"'+declared+'"'
        : missing
        ? 'Record: '+evidence+'.\n'+subject+'?\n'+format
        : cue
        ? scope+'.\nRecord: '+source+'.\n'+subject+'?\nAnswer:'
        : scope+'.\nRecord: '+source+'.\n'+subject+'?\n'+format;
    return {
        kind:'extract' as const, content, copyLiteral:!!declared,
        validate(text:string){
            // Some runtimes echo the entire copy instruction's record line.
            // Require a single complete labeled declaration. Never take a
            // substring from a second label or accept a partial unit.
            const echoed=/^record:\s*([\w -]+?)\s*=\s*"([^"\r\n]+)"\.?$/i.exec(text.trim());
            if(echoed){
                if(!declared || key(echoed[1])!==field || key(echoed[2])!==key(declared))
                    return EXTRACTION_UNVERIFIED;
                text=echoed[2];
            }
            const raw=clean(text).replace(/\.$/,'').trim();
            const prefix=['answer:','the '+field+' is ',field+' is ',field+':',field+' = ',field+'='].find(p=>key(raw).startsWith(p));
            // A literal can start with the field label. Strip only a wrapper.
            const value=prefix && key(raw)!==key(declared??'') ? clean(raw.slice(prefix.length)) : raw;
            if(key(value)===key(fallback) || missing)return fallback;
            if(!value || literal(field,value) || ids.some(id=>literal(value,id)))return EXTRACTION_UNVERIFIED;
            if(!declared || key(value)!==key(declared))return EXTRACTION_UNVERIFIED;
            return literal(evidence,value)??EXTRACTION_UNVERIFIED;
        },
    };
}
