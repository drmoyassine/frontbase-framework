// Factory-profile lab only. Never execute a read directly. Return the normalized
// command to the existing, budgeted, grant-checked read path.
export function decideList(text,tools,registry,parseRead,mode,vote) {
    const p=registry?.profile;
    if (!['parser','confirm'].includes(mode) || !p || registry.devicePages || registry.liveSuffix ||
        !p.systemPrompt || p.systemPrompt!==registry.defaultPrompt || p.skills?.length ||
        p.loop?.toolGuidance || p.loop?.views || (p.loop?.mode??'smart')!=='smart' ||
        p.loop?.maxModelPasses===1 || p.loop?.maxToolSteps===0 ||
        text.length>110 || /[\r\n]/.test(text) || parseRead(text)) return;
    const q=text.trim().toLowerCase().replace(/[ \t]+/g,' ');
    // Accept only complete positive all-of commands. Never pass user-supplied
    // filters, exclusions, extra clauses or unsupported nouns to a list call.
    if (!/\ball of (?:my |our |the )?(?:(?:workspace|site|project) )?(?:pages|themes|styles|(?:edge |compute )?engines)\b/.test(q))return;
    const request=q.replace(/^i (?:want|would like) to see /,'show me ').replace(' all of ',' all ');
    const op=parseRead(request)?.name;
    if (!['pages_list','styles_list','list_engines'].includes(op)) {
        if (!/[,;]\s*(?:please |could |would |can |will |list |pull |i |fetch |display |show |give )/.test(q) && /^(?:please )?(?:do not|don't|never|stop|cancel)\b/.test(q))
            return {kind:'cancel',text:'No lookup was performed.',reason:'negative-request'};
        return {kind:'ask',text:'Which single list should I retrieve, and do you want the entire list?',reason:'unclear-list'};
    }
    const eligible=tools.filter(t=>t.name===op);
    if (eligible.length!==1 || eligible[0].write!==false || !registry.tools.includes(eligible[0]) ||
        p.tools.filter(n=>n===op).length!==1)
        return {kind:'deny',text:'This tool is unavailable with the current permissions.',reason:'unavailable-action'};
    if (mode==='confirm' && (!vote?.can || vote.blocked || vote.clarify || vote.intent!==op))
        return {kind:'ask',reason:'conflicting-intent',text:'Which resource should I list?'};
    return {kind:'read',name:op,read:request,reason:'list-'+mode};
}
