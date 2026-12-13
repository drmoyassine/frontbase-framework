import type { WorkspaceAdvice } from './miniLMRanking';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

type Catalog = WorkspaceAgentProfile['tools'];

// Softmax and cosine measure different things. Neither one is a grant or an
// estimate of the probability that a tool will execute successfully.
const knownReads = new Set(['pages_list', 'list_engines', 'styles_list', 'engine_status', 'local_date']);
export function planWorkspaceTurn(advice: WorkspaceAdvice, candidates: Catalog, thinking: boolean, firstTurn: boolean): { tools: Catalog; thinking: boolean; clarify?: boolean } {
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
