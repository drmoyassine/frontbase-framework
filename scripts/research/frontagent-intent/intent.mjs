// Research only. These pure functions run before any response is rendered.
// A grant permits a read. Only an explicit request supplies the intent.
export function transition(query, choices, prior, input, parse, advice) {
    const abandon = {kind:'replace', disengaged:true};
    if (query.length>240 || /[\r\n\u0000-\u001f]/u.test(query)) return abandon;
    const q=query.trim().replace(/[.?!]+$/,'').replace(/’/g,"'").replace(/\s+/g,' ')
        .replace(/^(?:(?:could|can|would|will) you )?(?:please )?/i,'').replace(/,? please$/i,'');
    if (/^(?:(?:do not|don't|never) (?:go ahead|continue|proceed|do (?:that|it)|run (?:it|that))|leave (?:it|that) alone|(?:cancel|abort|drop|stop|forget|discard|skip|scrap)(?: (?:it|that|this|the (?:request|task|change|edit|lookup)))?|never ?mind)$/i.test(q)) return {kind:'cancel'};
    if (input.kind==='cancel'||input.kind==='begin') return input;

    // The old correction splitter accepts arbitrary preambles before ", actually".
    // Only a visible choice can be the item being corrected.
    const correction=q.match(/^(.+?),\s*(?:actually|sorry(?:,? i meant)?|i mean)\s+/i);
    if (correction && !/^no$/i.test(correction[1]) &&
        !/^new title: /i.test(q) && parse(correction[1],choices,prior,advice).ids?.length!==1) return abandon;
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
        const answer=parse(ordinal?'#'+ordinal[1]:named[1],choices,prior,advice);
        if (answer.kind==='answer' && answer.ids?.length===1)
            return {...answer,correct:answer.correct||/^i mean /i.test(q)};
        return abandon;
    }
    if (input.kind==='answer') return input;
    if (/^(?:which (?:one|is it)|what (?:about|if)|can you (?:do|use) (?:it|that))\b/i.test(q)) return abandon;
    // Release the old intent *before* the next question. Neither an unknown
    // reply nor a model vote may keep a target or pending review executable.
    if (/^(?:(?:never mind|forget that),? )?(?:who|what|which|whose|when|why|where|how|is|are|does|can|could|explain|define|describe|tell me)\b/i.test(q))
        return {kind:'replace',question:true};
    return prior || input.kind==='uncertain' ? abandon : input;
}

export function route(query, catalog, registry, plan, parseRead, question=false) {
    const p=registry?.profile;
    if (!p || p.systemPrompt!==registry.defaultPrompt || registry.liveSuffix ||
        p.skills.length || p.loop?.toolGuidance || (p.loop?.mode??'smart')!=='smart' ||
        p.loop?.maxModelPasses===1 || p.loop?.maxToolSteps===0 || registry.devicePages) return plan;
    const granted=(name,label)=>{
        const matches=catalog.filter(t=>t.name===name);
        return matches.length===1 && matches[0].write===false &&
            (!label || matches[0].label==='Get '+label) && registry.tools.includes(matches[0]) &&
            p.tools.filter(k=>k===name).length===1;
    };
    const q=query.trim().replace(/\s+/g,' ').replace(/[.?!]$/,'').toLowerCase();
    const short=query.length<=180 && !/[\r\n]/.test(query);
    if (short) {
        // Match a whole abstract type, never an ID value or a compound command.
        const term=q.replace(/^(?:(?:briefly|in simple terms,|please) )?(?:(?:can|could|would) you )?/,'')
            .match(/^(?:what is|how (?:do|would) you define|explain|define|describe|tell me (?:about|the meaning of)|i need a definition of|give (?:me )?a (?:brief )?definition of) (?:an? |the term )?(page|style|theme|(?:edge )?engine) (?:id|identifier)(?: in (?:plain (?:words|language|english)|one (?:sentence|line))| for (?:a beginner|beginners))?$/);
        if (term) {
            const [name,label]=term[1]==='page'?['pages_get','page']:
                term[1].endsWith('engine')?['engine_info','edge engine']:['styles_get','theme'];
            if (granted(name,label)) return {kind:'answer',reason:'catalog-type',topic:name,
                text:'In Frontbase, a unique identifier distinguishes one '+label+' from another in the workspace.'};
            return {kind:'answer',reason:'concept',direct:true};
        }
        // Normalize only an entire explicit read, then require the original
        // parser and catalog to agree. Never execute on similarity alone.
        const normalized=q.replace(/^(?:(?:could|would|can) you )?(?:please )?i (?:would like|want) to see /,'show me ')
            .replace(/^what is ((?:the )?(?:local edge (?:health|status)|(?:health|status) of (?:the )?local edge))$/,'check $1');
        if (q!==normalized || question) {
            const read=parseRead(normalized);
            if (read && ['pages_list','styles_list','list_engines','engine_status','local_date'].includes(read.name)) {
                if (!granted(read.name)) return {kind:'deny',reason:'unavailable-action',text:'This tool is unavailable with the current permissions.'};
                return {kind:'read',reason:'explicit-intent',read:normalized};
            }
        }
    }
    if (question) {
        if (['ask','deny'].includes(plan.kind)) return plan;
        return {kind:'answer',reason:'no-matching-intent',direct:true,newTopic:true,factory:true,shortAnswer:true,useUnits:true,brief:true};
    }
    return plan;
}
