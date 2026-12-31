// Import only. Operators provision two new disposable owner fixtures, tag requests
// and supply a single-attempt transport with redirects disabled and a 10 s deadline.
// No signup, deployment, credentials, cleanup or default target live in this module.
import timers from 'node:timers/promises';
import { performance } from 'node:perf_hooks';

const routes = {
    identity: '/api/auth/me',
    projects: '/api/projects',
    pages: '/api/pages/',
    inventory: '/api/project/pages-workspace/',
    engines: '/api/edge-engines/',
    variables: '/api/variables/',
    sources: '/api/sync/datasources/',
    tenant: '/api/tenants/me',
};
const cycle = [
    'pages', 'projects', 'identity',
    'inventory', 'own', 'engines',
    'pages', 'tenant', 'denied',
    'sources', 'variables', 'inventory',
];

function summarize(rows) {
    const ms = rows.map(r => r.ms).sort((a, b) => a - b);
    const p = n => ms[Math.ceil(ms.length * n / 100) - 1];
    return {
        requests: rows.length,
        failed: rows.filter(r => !r.ok).length,
        denied: rows.filter(r => r.kind === 'denied' && r.ok).length,
        writes: rows.filter(r => r.kind === 'save' && r.ok).length,
        p50: p(50), p95: p(95), p99: p(99), max: ms.at(-1),
    };
}

export function matches(kind, value, owner, peer) {
    if (!value || typeof value !== 'object') return false;
    const text = JSON.stringify(value);
    if ([peer.slug, peer.name, peer.page, peer.mark].some(s => text.includes(s))) return false;
    const doc = p => p?.id === owner.page && p.layoutData?.content?.[0]?.props?.text === owner.mark;
    const one = items => Array.isArray(items) && items.length === 1;
    switch (kind) {
        case 'identity':
            return value.user?.tenant_slug === owner.slug && value.user.role === 'owner' && value.user.email === owner.email;
        case 'projects':
            return one(value.projects) && value.projects[0]?.id === 'default' && value.projects[0].name === owner.name;
        case 'tenant':
            return value.tenant?.id === owner.slug && value.tenant.name === owner.name;
        case 'pages':
            return one(value.data) && doc(value.data[0]);
        case 'own':
            return doc(value.data);
        case 'inventory':
            return one(value.entries) && value.entries[0]?.pageId === owner.page;
        case 'denied':
            return Object.keys(value).length === 1 && value.detail === 'Page not found';
        case 'engines':
            return one(value) && value[0]?.id === 'local-edge' && value[0].is_system === true;
        case 'sources':
        case 'variables':
            return Array.isArray(value) && value.length === 0;
        case 'save':
            return value.success === true && doc(value.data);
        default:
            return false;
    }
}

function validate(owners, { rounds, width, gapMs, title, saveEvery = 0 }) {
    const fixture = o => o?.authorized === true && typeof o.slug === 'string' && /^qload[a-z0-9]{5,24}$/.test(o.slug)
        && o.email === o.slug + '@example.com' && typeof o.name === 'string' && o.name.length > 0
        && typeof o.page === 'string' && /^[a-zA-Z0-9-]+$/.test(o.page)
        && typeof o.mark === 'string' && (o.mark === 'Private QA ' + o.slug || o.mark?.startsWith('Private QA ' + o.slug + ' '));
    if (owners.length !== 2 || !owners.every(fixture) || ['slug', 'page', 'name'].some(k => owners[0][k] === owners[1][k])) {
        throw Error('Two distinct disposable owners with private markers required');
    }
    if (![2, 4, 6].includes(width) || !Number.isInteger(rounds) || rounds < 1 || rounds > 225 ||
        !Number.isInteger(gapMs) || gapMs < 3000 || gapMs > 15000 || !Number.isInteger(saveEvery) ||
        (saveEvery !== 0 && saveEvery < 10) || typeof title !== 'string' || !/^[a-z0-9-]{1,32}$/.test(title)) {
        throw Error('Invalid bounds');
    }
}

// Never save on the last wave. The first pair of requests after a save
// must see the new draft, even when the normal cycle would skip it.
function operation({ rounds, width, saveEvery }, wave, pair) {
    if (saveEvery && (wave + 1) % saveEvery === 0 && wave < rounds - 1) {
        return ['save', 'identity', 'projects'][pair];
    }
    if (saveEvery && wave > 0 && wave % saveEvery === 0 && pair === 0) return 'own';
    return cycle[(wave * width / 2 + pair) % cycle.length];
}

async function request(owners, send, spec, wave, slot, offset) {
    const index = slot % 2;
    const owner = owners[index];
    const peer = owners[1 - index];
    const kind = operation(spec, wave, Math.floor(slot / 2));
    const page = kind === 'denied' ? peer.page : owner.page;
    const path = routes[kind] ?? '/api/pages/' + page + (kind === 'save' ? '/layout/' : '/');
    const mark = 'Private QA ' + owner.slug + ' ' + spec.title + ' ' + wave;
    const row = { wave, owner: index, kind, offset };
    const start = performance.now();
    let response;
    try {
        response = kind === 'save'
            ? await send(owner, path, { layoutData: { root: {}, content: [{ id: 'qa-header', type: 'Heading', props: { text: mark } }] } }, { method: 'PUT' })
            : await send(owner, path);
    } catch {
        // Keep counting the failure without writing URLs, cookies or error text to the report.
        return { ...row, status: 0, ms: Math.round(performance.now() - start), ok: false };
    }
    if (!Number.isInteger(response?.status) || !Number.isFinite(response.ms) || response.ms < 0) {
        return { ...row, status: 0, ms: Math.round(performance.now() - start), ok: false };
    }
    const { status, ms, val } = response;
    const ok = status === (kind === 'denied' ? 404 : 200)
        && matches(kind, val, kind === 'save' ? { ...owner, mark } : owner, peer);
    if (ok && kind === 'save') owner.mark = mark;
    return { ...row, status, ms, ok };
}

export async function run(owners, send, spec, log = () => {}) {
    validate(owners, spec);
    const { rounds, width, gapMs, title } = spec;
    const started = new Date().toISOString();
    const t0 = performance.now();
    const rows = [];
    let reason = 'complete';
    let overruns = 0;
    for (let i = 0; i < rounds; i++) {
        const start = performance.now();
        const offset = Math.round(start - t0);
        // No retries, overlapping waves or catch-up bursts.
        const wave = await Promise.all(Array.from({ length: width }, (_, k) => request(owners, send, spec, i, k, offset)));
        rows.push(...wave);
        const elapsed = performance.now() - start;
        if (elapsed > gapMs) overruns++;
        if (wave.some(r => !r.ok)) {
            reason = 'mismatch';
            break;
        }
        if (elapsed > 8000 || wave.some(r => r.ms > 8000)) {
            reason = 'latency';
            break;
        }
        if ((i + 1) % 15 === 0) log(title, i + 1, summarize(rows));
        if (i < rounds - 1) await timers.setTimeout(Math.max(0, gapMs - elapsed));
    }
    const total = summarize(rows);
    const kinds = new Set(rows.map(r => r.kind));
    const byKind = Object.fromEntries([...kinds].map(k => [k, summarize(rows.filter(r => r.kind === k))]));
    return {
        spec: { title, rounds, width, gapMs, saveEvery: spec.saveEvery ?? 0 },
        started, byKind, rows,
        summary: {
            ...total, elapsedMs: Math.round(performance.now() - t0), overruns, reason,
            passed: reason === 'complete' && !total.failed && total.p95 <= 2500 && total.p99 <= 5000,
        },
    };
}
