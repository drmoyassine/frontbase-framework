import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { classifyEnglish } from './system1Classifier';
import { englishHeadData } from './system1ClassifierWeights';

// Frozen embeddings of synthetic requests from the English system1-en3 evaluation.
// These regression tests do not need an ONNX runtime, network or model download.
function embedding(encoded: string) {
    const data = Buffer.from(encoded, 'base64');
    return Float32Array.from({ length: 384 }, (_, i) => data.readFloatLE(4 * i));
}

const pages = embedding(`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`);
const conditional = embedding(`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`);
const complex = embedding(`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`);

describe('English MiniLM decisions', () => {
    it('uses the measured 456-input English heads', () => {
        const weights = Buffer.from(englishHeadData, 'base64');
        expect(weights.length).toBe(27_420);
        expect(createHash('sha256').update(weights).digest('hex')).toBe(
            'ef5bdc5e4f0fdf816b817d75958a60431189a1848673701020110721166c495d',
        );
    });

    it('replays a simple read and all its scores', () => {
        const original = pages.slice();
        const result = classifyEnglish(pages, 'page count?');
        expect(result).toMatchObject({ intent: 'pages_list', can: true, clarify: false, complexity: 0, blocked: false });
        expect(result.confidence).toBeCloseTo(0.98333113, 6);
        expect(result.support).toBeCloseTo(0.83719924, 6);
        expect(result.ask).toBeCloseTo(0.04851351, 6);
        expect(pages).toEqual(original);
    });

    it('keeps raw support distinct from the resolved decision and its confidence', () => {
        const result = classifyEnglish(conditional, 'Start the Warmup workflow if the Alps engine is healthy.');
        expect(result).toMatchObject({ intent: 'none', blocked: true, can: false, clarify: false, complexity: 1 });
        expect(result.support).toBeCloseTo(0.91304360, 6);
        expect(result.confidence).toBeCloseTo(0.10455790, 6);
    });

    it('recognizes a planning problem independently of support for a single tool', () => {
        const result = classifyEnglish(complex,
            'I need a workflow migration plan that keeps jobs running and avoids sending duplicate emails.');
        expect(result).toMatchObject({ intent: 'none', complexity: 2, can: false, clarify: false, blocked: false });
    });

    // Keep the embedding strongly biased towards pages to isolate the rule overrides.
    it.each(['Do not list pages.', 'Explain how to list pages.', 'List pages and themes.', 'List only draft pages.'])(
        'declines a single immediate action for "%s"', text => {
            expect(classifyEnglish(pages, text)).toMatchObject({ intent: 'none', can: false, blocked: true });
        },
    );

    it.each(['Change the title.', 'Run the workflow.', 'Rename that page.'])(
        'flags missing arguments in "%s"', text => {
            expect(classifyEnglish(pages, text)).toMatchObject({ intent: 'none', can: false, clarify: true, blocked: true });
        },
    );

    it('rejects malformed vectors and out-of-budget requests', () => {
        for (const vector of [new Float32Array(383), new Float32Array(385), new Float32Array(384),
            pages.map(x => x * 2), pages.map(() => NaN), pages.map(() => Infinity)]) {
            expect(() => classifyEnglish(vector, 'List pages.')).toThrow(/embedding/);
        }
        for (const text of ['', '  ', 'a'.repeat(2049)]) {
            expect(() => classifyEnglish(pages, text)).toThrow(/request/);
        }
    });
});
