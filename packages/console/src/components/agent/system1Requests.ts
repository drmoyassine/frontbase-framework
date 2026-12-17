export type Read = { name: 'local_date'; mode: 'day' | 'date' | 'time' | 'both' }
    | { name: 'pages_get'; id: string }
    | { name: 'pages_list' | 'styles_list' | 'list_engines' | 'engine_status' };

// Only match whole English requests. Filters, multiple actions and reference
// material belong to the ordinary turn. Similarity scores never grant a read.
export function parseRead(text: string): Read | undefined {
    if (text.length > 110 || /[\r\n]/.test(text)) return;
    // Only a complete, single-field read. Keep opaque IDs case-sensitive. The
    // workspace API still validates its own identifier format and permissions.
    const title = /^(?:please )?(?:(?:show|get|give me|what is) the title of (?:the )?page with id ([a-z0-9][a-z0-9_-]{0,63})|read (?:the )?page with id ([a-z0-9][a-z0-9_-]{0,63}) and tell me its title)[.?!]?$/i.exec(text.trim());
    if (title) return {name:'pages_get',id:title[1] ?? title[2]};
    if (!/^[a-zA-Z ?,!.'’\t]+$/.test(text)) return;
    const input = text.toLowerCase().replace(/’/g, "'").trim().replace(/[?.!]+$/, '').replace(/\s+/g, ' ')
        .replace(/^(?:please[ ,]+)?(?:(?:can|could|would|will) you (?:please )?)?/, '')
        .replace(/,? please$/, '');

    const clock = input.replace(/^(?:tell me |show me |give me |could i have |remind me )/, '');
    if (/^(?:what|which) day(?: of the week)? (?:is it|is today|it is)(?: today)?$/.test(clock))
        return { name: 'local_date', mode: 'day' };
    if (/^(?:what time is it(?: now| here| right now)?|do you have the time)$/.test(clock))
        return { name: 'local_date', mode: 'time' };
    const date = clock.match(/^(?:what's |what is )?(?:the |my )?(?:current |local |current local |today's )?(date and time|time and date|date|time)(?: now| right now| today)?$/);
    if (date && input !== date[1])
        return { name: 'local_date', mode: date[1] === 'time' ? 'time' : date[1] === 'date' ? 'date' : 'both' };

    if (/^(?:(?:check|show|get) (?:the )?(?:(?:health|status) of (?:the )?local edge|local edge (?:health|status))|is local edge healthy)$/.test(input))
        return { name: 'engine_status' };

    // Permit a polite address only before a complete listing command.
    const command = input.replace(/^(?:hi|hello|hey|thanks), /, '').match(/^(?:list(?: out)?|show(?: me)?|give me|display|fetch|pull up|can i see|i'd like(?: to see)?|what(?: are)?|which(?: are)?) (.+)$/);
    if (!command) return;
    const subject = command[1]
        .replace(/ (?:in|on|for) (?:this|my|the|our) (?:current )?(?:workspace|project|site|website)$/, '')
        .replace(/ here$/, '')
        .replace(/ (?:do (?:i|we) have|are available|are configured|are there|are|called)$/, '')
        .replace(/^(?:(?:a|the) )?(?:full |complete )?(?:list|names) of /, '')
        .replace(/^(?:all |all of )?(?:our |my |this site's |this workspace's |the site's |the )?(?:site |workspace |project |full |complete )?/, '')
        .replace(/^(?:every )?(page|style|theme|engine|edge engine|compute engine) (?:list|names?)$/, '$1s')
        .replace(/^every (page|style|theme|engine|edge engine|compute engine)$/, '$1s');
    if (subject === 'pages') return { name: 'pages_list' };
    if (subject === 'themes' || subject === 'styles') return { name: 'styles_list' };
    if (subject === 'engines' || subject === 'edge engines' || subject === 'compute engines') return { name: 'list_engines' };
}

// An exact request for an inclusive integer range needs no model or tool.
// Decline modifiers, unbounded output, ambiguous direction and compound tasks.
export function integerSequence(text: string): string | undefined {
    if (text.length > 80 || /[\r\n]/.test(text)) return;
    const match = /^(?:please )?(?:count(?: from (-?\d{1,3}))?|list (?:the )?(?:numbers|integers) from (-?\d{1,3})) (?:to|through) (-?\d{1,3})[.!?]?$/i.exec(text.trim());
    if (!match) return;
    const start = Number(match[1] ?? match[2] ?? 1);
    const end = Number(match[3]);
    if (end < start || end - start >= 64) return;
    return Array.from({length:end - start + 1}, (_,i) => start + i).join(', ');
}

// Only for a fresh factory-profile reply with no eligible tools or references.
export function conversationInstructions(id:string) {
    if (id === 'mini') return "You are a friendly, reliable assistant. Use your general knowledge to answer the user's question in a few words.";
    if (id === 'nano') return 'You are a helpful assistant. Give the requested result directly, completely and accurately. Keep it short. Reply naturally to the user, acknowledge thanks and return farewells.';
    return id === 'qwen'
        ? "You are Qwen, a helpful assistant. Respond briefly to the user's message. For thanks, acknowledge them. For farewells, say goodbye. For a request, give the complete answer directly."
        : 'You are a friendly, helpful assistant. Reply naturally and briefly. Complete the requested task in plain text. Give the result directly.';
}

// Compute a single unambiguous integer operation. Never evaluate user code,
// reinterpret dates or units, or round a fraction into a fabricated answer.
export function integerArithmetic(text:string):string|undefined {
    if (text.length > 80 || /[\r\n]/.test(text)) return;
    const match = /^(?:please )?(?:what is|what's|calculate|compute) (-?\d{1,9}) (plus|minus|times|multiplied by|divided by|[+*/×÷-]) (-?\d{1,9})[.?!]?$/i.exec(text.trim());
    if (!match) return;
    const [,left,operator,right] = match;
    const a = Number(left), b = Number(right);
    let value:number;
    switch (operator.toLowerCase()) {
        case '+': case 'plus': value = a+b; break;
        case '-': case 'minus': value = a-b; break;
        case '*': case '×': case 'times': case 'multiplied by': value = a*b; break;
        case '/': case '÷': case 'divided by': value = a/b; break;
        default: return;
    }
    return Number.isSafeInteger(value) ? String(value) : undefined;
}
