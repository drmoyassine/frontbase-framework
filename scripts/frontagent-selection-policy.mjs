// Experimental English integer tasks only. No access to test cases or labels.
import {operations} from './frontagent-reasoning-semantic.mjs';

export const names={
    'n+n':'add','n-n':'subtract','n*n':'multiply','n/n':'divide',
    'n*n+n':'multiply then add','n*n-n':'multiply then subtract',
    '(n+n)*n':'add then multiply','(n-n)/n':'subtract then divide',
    'n+n+n':'add twice','n*n*n':'multiply twice','n-n-n':'subtract twice',
    '(n+n)/n':'add then divide','UNKNOWN':'unknown',
};
export const operation=expression=>names[expression.replace(/\d+/g,'n')];
export const examples={
    'n+n':['We have several of one kind and several of another kind. Combined count?','New items arrive to join the existing ones. Total now?'],
    'n-n':['Some stock is used. How much is still available?','How much remains after an amount is taken?'],
    'n*n':['Each package holds the same quantity. Total items in several packages?', 'Rows of seats. Count all the seats.'],
    'n/n':['Share equally among recipients. How many does each get?', 'How many items per box if the boxes contain equal numbers?'],
    'n*n+n':['Equal packs plus extra loose pieces. How many in all?'],
    'n*n-n':['Equal groups. Some of the items are used. How many are left?'],
    '(n+n)*n':['One kit contains two types of parts. How many pieces for all kits?'],
    '(n-n)/n':['Some are reserved. What does each person get from the remainder?'],
    'n+n+n':['Three different quantities are put together. Total?'],
    'n*n*n':['There are boxes of bags of items. How many in all?'],
    'n-n-n':['Stock is reduced in two stages. How many are still there?'],
    '(n+n)/n':['Combine two amounts before sharing. How many each?'],
    UNKNOWN:['Numbers describe unrelated things. The requested measure is unknown.','What is the price without a rate?', 'How many have a particular property that is not stated?'],
};
export const catalog=Object.fromEntries(Object.entries(operations).map(([op,values])=>[op,values.concat(examples[op])]));
export const normalize=q=>q.replace(/\d+/g,'some');

// Drop competing rows before either encoder, decoder or calculator. Ambiguous
// labels and repeated IDs fail closed, even if both answers would be equal.
export function isolate(text){
    const [request,...lines]=text.split('\n');
    if(!lines.length)return {query:request,id:''};
    const rows=lines.map(row=>row.match(/^([AB]) ([a-z]+): (.+)$/i));
    if(rows.some(r=>!r)||new Set(rows.map(r=>r[1])).size!==lines.length)return null;
    const matches=rows.filter(r=>request.toLowerCase().split(/[^a-z]+/).includes(r[2].toLowerCase()));
    if(matches.length!==1)return null;
    const [,id,,data]=matches[0];
    return {query:data+'. '+request,id};
}

