// Experimental English evidence checks. Inspect only the visible excerpt.
// A unit or a role is evidence of the kind of answer, never a value to invent.
const money = /(?:[$€£]\s*\d|\b(?:dollars?|euros?|pounds?|usd|gbp|eur|free|complimentary|no charge)\b|\b(?:price|costs?|fee|budget)\b.{0,12}\d)/i;
// Only a currency, a free offer, or an explicit amount immediately attached
// to a price label supports a monetary answer. Desk D8 and included units do not.
const amount = /(?:[$€£]\s*\d|\b(?:dollars?|euros?|pounds?|usd|gbp|eur|free|complimentary|no charge)\b|\b(?:price|costs?|fees?|budget|fare|deposit|salary|rent)\b\s*(?:(?:is|of|was|equals)\s+|[:=]\s*)?\d+(?:[.,]\d+)*\s*[.!?]?\s*$)/i;
const duration = /\b(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|indefinitely|forever)\b/i;
const person = /\b(?:by|to|owner|contact|manager|lead|assigned|responsible|author|coordinator|supervisor|organizer|organiser|director|custodian)\b(?:\s*[:=]?\s+)[A-Z][a-z]+|\b[A-Z][a-z]+\s+(?:\w+s|is responsible|will)\b/;
const quantity = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?!dollars?|euros?|pounds?|minutes?|hours?|days?|weeks?|months?|years?|pm|am)\w+|\b(?:seats|capacity|total|count)\D{0,12}\d/i;
const schedule = /\b(?:\d{1,2}:\d{2}|\d+\s*(?:am|pm)|noon|midnight|tomorrow|today|daily|weekly|(?:evening|morning|afternoon)(?=\s*(?:[.,;!]|$))|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
const location = /\b(?:location|venue|address|inside|outside|near|under|beside|behind|opposite|next to|located|at|in|on)\b(?!\s+(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|noon|midnight|dawn|dusk|(?:the )?(?:morning|afternoon|evening)|\w+day|weekends?|night)\b)/i;

// An origin is directional. An arrival, departure time or arbitrary "from"
// phrase does not establish the place a trip started.
const origin = /\b(?:depart(?:s|ed|ing)?|leav(?:e|es|ing)|left|start(?:s|ed|ing)?)\s+from\s+(?!(?:\d|noon\b|midnight\b|dawn\b|dusk\b|\w+day\b|(?:the )?(?:morning|afternoon|evening)\b))[a-z]/i;

// Extract an explicit subject. "What is a price?" and multi-line prompts
// should not silently become filters on all workspace references.
export function priceSubject(question:string){
    const q=question.trim();
    return /^how much (?:do|does|did|will|would) ([^?!.;\n]+) cost\??$/i.exec(q)?.[1]
        ?? /^what(?:'s| is| was) (?:the )?(?:price|cost|fare|fee) of ([^?!.;\n]+)\??$/i.exec(q)?.[1];
}
function departureSubject(question:string){
    return /^where (?:do|does|did|will) ([^?!.;\n]+) (?:leave|depart|start) from\??$/i.exec(question.trim())?.[1];
}

export function requestedField(q:string, preferQuestion=false):RegExp|undefined{
    // "How long can I rent ...?" asks for duration even though rent can mean money.
    if(preferQuestion){
        if(/^\s*how (?:long|often)\b/i.test(q))return duration;
        if(/^\s*how many\b/i.test(q))return quantity;
        if(/^\s*(?:when|what time|what day)\b/i.test(q))return schedule;
        if(departureSubject(q))return origin;
        if(/^\s*where\b/i.test(q))return location;
    }
    if(/\b(?:how much|price|cost|fees?|budget|fare|deposit|charge|salary|rent)\b/i.test(q))return preferQuestion?amount:money;
    if(/\b(?:how long|how often|duration|frequency)\b/i.test(q))return duration;
    if(/\b(?:how many|capacity|quantity)\b/i.test(q))return quantity;
    if(/\b(?:who|whose|owner)\b/i.test(q))return person;
    if(/\b(?:status|state of)\b/i.test(q))return /\b(?:status|state|pending|in progress|completed?|closed|open|active|inactive|paused|approved|rejected)\b/i;
    if(/\b(?:when|what time|what day|opening hours)\b/i.test(q))return schedule;
    if(/\b(?:where|location|venue)\b/i.test(q))return location;
    return;
}

const ignore=new Set('what where when how why which who whose is are the and for that from will would does can could should there with have this about much many long often price cost'.split(' '));
export function evidenceTerms(q:string){
    return new Set((q.toLowerCase().match(/[a-z0-9]+/g)??[])
        .filter(t=>t.length>2&&!ignore.has(t)).map(t=>{
            if(/^(?:rentals?|rented|renting)$/.test(t))return 'rent';
            if(/(?:sses|xes|ches|shes|buses)$/.test(t))return t.slice(0,-2);
            return t.length>4?t.replace(/s$/,''):t;
        }));
}

// For attribution, require a matching relation and subject in a single
// sentence. "Dana reviews estimates" cannot establish who reviews orders.
// Unsupported wording should lead to clarification rather than a name.
function attributionTerms(text:string){
    const tokens=evidenceTerms(text.toLowerCase()
        .replace(/\b(?:our|your|their|his|her|its|please|tell|was|were|has|been|being)\b/g,' ')
        .replace(/\b(?:responsible for|in charge of|assigned to|belongs to|owns?|owned by|owner of)\b/g,' ownership ')
        .replace(/\b(?:takes care of|maintains?|maintained by)\b/g,' maintain ')
    );
    return new Set([...tokens].map(t=>t.length>5?t.replace(/ed$|e$/,''):t));
}
export function attributionCheck(query:string){
    if(!/\b(?:who|whose|owner)\b/i.test(query))return;
    const wanted=attributionTerms(query);
    return (excerpt:string)=>excerpt.split(/[.!?;\n]/).some(sentence=>{
        if(!person.test(sentence)||/\b(?:not|never|no longer|formerly)\b/i.test(sentence))return false;
        const present=attributionTerms(sentence);
        return wanted.size>0 && [...wanted].every(term=>present.has(term));
    });
}

// Preserve nouns and identifiers while separating verbs of the question.
// A departure time for another train must not tie on "train" + "leave".
export function evidenceSubject(query:string){
    if(/^\s*how long\b/i.test(query))
        return query.replace(/\b(?:keep|kept|retain|retained|store|stored|save|saved|was|were)\b/ig,' ');
    if(/^\s*(?:when|what time|what day)\b/i.test(query))
        return query.replace(/\s+(?:due|depart|leave|open|close|start|finish|end|begin|arrive)\??\s*$/i,'');
    if(/^\s*where\b/i.test(query))
        return query.replace(/\s+(?:kept|stored|held)\??\s*$/i,'');
    return query;
}

// Retrieval cues break ties *before* the 16-note encoder batch. They do
// not bypass the field check, similarity cutoff, or scope checks.
export function lookupCues(q:string){
    const personal=/\b(?:i|my|mine)\b/i.test(q);
    const destination=/^\s*where\b.*\b(?:sent|send|ship|shipped|deliver|delivered)\b/i.test(q);
    const storage=/^\s*where\b.*\b(?:store|keep|kept|stored)\b/i.test(q);
    return (body:string)=>{
        const samePerson=personal && /\b(?:i|my|mine)\b/i.test(body);
        const action=destination && /\b(?:go(?:es)?|sent|send|ship(?:ped)?|deliver(?:ed)?) to\b/i.test(body)
            || storage && /\b(?:stored|kept|placed|held)\b/i.test(body);
        return (Number(samePerson)+Number(action))*0.2;
    };
}

// A second view is useful only for an uncertain location lookup. Change
// the question's voice, preserving its subject. Never add a candidate fact.
export function locationParaphrase(q:string){
    const send=/^where (?:(?:do|does|did|can|should) (?:we|i|you|they) send (.+?)|(?:can|should|must) (.+?) be sent)\??$/i.exec(q.trim());
    const destination=send?.[1]??send?.[2];
    const match=/^where (?:do|does|did|can|should) (?:we|i|you|they) (?:keep|store|put|place|hold|stow) ([^?!.;\n]+)\??$/i.exec(q.trim());
    const subject=(destination??match?.[1])?.trim();
    if(!subject||subject.length>100||/[?!.;\n]|\b(?:and|or|not|except)\b/i.test(subject))return;
    return 'Where '+(/s$/i.test(subject)?'are':'is')+' '+subject+(destination?' sent?':' kept?');
}

// A daily trip can be phrased without naming transport. Use an explicit
// place of work, never infer a destination for a generic directions request.
export function workTrip(q:string){
    const destination=/^how (?:do|did) (?:i|we) (?:get|go|travel|ride|drive) to ((?:(?:my|our|the) )?(?:office|workplace|work|job))\??$/i.exec(q.trim());
    return destination?'commute to '+destination[1]:undefined;
}

// Compare only durations in a supporting clause. Normalize equivalent fixed
// units, keeping months and years distinct from lengths that vary by calendar.
const amounts='zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
export function durationValues(quote:string,applies?:(clause:string)=>boolean){
    const values=new Set<string>();
    const unitSeconds:Record<string,number>={second:1,minute:60,hour:3600,day:86400,week:604800};
    for(const clause of quote.slice(0,120).split(/[!?;\n]|\.(?!\d)/)){
        if(applies&&!applies(clause))continue;
        for(const match of clause.toLowerCase().matchAll(/\b(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[ -]+(second|minute|hour|day|week|month|year)s?\b/g)){
            const word=amounts.indexOf(match[1]);
            const n=word>=0?word:/^an?$/.test(match[1])?1:Number(match[1]);
            const multiplier=unitSeconds[match[2]];
            values.add(multiplier?n*multiplier+'s':n+match[2]);
        }
    }
    return [...values];
}

// Some attributes are meaningful only for a specific compound subject.
// Resolve the requested subject before either the cold batch or the cosine
// margin. Do not let a related verb, route or neighboring asset supply it.
function phrase(text:string){
    return (text.toLowerCase().match(/[a-z0-9]+/g)??[])
        .filter(t=>!/^(?:a|an|the|we|i|my|our|are|is|do|does|did|can|could|should|would|be|to|for|of|at|from)$/.test(t))
        .map(t=>t.endsWith('ies')?t.slice(0,-3)+'y':t.length>3?t.replace(/s$/,''):t).join(' ');
}

// Match the operation next to the asset. A camera case rental or a
// rental insurance fee cannot answer questions about renting the camera.
function rentalSubject(sentence:string,wanted:string[]){
    const tokens=phrase(sentence.replace(/\b(?:rent(?:s|al|als|ing|ed)?|hir(?:e[ds]?|ing))\b/gi,'rent')).split(' ');
    return tokens.some((term,i)=>{
        if(term!=='rent')return false;
        const before=wanted.every((t,k)=>tokens[i-wanted.length+k]===t);
        const after=wanted.every((t,k)=>tokens[i+1+k]===t);
        if(!before&&!after)return false;
        const next=tokens[i+1+(before?0:wanted.length)];
        const following=tokens[i+2+(before?0:wanted.length)];
        return !next||duration.test(next)||duration.test(following??'')||/^(?:last|take|available|duration|cost|price|charge|fee|rate|free|complimentary|period|limit|maximum|minimum|up|only|exactly|\d+)$/.test(next);
    });
}

// Price paraphrases must preserve the whole item. Only accept a direct
// price statement. Supplies, surcharges and other modifiers stay distinct.
const airTicket=/\b(?:air ?fares?|(?:air|airplane|plane|airline) tickets?)$/;
const lesson=/\s(?:class(?:es)?|lessons?)$/;
function priceItem(text:string){
    const item=text.toLowerCase().trim().replace(/^(?:a|an|the|my)\s+/,'').replace(/\s+/g,' ');
    if(airTicket.test(item))return item.replace(airTicket,'airfare');
    if(lesson.test(item)&&!/\b(?:first|business|economy|premium|second) class$/.test(item))
        return item.replace(lesson,' lesson');
}
function samePriceItem(item:string,sentence:string){
    const statement=/^\s*(.+?)\s+(?:is|was|are|were|costs?)\s+(?:[$€£]\s*\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s*(?:dollars?|euros?|pounds?|usd|gbp|eur))\s*$/i.exec(sentence);
    return !!statement&&priceItem(statement[1])===item;
}

export function noteSubjectRule(query:string){
    const q=query.trim().toLowerCase();
    const where=/^where\b/.test(q);
    const spare=where && /\b(?:spare|duplicate|extra)\b/.test(q);
    const condition=where && /\b(?:damaged|broken|faulty|defective|new|replacement)\b/.test(q);
    const journey=/^how (?:long|much)\b/.test(q) && /\b(?:bus|shuttle|coach)\b/.test(q)
        && /\b(?:trip|ride|journey)\b/.test(q);
    const rental=/^how (?:long|much)\b/.test(q) && /\b(?:rent|rental|rentals|hire)\b/.test(q);
    const namedPrice=priceSubject(q);
    const equivalent=namedPrice&&priceItem(namedPrice);
    const departure=departureSubject(q);
    if(!spare&&!condition&&!journey&&!rental&&!namedPrice&&!departure)return;
    function normalized(text:string){
        let value=text.toLowerCase();
        if(journey)value=value.replace(/\b(?:bus(?:es)?|coach(?:es)?|shuttles?)\b/g,'bus')
            .replace(/\b(?:trip|journey|ride)s?\b/g,' ');
        if(spare)value=value.replace(/\b(?:extra|duplicate)s?\b/g,'spare')
            .replace(/\bdoor openers?\b/g,'key');
        if(condition)value=value.replace(/\b(?:items?|goods|merchandise)\b/g,'product')
            .replace(/\b(?:appliances?|devices?)\b/g,'device')
            .replace(/\b(?:faulty|defective)(?=\s+device\b)|\bdamaged\b/g,'broken');
        if(rental)value=value.replace(/\b(?:rent(?:al|als|ing|ed)?|hire[ds]?)\b/g,' ');
        return phrase(value);
    }
    const topic=normalized(namedPrice ?? departure ?? q.replace(/\b(?:how|long|much|where|keep|kept|store|stored|put|find|go|sent|send|available|cost|last|take|it)\b/g,' '));
    if(!topic || (journey&&topic==='bus'))return;
    const wanted=topic.split(' ');
    const ids=q.match(/\b[a-z]+[-_]\d[\w-]*\b/g);
    return (excerpt:string)=>{
        // Keep the subject, operation and evidence in one affirmative clause.
        return excerpt.split(/[!?;\n]|\.(?!\d)/).some(sentence=>{
            if(/\b(?:never|not|formerly|previously|no longer|obsolete|superseded)\b/i.test(sentence))return false;
            if(where && !(departure?origin:location).test(sentence))return false;
            if(ids&&!ids.every(id=>sentence.toLowerCase().match(/[\w-]+/g)?.includes(id)))return false;
            if(rental&&!rentalSubject(sentence,wanted))return false;
            if(!where && !(/^how long/.test(q)?duration:amount).test(sentence))return false;
            if(equivalent&&samePriceItem(equivalent,sentence))return true;
            const words=normalized(sentence).split(' ');
            return words.some((_,i)=>wanted.every((term,k)=>term===words[i+k]));
        });
    };
}
