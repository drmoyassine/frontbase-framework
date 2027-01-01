import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { matches, run } from './cloud-concurrency.mjs';

const spec = { title: 'fixture', rounds: 1, width: 6, gapMs: 4050 };
function fixtures() {
    return ['alpha', 'bravo'].map(name => {
        const slug = 'qload' + name;
        return { authorized: true, name, slug, page: name + '-id', email: slug + '@example.com', mark: 'Private QA ' + slug };
    });
}

function fixtureTransport(owners, { stale = false } = {}) {
    // Independent fake persistence. A save response alone cannot prove the next read.
    const drafts = new Map(owners.map(o => [o.page, o.mark]));
    return async (owner, path, body, opts) => {
        const doc = (text = drafts.get(owner.page)) => ({
            id: owner.page, layoutData: { content: [{ props: { text } }] },
        });
        const success = val => ({ status: 200, val, ms: 100 });
        if (path === '/api/pages/' + owner.page + '/layout/') {
            assert.equal(opts.method, 'PUT');
            const mark = body.layoutData.content[0].props.text;
            if (!stale) drafts.set(owner.page, mark);
            return success({ success: true, data: doc(mark) });
        }
        assert.equal(body, undefined);
        if (path === '/api/pages/' + owners.find(o => o !== owner).page + '/') {
            return { status: 404, val: { detail: 'Page not found' }, ms: 75 };
        }
        switch (path) {
            case '/api/auth/me': return success({ user: { email: owner.email, role: 'owner', tenant_slug: owner.slug } });
            case '/api/tenants/me': return success({ tenant: { id: owner.slug, name: owner.name } });
            case '/api/pages/': return success({ data: [doc()] });
            case '/api/pages/' + owner.page + '/': return success({ data: doc() });
            case '/api/projects': return success({ projects: [{ id: 'default', name: owner.name }] });
            case '/api/project/pages-workspace/': return success({ entries: [{ pageId: owner.page }] });
            case '/api/edge-engines/': return success([{ id: 'local-edge', is_system: true }]);
            case '/api/variables/':
            case '/api/sync/datasources/': return success([]);
            default: throw Error('Unexpected path');
        }
    };
}

test('rejects unsafe fixtures and load bounds before any request', async () => {
    let sent = 0;
    const send = () => { sent++; };
    for (const bad of [{ width: 8 }, { rounds: 226 }, { gapMs: 2500 }, { saveEvery: 1 }, { title: '../other' }]) {
        await assert.rejects(run(fixtures(), send, { ...spec, ...bad }), /bounds/);
    }
    const [a, b] = fixtures();
    for (const bad of [a, { ...b, authorized: false }, { ...b, page: '../other' }, { ...b, email: 'not-a-fixture' }, { ...b, mark: '' }]) {
        await assert.rejects(run([a, bad], send, spec), /disposable/);
    }
    assert.equal(sent, 0);
});

test('requires the exact denial and rejects mixed results, hidden peer markers and stale drafts', () => {
    const [a, b] = fixtures();
    assert.equal(matches('denied', { detail: 'Page not found' }, a, b), true);
    assert.equal(matches('denied', { detail: 'Page not found', data: {} }, a, b), false);
    assert.equal(matches('denied', { detail: 'Unknown error' }, a, b), false);
    assert.equal(matches('inventory', { entries: [{ pageId: a.page }, { pageId: b.page }] }, a, b), false);
    assert.equal(matches('tenant', { tenant: { id: a.slug, name: a.name }, meta: { text: b.mark } }, a, b), false);
    assert.equal(matches('tenant', { tenant: { id: a.slug, name: a.name }, meta: { name: b.name } }, a, b), false);
    assert.equal(matches('own', { data: { id: a.page, layoutData: { content: [{ props: { text: 'old' } }] } } }, a, b), false);
});

test('transport failures abort without retries, leaked secrets or a second wave', async () => {
    const owners = fixtures();
    const send = fixtureTransport(owners);
    let calls = 0;
    const result = await run(owners, async (...args) => {
        if (++calls === 1) throw Error('secret');
        if (calls === 3) return undefined;
        if (calls === 2) return { status: 503, ms: 50, val: { detail: 'secret' } };
        return send(...args);
    }, { ...spec, rounds: 10, ignored: 'secret' });
    assert.equal(calls, 6);
    assert.equal(result.summary.reason, 'mismatch');
    assert.equal(result.summary.failed, 3);
    assert.equal(result.summary.passed, false);
    assert.doesNotMatch(JSON.stringify(result), /secret|qload|@example/);
});

test('excessive latency fails even on correct responses', async () => {
    const owners = fixtures();
    const send = fixtureTransport(owners);
    for (const [ms, reason] of [[2600, 'complete'], [8001, 'latency']]) {
        const result = await run(owners, async (...args) => ({ ...await send(...args), ms }), spec);
        assert.equal(result.summary.failed, 0);
        assert.equal(result.summary.passed, false);
        assert.equal(result.summary.reason, reason);
    }
});

async function simulate(t, stale) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const owners = fixtures();
    const result = run(owners, fixtureTransport(owners, { stale }), { ...spec, rounds: 225, saveEvery: 19 });
    for (let i = 1; i < 225; i++) {
        await setImmediate();
        t.mock.timers.tick(spec.gapMs);
    }
    return result;
}

test('entire sustained sequence pairs owners and reads back every draft', async t => {
    const { rows, summary, byKind } = await simulate(t, false);
    assert.equal(summary.requests, 1350);
    assert.equal(summary.writes, 22);
    assert.equal(summary.passed, true);
    assert.equal(Object.keys(byKind).length, 11);
    for (let i = 0; i < rows.length; i += 2) {
        assert.equal(rows[i].owner, 0);
        assert.equal(rows[i + 1].owner, 1);
        assert.equal(rows[i].kind, rows[i + 1].kind);
        if (rows[i].kind === 'save') assert.equal(rows[i + 6].kind, 'own');
    }
});

test('a successful save with stale persisted content stops on immediate readback', async t => {
    const { rows, summary } = await simulate(t, true);
    assert.equal(summary.reason, 'mismatch');
    assert.equal(summary.writes, 2);
    assert.equal(summary.requests, 120);
    assert.equal(rows.filter(r => !r.ok && r.kind === 'own').length, 2);
});