// Keep an explicit "insufficient facts" option. These hypotheses are
// independent of the calculator and may be compared with a model proposal.
// Arithmetic advice for the English integer experiment. A null result means
// the verifier has no strong proposal. It does not certify a numeric answer.
function measureGap(facts,goal){
    const dimensions=[
        /\b(price|cost\w*|money|charges?|pay|paid|fees?|dollars?|euros?|cents?|credits?)\b/,
        /\b(distance|far|miles?|km|kilomet\w*|metres?|meters?|speed|length)\b/,
        /\b(mass|weigh\w*|grams?|kg|pounds?|tons?)\b/,
        /\b(duration|time|hours?|minutes?|seconds?)\b/,
        /\b(area|square|width|surface)\b/,
        /\b(volume|litres?|liters?|gallons?|ml)\b/,
    ];
    const mentionsTime=goal.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday|tomorrow|today)\b/g)??[];
    return mentionsTime.some(word=>!facts.includes(word))||dimensions.some(re=>re.test(goal)&&!re.test(facts));
}
// Classify a request for an unobserved subset before using any available
// counts. Restrict the heuristic to the controlled word-problem domain.
function missingRelation(facts,goal){
    if(/^how many (in|per|for|at|by)\b/.test(goal))return false;
    const condition=goal.match(/^how many (?:of (?:the |its )?)?\w+ (.+?)[?]?$/)?.[1]??'';
    const qualifier=condition.replace(/^(are|were|have|had|will) /,'');
    if(qualifier&&!/^(?:in|from|at|on|of|by|after|for|out|does|did|do|usable|there|each|per|left|remain\w*|still|work if|free|unused|available|needed|now|total|altogether|all)\b/.test(qualifier)&&
        !facts.includes(qualifier)&&!/\d/.test(goal)&&!total.test(goal))return true;
    if(/\b(largest|smallest|longest|shortest|maximum|minimum|varied|unequal)\b/.test(goal))return true;
    // With a literal "per X" rate and a second quantity the denominator
    // must actually be quantified (or be the requested unit of division).
    const rate=facts.match(/\bper ([a-z]+)\b/);
    if(rate&&!/\bper\b/.test(goal)&&!/\b(equal|equally|split|evenly)\b/.test(facts)){
        const unit=rate[1].replace(/s$/,'');
        const matches=[...(facts.replace(rate[0],'')+' '+goal).matchAll(/\d+ ([a-z]+)/g)];
        if(matches.length&&!matches.some(([,name])=>name.replace(/s$/,'')===unit))return true;
    }
    return false;
}
const reduction=/\b(remain\w*|left|lost|gone|used|reserv\w*|broken|discard\w*|taken|remove\w*|damaged|keep\w*|spen[dt]|deduct\w*|sold|set aside|sell\w*|ship\w*|process\w*|drain\w*|dispatch\w*|mail\w*)\b/;
const repeated=/\b(each|every|per|times|of \d+|with \d+|an? (hour|day|week|minute))\b/;
const total=/\b(total|combined|altogether|sum|in all|overall|now)\b/;
export function checkFacts(query,firstRun=false){
    const s=query.toLowerCase().replace(/\s+/g,' ');
    const n=s.match(/\d+/g)??[];
    const split=s.match(/^(.*?[.!])\s+([^.!?]+\??)$/);
    const facts=split?.[1]??s;
    const goal=split?.[2]??'';
    if(n.length<2||measureGap(facts,goal)||/\b(missing|unstated|unspecified|vary|varies|differ|different|unknown)\b/.test(facts))return 'unknown';
    const splitEven=/\b(shared?|split|divid\w*|evenly|equal\w*|identical|distribut\w*|same number)\b/.test(facts);
    const same=repeated.test(facts)||(!firstRun&&/\d+ such\b/.test(facts));
    const extra=/\b(another|additional|more|extra|loose|plus)\b/.test(facts);
    const sum=total.test(goal||s);
    const balance=/\b(remain\w*|left|unused|spare|still|waiting|balance|free)\b/.test(goal);
    const afterFirst=facts.slice(facts.search(/\d/));
    const fewer=(!firstRun&&/\b(occupied|dedicated|closed|unavailable|allocated|supplie[sd]|give[sn]?|gave|withdraw\w*|withdrew|spent|sent|emptie[sd]|lost|consum\w*|cancel\w*)\b/.test(afterFirst))||reduction.test(afterFirst)||(/\d/.test(goal)&&reduction.test(goal));
    if(n.length===2){
        if(!firstRun&&!balance&&missingRelation(facts,goal))return 'unknown';
        // A new attribute of a subset needs evidence. A bare cardinality or
        // co-occurrence of numbers is insufficient.
        const qualifier=goal.match(/\b(?:is|are|was|were|have|has)\s+([a-z]+)/)?.[1];
        if(!sum&&!balance&&!fewer&&qualifier&&!/^(in|on|at|there|for|needed|available|the|a|an|each|per)$/.test(qualifier)
            &&!facts.includes(qualifier))return 'unknown';
        if(splitEven)return 'divide';
        if(!balance&&!sum&&!fewer&&!same&&!extra&&/\band\b/.test(facts)&&/^how many (?:of|\w+ \w+ \w+)/.test(goal)
            &&!/^how many \w+ (?:at|in|for) \w+/.test(goal))return 'unknown';
        if(sum&&!same)return 'add';
        if(balance){
            if(!fewer&&/\b(and|for)\b/.test(facts))return 'unknown';
            return 'subtract';
        }
        if(fewer&&!same)return 'subtract';
        if(same)return 'multiply';
        if(extra)return 'add';
        if(/\band\b/.test(facts)&&/^how many \w+(?: (?:at|in|for) \w+)?\??$/.test(goal))return 'add';
    }
    if(n.length===3){
        const tail=(firstRun?s:facts).split(/\d+/).slice(2).join(' ');
        const removed=reduction.test(tail)||balance||(splitEven&&fewer);
        if(splitEven)return removed?'subtract then divide':'add then divide';
        if(removed)return same?'multiply then subtract':'subtract twice';
        if((/\b(and|plus)\b/.test(facts)&&/\d/.test(goal))||
            /(?:each|every)\b.*\d+.*\b(?:and|plus)\b.*\d+.*(?:for|in|across) \d+/.test(s))return 'add then multiply';
        const links=facts.split(/\d+/);
        if(links.length===4&&repeated.test(links[1].trim()+' 0')&&(repeated.test(links[2].trim()+' 0')||/\bsuch\b/.test(links[3])))return 'multiply twice';
        if(same&&/\d/.test(goal))return 'multiply twice';
        if(same)return 'multiply then add';
        if(sum)return 'add twice';
    }
    return null;
}

