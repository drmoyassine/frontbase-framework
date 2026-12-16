import type { ToolCandidate } from './miniLM';
import { classifyEnglish, type EnglishDecision } from './system1Classifier';

export type WorkspaceAdvice = {
    ranking: { name: string; similarity: number; score: number }[];
    decision: EnglishDecision;
    queryVector?:Float32Array;
    persisted?: {query:Float32Array; entries:Float32Array[]};
};

const dimensions = 384;

/** One unpadded sequence per inference, so all returned token positions are valid. */
export function pooledEmbedding(hidden: Float32Array, tokens: number): Float32Array {
    if (!tokens || hidden.length !== tokens * dimensions) throw new Error('Unexpected MiniLM shape');
    const sum = new Float32Array(dimensions);
    for (let i = 0; i < hidden.length; i++) sum[i % dimensions] += hidden[i];
    const length = Math.hypot(...sum);
    if (!Number.isFinite(length) || !length) throw new Error('Invalid MiniLM embedding');
    // L2 normalization cancels the mean-pooling divisor.
    return sum.map(value => value / length);
}

const words = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Cache vectors for one visible catalog only. Queries never enter the cache. */
export function createToolRanker(embed: (text: string) => Promise<Float32Array>) {
    let catalog = new Map<string, Float32Array>();
    return async (query: string, tools: ToolCandidate[], stored?:(Float32Array|null)[],
        queryVector?:Float32Array, ephemeral=false): Promise<WorkspaceAdvice> => {
        const vector = queryVector ?? await embed(query);
        const decision = classifyEnglish(vector, query);
        const terms = new Set(words(query));
        const current = new Map<string, Float32Array>();
        const result = [];
        const entries:Float32Array[]=[];
        for (const {name, description, contentOnly} of tools) {
            // Note numbers identify results within a batch. They carry no semantic information.
            const onlyBody = ephemeral && contentOnly;
            const tokens = new Set(onlyBody ? [] : words(name));
            const text = onlyBody ? description : [...tokens].join(' ') + '. ' + description;
            const cached=stored?.[result.length];
            const candidate = (ephemeral ? undefined : catalog.get(text)) ?? (cached?.length===384 && cached.every(Number.isFinite) ? cached : await embed(text));
            if(stored)entries.push(candidate);
            current.set(text, candidate);
            const similarity = candidate.reduce((sum, value, i) => sum + value * vector[i], 0);
            // Prefer a literal tool name in a close semantic match.
            const matches = [...tokens].filter(word => terms.has(word)).length;
            result.push({ name, similarity, score: similarity + 0.1 * Math.min(2, matches) });
        }
        if (!ephemeral) catalog = current;
        return { ranking: result.sort((a, b) => b.score - a.score), decision, queryVector:vector,
            ...(stored && {persisted:{query:vector,entries}}) };
    };
}
