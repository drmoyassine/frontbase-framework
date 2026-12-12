// Exact exceptions for the isolated synthetic requests, never general route policy.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const expected = new Map(Object.entries(JSON.parse(readFileSync(
    new URL('./fixtures/community-refusals.json', import.meta.url), 'utf8',
))));
export const blocked = 'GET /api/storage/move-status/{job_id}';
export const blocker = 'needs a cross-bucket move job; POST /api/storage/move-cross refuses 400 (no second provider)';

export function blockedFixture(label, error, dispatched) {
    return label === blocked && !dispatched && error?.message === 'fixture /api/storage/move-cross returned 400';
}

export function expectsRefusal(label) {
    return expected.has(label) || label === blocked;
}

export function matchesRefusal(label, status, body) {
    const rule = expected.get(label);
    if (!rule || status !== rule[0] || status < 400 || status >= 500) return false;
    let detail = body?.detail;
    if (label === 'POST /api/auth/accept-invite' && Array.isArray(detail)) {
        // Never copy submitted input into expectations or diagnostic output.
        detail = detail.map(item => {
            if (!item || typeof item !== 'object') return null;
            const { input, ...issue } = item;
            return issue;
        });
    }
    return isDeepStrictEqual(detail, rule[1]);
}

export function checkExpectations(labels) {
    const seen = new Set(labels);
    for (const [label, [status, detail]] of expected) {
        if (!seen.has(label) || ![400, 404, 422].includes(status) || !detail) {
            throw Error('Invalid or obsolete refusal expectation for ' + label);
        }
    }
    if (!seen.has(blocked) || expected.has(blocked)) throw Error('Invalid blocked fixture');
}