// The second-pass decision is a similarity margin, not calibrated confidence.
// When the verifier is inconclusive retain the semantic or hybrid proposal.
export function shortlist(order){
    if(order.length<2||order[0][1]-order[1][1]>=0.05)return null;
    return [...new Set([order[0][0],order[1][0],'unknown'])].sort();
}
export function decide(check,proposed,options){
    return options.includes(check)?check:check?'unknown':proposed;
}

// Only the original public screen and first comparison serve as demonstrations.
// The operation annotations are independent of the computed outputs.
export function withExamples(development){
    const reference=structuredClone(catalog);
    const groups=[
        ['n+n','n-n','n*n','n/n'],
        ['n*n-n','(n+n)*n','(n-n)/n','n*n+n'],
        ['n*n','n-n','n+n','n/n'],
        ['UNKNOWN','UNKNOWN','UNKNOWN','UNKNOWN'],
    ];
    for(const [id,q] of development){
        const i=Number(id.slice(1))-1;
        const g='ABCD'.indexOf(id[0]);
        const op=groups[g][i%4];
        reference[op].push(normalize(isolate(q).query));
    }
    return reference;
}

// After the second evaluation. Preserve the first two verifiers above for
// exact replay. Normalize grammatical roles before checking the relation.
export function verifyRoles(query){
    const s=query.toLowerCase().replace(/\s+/g,' ');
    const goal=s.match(/[.!]\s+([^.!?]+\??)$/)?.[1]??'';
    const facts=goal?s.slice(0,-goal.length):s;
    // "How much X" requires X or a quantity convertible to it. Do not
    // substitute a count for an unobserved measurement.
    const requested=goal.match(/^how much (?:total )?([a-z]+)/)?.[1];
    if(requested&&!/^(do|did|does|is|was|per|for|of|will|can|has|have|each|more|less|remain\w*)$/.test(requested)
        &&!facts.includes(requested))return 'unknown';
    const normal=facts
        .replace(/^([^\d]*?)\bwith (?=\d)/,'$1')
        .replace(/(\d+ )used (?=[a-z]+s\b)/g,'$1preowned ');
    const scopedGoal=goal.replace(/^how many (available|free|remaining|spare) ([a-z]+)\b/,'how many $2 remain')
        .replace(/^how many (?:go|went|belong|are allocated) to each\b/,'how many per');
    // A conditional clause can itself supply a numeric change.
    const condition=scopedGoal.match(/^(.+?)\s+if\s+(.*\d+[^?]*)\??$/);
    return condition?checkFacts(normal+condition[2]+'. '+condition[1]+'?'):checkFacts(normal+scopedGoal);
}

// Postmortem only. Check semantic conflicts before an unqualified veto.
// A transfer out is a reduction, loose extras are additive, and the
// destination of a fair share need not be a new attribute.
export function verifyRelations(query){
    const normalized=query.toLowerCase()
        .replace(/\b(lends?|lent|donates?|donated|hands? out)\s+(?=\d)/g,'gives ')
        .replace(/\b([a-z]+|\d+)\s+each\s+(plus|and another)\s+(?=\d)/g,'$1 $2 ')
        .replace(/\b([a-z]+) (?:go|went|belong|are allocated) to each\b/g,'$1 per');
    return verifyRoles(normalized);
}
