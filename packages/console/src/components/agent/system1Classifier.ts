import { englishHeadData } from './system1ClassifierWeights.ts';
import { describeRequest, resolveIntent } from './system1ClassifierRules.ts';

const intents = ['local_date', 'pages_list', 'styles_list', 'list_engines', 'engine_status', 'pages_update', 'triggerWorkflow', 'none'] as const;
const embeddingSize = 384;
const width = embeddingSize + 72;
const sizes = [intents.length, 2, 2, 3] as const;
const parameterCount = sizes.reduce<number>((sum, n) => sum + n * (width + 1), 0);

export type EnglishDecision = {
    intent: string;
    /** Uncalibrated model score of the returned intent, including after a rule override. */
    confidence: number;
    /** Raw positive scores for a single supported action and a need for clarification. */
    support: number;
    ask: number;
    /** Rule-adjusted advice. None of these fields grants access to a tool. */
    can: boolean;
    clarify: boolean;
    complexity: 0 | 1 | 2;
    blocked: boolean;
};

let parameters: Float32Array | undefined;

function decodeParameters(): Float32Array {
    const binary = atob(englishHeadData);
    if (binary.length !== parameterCount * 4) throw new Error('Invalid English classifier dimensions');
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    const source = new DataView(bytes.buffer);
    const values = new Float32Array(parameterCount);
    for (let i = 0; i < values.length; i++) values[i] = source.getFloat32(i * 4, true);
    if (!values.every(Number.isFinite)) throw new Error('Invalid English classifier parameters');
    return values;
}

function predict(input: number[]) {
    if (input.length !== width || !input.every(Number.isFinite)) throw new Error('Invalid English features');
    const weights = parameters ??= decodeParameters();
    let offset = 0;
    return sizes.map(size => {
        const logits: number[] = [];
        const bias = offset + width * size;
        for (let i = 0; i < size; i++) {
            let score = 0;
            for (let j = 0; j < width; j++) score += input[j] * weights[offset++];
            logits.push(score + weights[bias + i]);
        }
        offset += size;
        const peak = Math.max(...logits);
        const exps = logits.map(value => Math.exp(value - peak));
        const sum = exps.reduce((a, b) => a + b, 0);
        return { index: logits.indexOf(peak), scores: exps.map(value => value / sum) };
    });
}

/**
 * Advisory English classification over the same normalized embedding used by retrieval.
 * No prompt or embedding is cached. Exact reads are handled separately by the host.
 */
export function classifyEnglish(vector: Float32Array, text: string): EnglishDecision {
    if (!(vector instanceof Float32Array) || vector.length !== embeddingSize ||
        !vector.every(Number.isFinite) || Math.abs(Math.hypot(...vector) - 1) > 0.001)
        throw new Error('Expected a normalized 384-dimensional MiniLM embedding');
    if (typeof text !== 'string' || !text.trim() || text.length > 2048)
        throw new Error('Invalid English request');

    const features = describeRequest(text);
    const [intent, can, clarify, level] = predict([...vector, ...features.values]);
    const support = can.scores[1];
    const ask = clarify.scores[1];
    const resolved = resolveIntent(text, features, intents[intent.index], support, ask, level.index);
    const index = intents.findIndex(name => name === resolved.intent);
    if (index === -1) throw new Error('Invalid English intent');
    return { ...resolved, support, ask, confidence: intent.scores[index] };
}
