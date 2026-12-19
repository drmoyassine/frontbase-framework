import type { WorkspaceAdvice } from './miniLMRanking';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

type Catalog = WorkspaceAgentProfile['tools'];

export const LFM_TOOL_CUTOFF = 0.45;
const LFM_TOOL_LIMIT = 3;

/** Apply eligibility to raw cosine. The name bonus only orders eligible tools. */
export function selectLfmTools<T extends { name: string }>(advice: WorkspaceAdvice, candidates: T[]): T[] {
    const granted = new Set(candidates.map(tool => tool.name));
    const selected = new Set<string>();
    for (const { name, similarity } of advice.ranking) {
        if (granted.has(name) && similarity >= LFM_TOOL_CUTOFF) selected.add(name);
        if (selected.size === LFM_TOOL_LIMIT) break;
    }
    // Preserve the authorized catalog order for stable prompt prefixes.
    return candidates.filter(tool => selected.has(tool.name));
}

// An empty candidate set avoids a large, irrelevant tool prefill on a
// standalone browser turn. A partial ranking or a connected tool opts out.
const builtIns = new Set(['local_date','list_engines','engine_info','engine_status','pages_list','pages_get',
    'pages_update','styles_list','styles_get','styles_update','styles_create','queryDatasource','triggerWorkflow']);
export function noWorkspaceMatch(advice: WorkspaceAdvice, tools: Catalog) {
    return advice.decision.intent === 'none' && !advice.decision.can && tools.length > 0 &&
        tools.every(tool => builtIns.has(tool.name) && advice.ranking.some(row => row.name === tool.name)) &&
        advice.ranking.every(row => row.similarity < LFM_TOOL_CUTOFF);
}

// Softmax and cosine measure different things. Neither one is a grant or an
// estimate of the probability that a tool will execute successfully.
const knownReads = new Set(['pages_list', 'list_engines', 'styles_list', 'engine_status', 'local_date']);
export function planQwenTurn(advice: WorkspaceAdvice, candidates: Catalog, thinking: boolean, firstTurn: boolean): { tools: Catalog; thinking: boolean; clarify?: boolean } {
    const { decision: vote, ranking } = advice;
    const unchanged = { tools: candidates, thinking };
    // The classifier sees one user turn. Keep history-dependent requests in the
    // original conversation, where a reference like "it" may already be resolved.
    if (vote.clarify) {
        if (firstTurn && vote.ask >= 0.5)
            return { tools: [], thinking: false, clarify: true };
        return unchanged;
    }
    if (vote.blocked) return unchanged;
    const [first, second] = ranking;
    if (!first || vote.complexity !== 0) return unchanged;
    const agreed = vote.can && vote.confidence >= 0.60 && first.name === vote.intent &&
        knownReads.has(first.name) && candidates.some(tool => tool.name === first.name && tool.write === false);
    // Suppress tools only for clear, unsupported first turns with a weak retrieval
    // match. Connected/custom tools can be outside the classifier's vocabulary.
    if (firstTurn && vote.intent === 'none' && !vote.can && vote.confidence >= 0.8 &&
        vote.support <= 0.15 && ranking.every(row => row.similarity < 0.25) &&
        candidates.every(tool => tool.write === false && knownReads.has(tool.name)))
        return { tools: [], thinking: false };
    // Keep semantic search useful for connected tools outside the eight intent
    // labels. A clear retrieval match can narrow the list, but never changes reasoning.
    const distinct = !second || first.score - second.score >= 0.05;
    const customMatch = first.similarity >= 0.4 && !knownReads.has(first.name) &&
        candidates.some(tool => tool.name === first.name && tool.write === false);
    if (!distinct || (!agreed && !customMatch)) return unchanged;
    const names = new Set(ranking.slice(0, 3).map(row => row.name));
    // Preserve the existing order for prefix reuse. Do not enable thinking when
    // the user disabled it, or select a runtime that cannot think.
    return { tools: candidates.filter(tool => names.has(tool.name)), thinking: agreed ? false : thinking };
}
