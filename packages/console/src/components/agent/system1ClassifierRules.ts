// Frozen system1-en3 English feature order and scale. The encoder contributes 384
// features, followed by 51 phrase flags and three groups of seven domain flags.
export function describeRequest(text: string) {
    const s = text.normalize('NFKC').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
    const words = s.match(/[\p{L}\d]+/gu) ?? [];
    const wantsRead = /\b(list|read|inventory|enumerate|see|which|what|fetch|look up|pull|display|show|give|view|count|how many|number of|open|tell me|names|total|catalog|browse|return|what's|got|any|grab|available|bring|print)\b/.test(s);
    const pages = /\b(page[s]?|screens?|sitemap|webpages?|routes?|urls?)\b/.test(s);
    const styles = /\b(theme[s]?|styles?|designs?|looks|palettes?|templates?|presets?)\b/.test(s);
    const engines = /\b(edge|compute|engines?|runtimes?|workers?|backends?|instances?|server[s]?|deployment[s]?)\b/.test(s);
    const health = /\b(health\w*|status|ping|respond\w*|alive|up|down|offline|online|reachable|operational|check on|running|working|performing|okay)\b/.test(s);
    const flow = /\b(workflows?|flows?|automations?|pipelines?|jobs?|routines?|tasks?)\b/.test(s);
    const date = /\b(time|clock|date|day|weekday|month|today|timestamp|calendar|year|hour)\b/.test(s);
    const launch = /\b(run|launch|execute|start|kick|trigger|fire|invoke|initiate|activate|set off|rerun|test|dispatch)\b/.test(s);
    const edit = /\b(change|retitle|rename|update|set|switch|modify|replace|edit|make|rewrite|call|fix|correct|turn|revise)\b/.test(s);
    const title = /\b(title|heading|headline|caption|slug|name|content|body|description|copy|text|header)\b/.test(s);
    const target = /\b(to|with|as|read|say|says|reads|into|be|from)\s+["'a-z0-9]|[“"]\S+|[:=]\s*\w/.test(s);
    const no = /\b(never|no|not|without|skip|avoid|cancel|stop|instead|refrain|forget|ignore|don't|won't|shouldn't|can't|wouldn't|isn't|didn't|hold off|hold on|dont)\b/.test(s);
    const explain = /\b(how (do|would|can|could|should|to|does|did|is)|learn|explain|steps|guide|meaning|example|tutorial|instructions|teach|what does|where (do|can|is)|where's|possible to|hypothetic\w*|suppose|would happen|what if|simulate|pretend|example|imagine|why|quote|translate|rephrase|summari[sz]e|about|ability|able to|thanks|thank you|can (?:this|it|the app)|support[s]?)\b/.test(s);
    const multi = /\b(and|then|both|also|plus|along with|after that|followed by|before you|as well as|first .+ next)\b|[;&]/.test(s) && !/\b(date and time|time and date|day and date)\b/.test(s);
    const scoped = /\b(only|except|exclude|filter\w*|limit|since|yesterday|tomorrow|recent\w*|sort\w*|compar\w*|group\w*|rank\w*|order(?:ed)? by|per|by (?:region|name|date|status|provider|author|type)|last|first \d+|newest|oldest|alphabeti\w*|between|published|drafts?|unpublished|matching|contains?|inactive|active|failing|starting with|slower|faster|broken|missing|during|created|edited|this (?:week|month|year)|that (?:use|have|were|are)|under|more than|whose|with (?:no|a|an|the)|tagged|updated|modified|from (?:last|this)|over \d+)\b/.test(s);
    const other = /\b(add|build|create|remove|export|share|delete|archive|publish|unpublish|schedule|reset|restart|reboot|disable|invite|clone|duplicate|install|generate|deploy|email|send|download|connect|upload|preview|apply|deactivate|erase|wipe|drop|design|write|undo|enable|move|rollback)\b/.test(s);
    const deep = /\b(analys\w*|analyz\w*|debug\w*|diagnos\w*|investigat\w*|reason\w*|trace|strategy|plan\w*|root cause|troubleshoot\w*|migration|audit|architecture|optim\w*|design|roadmap|failures?|failing|outages?|recommend|correlate|trade.?offs?|explain why|figure out|why (?:is|does|do|did|would|are|has|have|was))\b/.test(s);
    const ref = /\b(it|that one|that thing|those|this one|them|that list|the other|again|same|previous|this|there|latter|former|these|other one|that (?:page|workflow|flow|engine|worker)|one of|second one|first one|something|the selected|the usual|go ahead|do so|proceed)\b/.test(s);
    const generic = /\b(list|show|count|status|check|run|edit|start|launch|change|trigger|execute|rename|update|ping|how many|open|which one|pull|fetch|display|options|give me|try|do|which|again|redo)\b/.test(s);
    const context = pages || styles || engines || flow || date;
    const action = edit || launch || wantsRead || health;
    const absent = !context && generic && words.length <= 9;
    const named = /\b(?:[A-Z][\w-]+|[a-z]+[-_]\w+|\w*\d+)\b/.test(text.replace(/^\S+\s*/, '')) || /["“'‘]\w+[^.]*["”'’]/.test(text) || /\b(local|built.in|default|primary)\b/.test(s);
    const missing = (launch && flow && !named && /\b(?:the|my|a|our|this|that|some) (?:workflow|flow|automation|job|pipeline)\b[?.! ]*(?:now|please|again)?[?.! ]*$/.test(s)) ||
        (edit && (pages || title) && (!target || /\b(?:the|a|my|this|that) page(?: title| heading)? (?:to|as)\b/.test(s) && !/\bpage (?:of|for|on)\b/.test(s))) ||
        (health && engines && !named && /\b(the|an?|my|this|that|our) (edge )?(engine|worker|instance|runtime)\b/.test(s)) ||
        (ref && action && !date && !(pages && /\bpages\b/.test(s))) || absent;
    const all = /\b(all|every|available|entire|full|installed|complete|list|count|names|inventory|how many)\b/.test(s);
    const local = /\b(today|time|now|today's|right now|clock|current|local|device|here|computer|system|timezone|weekday)\b/.test(s);
    const unsupported = no || explain || other || scoped || multi || deep;
    const ready = !unsupported && !missing;
    const domains = [
        date && local, pages, styles, engines && !health, health && (engines || named),
        edit && (pages || title) && target, launch && (flow || named),
    ];
    const signals = [
        wantsRead, pages, styles, engines, health, flow, date, launch, edit, title, target,
        no, explain, multi, scoped, other, deep, ref, generic, context, action, absent, named,
        missing, all, local, unsupported, ready, words.length < 5, words.length >= 11, words.length >= 16,
        /\d/.test(s), /\?/.test(s), /["“]/.test(s), missing && !unsupported, ref && !context,
        generic && !context && !date, edit && !target, launch && !named, health && !named,
        date && local && ready, scoped || multi, edit && title, engines && health, health && scoped,
        wantsRead && all, launch && flow, flow && !launch, pages && edit, all && !edit && ready,
        ref && !date && action,
    ];
    const values = [
        ...signals, ...domains, ...domains.map(x => x && ready), ...domains.map(x => x && wantsRead && ready),
    ].map(match => match ? 0.29 : 0);
    return { values, missing, no, deep, scoped, multi, other };
}

// Slot completeness is independent of the tool-level confidence. These rules
// can only change advice. They never feed the fast path or resolve arguments.
const vocab = 'pages engines engine styles themes workflow workflows status health titles update rename current date time'.split(' ');

function correctTypo(w: string) {
    if (w.length < 4 || vocab.includes(w))
        return w;
    for (const x of vocab) {
        if (w.length === x.length) {
            for (let i = 0; i < w.length - 1; i++)
                if (x === w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2))
                    return x;
        }
        if (x.length === w.length + 1)
            for (let i = 1; i < x.length - 1; i++)
                if (x.slice(0, i) + x.slice(i + 1) === w)
                    return x;
    }
    return w;
}

export function resolveIntent(text: string, f: ReturnType<typeof describeRequest>, raw: string, support: number, ask: number, level: number) {
    const s = text.toLowerCase().replace(/’/g, "'").replace(/[a-z]+/g, correctTypo);
    const q = s.replace(/"[^"]*"|“[^”]*”|'[^']*'/g, ' # ');
    const plurals = /\b(pages|styles|themes|engines|workers|runtimes|screens)\b/.test(q);
    const read = /\b(list|name|count|inventory|roster|register|registry|catalog|all|every|each|entire|available|how many|what|which|have|see|show|pull up|give|supply|display|fetch|bring|enumerate|gimme|total|selection)\b/.test(q);
    const edit = /\b(put|rename|retitle|set|change|replace|edit|update|revise|make|rewrite)\b/.test(q);
    const launch = /\b(launch|start|trigger|invoke|kick|fire|execute|run|initiate|go|dispatch|activate|in motion)\b/.test(q);
    const flow = /\b(flow|automation|workflow|pipeline)\b/.test(q);
    const health = /\b(alive|available|status|ping|reachable|operational|respond\w*|healthy|health|online|up|running|down|offline)\b/.test(q);
    const quoted = /#/.test(q);
    const clearEdit = edit && /\b(title|content|heading|rename|retitle|page|headline|body|text|copy)\b/.test(q) && (/\b(?:to|as|with|say|read|by|be)\s+[\w#'“"]|[:=]\s*\S/.test(q) || quoted);
    const named = quoted || /\b(?:local|default|built.in|primary|production|staging|dev)\b/.test(q) || /\b[A-Z][a-zA-Z0-9-]+\b|[\w-]+[_-]\w+|\d/.test(text.replace(/^\S+\s*/, ''));
    const precise = /\b(?:only|except|most recent|newest|earliest|oldest|just the ones|filter\w*|group\w*|compar\w*|between|per|tagged|in order|sort\w*|alphabetic\w*|by (?:type|author|date|region|provider)|unpublished|published pages|draft pages|start with|most recently|each (?:language|type|region)|the same as|per|grouped|pages (?:with|which|that|from|created|under|updated)|active engines|failed|slower|last (?:week|year|month)|starting with|ending with|greater than|that (?:are|have|contain|include))\b/.test(q);
    const extra = /\b(twice|both|then|along with|after that|subsequently|as well as|followed by|also|plus|and (?:what|which|how|show|tell|list|check|run|change|rename|give|start|count|all|my|the|themes|styles|pages|engines|launch|find)|if|unless|assuming|provided)\b|[;&]/.test(q);
    const blocked = f.no || /\b(?:step.by.step|tutorial|how (?:to|can i|do i|would i)|teach|guide|explain|what if|what does|example|instructions|can it|would happen|imagine|pretend|possible to|thank you|translate|hypothetic\w*|meaning of)\b/.test(q);
    const refer = /\b(?:whichever|one of|which one|usual|those|other one|the same one|it again|discussed|forget which|forgot which|forgot the|remember (?:the|its)|that (?:one|page|list|category|workflow|engine|flow|worker|thing|theme)|this (?:one|page|workflow|engine|worker)|that we|previous one|the other|one i|last (?:one|time)|the one|earlier|these|them again|what about it|what about that|do it|our usual)\b/.test(q);
    const missingChange = edit && !clearEdit && /\b(?:title|name|page|copy|heading)\b/.test(q);
    const ambiguity = refer && !/\b(?:instead of|before you|don't|do not)\b/.test(q) || missingChange || launch && flow && !named && /\b(?:an?|the|our|my|this|that) (?:flow|workflow|automation|pipeline)\b/.test(q);
    const tool = launch && flow && named ? 'triggerWorkflow' : clearEdit ? 'pages_update' : health && named && !plurals && !flow ? 'engine_status' : null;
    const inventory = read && (/\b(?:pages|web pages|screens|page (?:inventory|list|roster)|every page)\b/.test(q) ? 'pages_list' :
        /\b(?:themes|styles|presets|style (?:list|inventory)|every (?:theme|style))\b/.test(q) ? 'styles_list' :
            /\b(?:engines|workers|runtimes|engine (?:registry|inventory|roster|list)|every engine)\b/.test(q) ? 'list_engines' : null);
    const when = /\b(?:today|today's|right now|current|local|device|clock|computer|now|here|currently)\b/.test(q) && /\b(?:today|date|clock|time|weekday|day|hour)\b/.test(q) && !/\b(until|ago|difference|what was|tomorrow|yesterday|in \w+ time|next)\b/.test(q);
    const proposal = tool || inventory || (when ? 'local_date' : null);
    const evidence = raw !== 'none' || support >= 0.30 || (plurals && read && !f.scoped && !f.multi && !f.deep);
    const candidate = evidence && !blocked && !precise && !extra && (!f.other || tool || (inventory && !edit))
        && (!f.deep || inventory) && !ambiguity ? proposal : null;
    const clarify = !candidate && !blocked && (ambiguity || ask > 0.39 || (f.missing && ask > 0.17));
    const skip = blocked || extra || precise || clarify;
    const intent = skip ? 'none' : candidate ?? raw;
    const complexity: 0 | 1 | 2 = candidate ? 0 : level === 2 ? 2 : (extra || precise || level === 1) ? 1 : 0;
    const can = intent !== 'none' && (!!candidate || support >= 0.40);
    return { intent, can, clarify, complexity, blocked: skip };
}
