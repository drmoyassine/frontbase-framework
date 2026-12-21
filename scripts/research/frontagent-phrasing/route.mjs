// Lab only. Match one explicit display request. The existing list policy
// validates the factory profile, catalog, read type, grants and optional vote.
export function route(previous,text,tools,registry,parse,mode,vote) {
    const decide=q=>previous(q,tools,registry,parse,mode,vote);
    const prior=decide(text.replace(/’/g,"'"));
    if (prior && prior.reason!=='unclear-list') return prior;
    if (text.length>110 || /[^\t\x20-\x7e’]/.test(text) || parse(text)) return prior;
    const normalized=text.trim().toLowerCase().replace(/’/g,"'").replace(/[ \t]+/g,' ')
        .replace(/[.!?]$/,'').replace(/,? please$/,'');
    // A different word order can specify the same complete set. Keep the
    // original scope and resource. Never strip exclusions or sibling clauses.
    const q=normalized.replace(/\b(?:a|the) (?:full|complete) (?:list|listing|inventory) of /,'all of ');
    const fullInventory=q!==normalized;
    const fallback=prior??(normalized===q?undefined:decide(q));
    if (fallback?.reason!=='unclear-list') return fallback;
    const parts=/^(.+?) (all of (?:(?:our|my|the) )?(?:(?:project|site|workspace) )?(?:pages|styles|themes|(?:edge |compute )?engines))$/.exec(q);
    if(!parts)return fallback;
    const lead=parts[1].replace(/^(?:hi|hello|hey|thanks), /,'')
        .replace(/^(?:please|kindly),? /,'')
        .replace(/^((?:could|would|can|will|may) (?:you|we|i)) (?:please|kindly) /,'$1 ')
        .replace(/^(i|we)'d /,'$1 would ');
    const verb=lead.replace(/^(?:can|could|would|will) you /,'');
    // Only the speaker can be the beneficiary. Consume it in the opening
    // before the object, never in a tail that might specify an owner/filter.
    const forSpeaker=/ for (?:me|us)$/;
    const action=/^(?:bring up|pull up|retrieve|display|fetch|find|list|(?:show|give|get|bring)(?: me| us)?)$/.test(verb.replace(forSpeaker,''));
    // Keep bare "is it possible" capability questions out of the read path.
    const desire=/^(?:(?:i|we) (?:need|want|would like|would love) to|let (?:me|us)|(?:could|can|may) (?:i|we)|(?:would|could) it be possible to) (?:see|view|review|get|have|look at|take a look at)$/.test(lead);
    const courtesy=/^(?:would|do) you mind (?:showing|listing|displaying|fetching|giving|retrieving|pulling up|bringing up|getting)(?: me| us)?$/.test(lead.replace(forSpeaker,''));
    const singular=fullInventory && /^(?:i|we) (?:would (?:like|appreciate|love)|need|want)$/.test(lead);
    const listing=/^(?:i|we) (?:would (?:like|appreciate)|need|want) (?:a|the) list of$/.test(lead);
    if (!action&&!desire&&!courtesy&&!listing&&!singular)return fallback;
    return decide('List '+parts[2]);
}
