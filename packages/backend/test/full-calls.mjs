import assert from 'node:assert/strict';

// Keep the paths actually exercised by the billing and tenant assertions.
// A literal route wins over a parameter (e.g. plans/limit-registry).
export const fullCalls = new Set();
export async function observedFetch(app, req) {
    const res = await app.fetch(req);
    if (!res.ok) return res;

    const path = new URL(req.url).pathname;
    const parts = path.split('/');
    const matches = new Set();
    for (const route of app.routes) {
        if (route.method !== req.method) continue;
        const pattern = route.path.split('/');
        if (pattern.length === parts.length && pattern.every((part, i) =>
            part === parts[i] || (part.startsWith(':') && parts[i]))) {
            matches.add(route.path.replace(/:\w+/g, ':id'));
        }
    }
    if (!matches.has(path)) assert.equal(matches.size, 1, 'Unknown or ambiguous handler for ' + path);
    fullCalls.add(req.method + ' ' + (matches.has(path) ? path : [...matches][0]));
    return res;
}
