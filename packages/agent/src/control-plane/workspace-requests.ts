// Closed count intent only. A filter, request for another source or second
// operation must never be silently converted into a workspace-wide total.
export function workspacePageCountRequest(text:string):boolean {
    if(text.length>160||/[\r\n]/.test(text))return false;
    const q=text.trim().replace(/[.?!]$/,'').replace(/^(?:(?:can|could|would) you )?(?:please )?/i,'');
    return /^(?:(?:(?:show|tell|give)(?: me)? |display )?how many (?:workspace )?pages (?:i can access|can i access|do i have|i have|are there|are in (?:my|this|the) workspace)|(?:show(?: me)?|display|give me|count) (?:the |my |all )?(?:accessible |workspace )?(?:page count|number of pages|pages i can access)|count (?:all )?(?:my |accessible |workspace )?pages)(?: as (?:a )?(?:metric|card))?$/i.test(q);
}

// The host computes total before reducing its response to page summaries.
// A partial list, an array alone or an invalid total cannot establish a count.
export function workspacePageTotal(raw:unknown):number|undefined {
    if(typeof raw!=='string'||raw.length>10000)return;
    try{
        const result=JSON.parse(raw);
        if(result?.success===true && Array.isArray(result.data) && Number.isSafeInteger(result.total) &&
            result.total>=result.data.length && result.total>=0)return result.total;
    }catch { /* The source is unavailable. */ }
}

export type Read = { name: 'local_date'; mode: 'day' | 'date' | 'time' | 'both' }
    | { name: 'pages_get'; id: string }
    | { name: 'pages_list' | 'styles_list' | 'list_engines' | 'engine_status' };

