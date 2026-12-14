export type Read = { name: 'local_date'; mode: 'day' | 'date' | 'time' | 'both' }
    | { name: 'pages_list' | 'styles_list' | 'list_engines' };

// Only match whole English requests. Filters, multiple actions and reference
// material belong to the ordinary turn. Similarity scores never grant a read.
export function parseRead(text: string): Read | undefined {
    if (text.length > 110 || !/^[a-zA-Z ?,!.'’\t]+$/.test(text)) return;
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

    const command = input.match(/^(?:list(?: out)?|show(?: me)?|give me|display|fetch|pull up|can i see|i'd like(?: to see)?|what(?: are)?|which(?: are)?) (.+)$/);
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
