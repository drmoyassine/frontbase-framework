// Experiment only. Expand the request opening, never the source, authorization
// policy or call arguments. The injected function uses no case labels.
export function route(previous, text, tools, registry, parse, mode, vote) {
    const prior = previous(text, tools, registry, parse, mode, vote);
    if (prior?.reason !== 'unclear-list' || /[^\t\x20-\x7e’]/.test(text)) return prior;
    const q = text.trim().toLowerCase().replace(/’/g,"'").replace(/[ \t]+/g,' ')
        .replace(/[.!?]$/,'').replace(/,? please$/,'');
    // No extra clauses, identifiers, filters, foreign scopes or actions.
    const parts = /^(.+?) (all of (?:(?:our|my|the) )?(?:(?:project|site|workspace) )?(?:pages|styles|themes|(?:edge |compute )?engines))$/.exec(q);
    if (!parts) return prior;
    const opening = parts[1].replace(/^(?:please |(?:can|could|would|will) you (?:please )?)/,'');
    const request = /^(?:bring up|get me|pull up|give me|show me|fetch|list|display)$/.test(opening);
    const self = /^(?:(?:could|can|may) i|i (?:want|need|would like) to) (?:see|view)$/.test(opening);
    const polite = /^(?:would you )?mind (?:showing|displaying|listing)$/.test(parts[1]);
    if (!request && !self && !polite) return prior;
    return previous('List '+parts[2], tools, registry, parse, mode, vote);
}
