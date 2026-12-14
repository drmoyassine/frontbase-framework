// This function is serialized into the disposable Playwright page only. All
// permissions remain in the original fixture. The placeholder is never granted.
export function installPolicy(policy) {
    const name = 'no_tool_needed';
    const description = 'Answer directly using general knowledge, conversation, reasoning, arithmetic, writing or explanation. No workspace data or external action is required.';
    const virtual = policy === 'C' || policy === 'E';
    const cutoff = policy === 'B' || policy === 'E';
    const cap = 3;
    window.benchPolicy = {
        policy,
        candidates(entries) {
            return virtual ? [...entries, { name, description }] : entries;
        },
        plan(advice, entries, thinking) {
            const ranking = advice.ranking;
            if (virtual && ranking[0]?.name === name) return { tools: [], thinking };
            // Keep the existing lexical tie-breaking and ordering. The cutoff
            // applies to cosine similarity before the lexical bonus.
            const chosen = ranking.filter(item => item.name !== name && (!cutoff || item.similarity >= 0.45))
                .slice(0, cap).map(item => item.name);
            return { tools: entries.filter(t => chosen.includes(t.name)), thinking };
        },
        // At the same boundary used by wllama, add the D-only terminal function.
        // Do not offer it in the grant-free controls or on the final forced answer.
        addFunction(completion) {
            if (policy !== 'D' || !completion.tools?.length || completion.tool_choice === 'none') return false;
            completion.tools = [...completion.tools, {
                type: 'function',
                function: {
                    name, description,
                    parameters: {
                        type: 'object', properties: { response: { type: 'string' } },
                        required: ['response'], additionalProperties: false,
                    },
                },
            }];
            return true;
        },
        // Forward ordinary text immediately. Once a function starts, hold the
        // remaining deltas until the call name and JSON arguments are complete.
        terminal(pass, emit) {
            const held = [];
            return {
                next(raw) {
                    if (held.length || pass.proposals.length) held.push(raw);
                    else emit(raw);
                },
                finish() {
                    if (!pass.proposals.some(p => p.name === name)) {
                        for (const raw of held) emit(raw);
                        return;
                    }
                    const [call] = pass.proposals;
                    let data;
                    try { data = JSON.parse(call.args); } catch { /* Count invalid completions explicitly. */ }
                    const valid = pass.proposals.length === 1 && typeof data?.response === 'string'
                        && data.response.trim().length > 0 && Object.keys(data).length === 1;
                    pass.terminal = valid ? 'answered' : 'invalid';
                    const chunk = JSON.parse(held[0]);
                    chunk.choices = [{ index: 0, delta: { content: valid ? data.response : '' }, finish_reason: 'stop' }];
                    emit(JSON.stringify(chunk));
                },
            };
        },
    };
}