// Only match whole English requests. Filters, multiple actions and reference
// material belong to the ordinary turn. Similarity scores never grant a read.
export function parseRead(text: string): Read | undefined {
    if (text.length > 110 || /[\r\n]/.test(text)) return;
    // Only a complete, single-field read. Keep opaque IDs case-sensitive. The
    // workspace API still validates its own identifier format and permissions.
    const title = /^(?:(?:can|could|would|will) you )?(?:please )?(?:(?:show(?: me)?|read|tell me|get|give me|what is) the title of (?:the )?page with id ([a-z0-9][a-z0-9_-]{0,63})|read (?:the )?page with id ([a-z0-9][a-z0-9_-]{0,63}) and tell me its title)[.?!]?$/i.exec(text.trim());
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

function unreadable(): never {
    throw new Error('The workspace tool did not return a readable result.');
}

export function formatWorkspaceRead(read: Read, value: unknown, field: 'title'|'slug'='title'): string {
    if (read.name === 'local_date') {
        if (!value || typeof value !== 'object' || !('time' in value) || typeof value.time !== 'string') unreadable();
        const now = new Date(value.time);
        if (!Number.isFinite(now.getTime())) unreadable();
        const formats: Record<typeof read.mode, Intl.DateTimeFormatOptions> = {
            date: { dateStyle: 'long' }, day: { weekday: 'long' }, time: { timeStyle: 'medium' },
            both: { dateStyle: 'long', timeStyle: 'medium' },
        };
        return new Intl.DateTimeFormat('en-US', formats[read.mode]).format(now);
    }

    // Only page summaries include a total. Other list routes return arrays
    // and can be truncated by the tool endpoint before JSON parsing.
    if (typeof value !== 'string' || value.length > 10_000) unreadable();
    let rows: unknown;
    let total: number | undefined;
    try { rows = JSON.parse(value); } catch { unreadable(); }
    if (read.name === 'pages_get') {
        if (!rows || typeof rows !== 'object' || !('success' in rows) || rows.success !== true || !('data' in rows)) unreadable();
        const page = rows.data;
        if (!page || typeof page !== 'object' || !('id' in page) || page.id !== read.id || !('title' in page)) unreadable();
        if (field==='slug') {
            if (!('slug' in page) || typeof page.slug!=='string' || !/^[a-zA-Z0-9_-]{1,180}$/.test(page.slug)) unreadable();
            return page.slug;
        }
        if (typeof page.title !== 'string' || !page.title.trim() || page.title.length > 300 ||
            /[\p{Cc}\p{Zl}\p{Zp}]/u.test(page.title)) unreadable();
        return page.title;
    }
    if (read.name === 'engine_status') {
        // The service can be reachable while the state database is down.
        // Never echo provider details, connection errors or arbitrary fields.
        if (!rows || typeof rows !== 'object' || !('service' in rows) || rows.service !== 'frontbase-edge' ||
            !('status' in rows) || rows.status !== 'ok' || !('bindings' in rows)) unreadable();
        const bindings = rows.bindings;
        if (!bindings || typeof bindings !== 'object' || !('stateDb' in bindings)) unreadable();
        const state = bindings.stateDb;
        if (!state || typeof state !== 'object' || !('status' in state)) unreadable();
        if (state.status === 'error') return 'Local Edge is reachable. The database check failed.';
        if (state.status !== 'ok') unreadable();
        return 'Local Edge is reachable. The database check passed.';
    }
    if (read.name === 'pages_list') {
        if (!rows || typeof rows !== 'object' || !('success' in rows) || rows.success !== true ||
            !('data' in rows) || !('total' in rows) || typeof rows.total !== 'number' || !Number.isSafeInteger(rows.total)) unreadable();
        total = rows.total;
        rows = rows.data;
    }
    if (!Array.isArray(rows) || (total !== undefined && total < rows.length)) unreadable();
    if (!rows.length) return total ? unreadable() : 'No results.';
    const names = rows.slice(0, 10).map(row => {
        const name: unknown = row?.[read.name === 'pages_list' ? 'title' : 'name'];
        if (typeof name !== 'string' || !name.trim() || name.length > 180 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) unreadable();
        return name;
    });
    const count = total ?? rows.length;
    const header = names.length < count ? 'Showing ' + names.length + ' of ' + count + '.\n' : '';
    return header + names.join('\n');
}

// Copy only an unambiguous word in a supplied literal. Restrict the grammar to
// an entire transformation. Never treat a resource identifier as its contents.
export function literalWord(query:string):string|undefined {
    if(query.length>512||/[\r\n]/.test(query))return;
    const q=query.trim().replace(/[.?!]$/,'').replace(/^please /i,'');
    // A complete literal casing request never needs a write grant. Do not
    // treat references, multi-action input or a page ID as a literal.
    const input=q.replace(/[.?!] (?:answer in|respond with|give just) (?:one|a single) word$/i,'');
    const initial=/^(?:change the first letter of (?:the word )?([a-z]+) to upper ?case|capitalize (?:only )?the (?:initial|first letter) of (?:the word )?([a-z]+))$/i.exec(input);
    if(initial){
        const word=initial[1]??initial[2];
        if(!/^(?:it|this|that|them|these|those|my|the|its|page|title|slug|id|name|field)$/i.test(word))
            return word[0].toUpperCase()+word.slice(1);
    }
    const casing=/^(?:(?:change|convert|turn|put) (?:the word )?([a-z]+) (?:to|into)|(?:what is|write|give me|return) (?:the word )?([a-z]+) in) (upper|lower) ?case$/i.exec(input);
    if(casing){
        const value=casing[1]??casing[2];
        if(!/^(?:it|this|that|them|these|those|my|the|its)$/i.test(value))
            return casing[3].toLowerCase()==='upper'?value.toUpperCase():value.toLowerCase();
    }
    const pos=/^(?:(?:what is|which is|give me|extract|return|tell me) (?:the )?(first|second|third|last) word|which word (?:is|comes) (first|second|third|last)) (?:in|from|of) (?:(?:the )?(?:title|label|string|name|text|field) )?["“]([^"“”]+)["”]$/i.exec(q);
    if(pos){
        const words=pos[3].trim().split(/\s+/);
        if(words.some(word=>!/^[\p{L}\p{N}]+$/u.test(word)))return;
        const order=(pos[1]??pos[2]).toLowerCase();
        return order==='last'?words.at(-1):words[['first','second','third'].indexOf(order)];
    }
    const sep=/^(?:which word (?:is|comes)|(?:what is|return|extract|give me|tell me) (?:the )?word) (before|after) (?:the )?(slash|dash|colon|pipe|underscore) in (.+)$/i.exec(q);
    if(!sep)return;
    const text=sep[3].replace(/^["“]([^"“”]+)["”]$/,'$1');
    const symbol='/-:|_'[['slash','dash','colon','pipe','underscore'].indexOf(sep[2].toLowerCase())];
    const pair=text.split(symbol).map(s=>s.trim());
    if(pair.length!==2||pair.some(part=>!/^[\p{L}\p{N}]+$/u.test(part)))return;
    return pair[sep[1].toLowerCase()==='before'?0:1];
}
