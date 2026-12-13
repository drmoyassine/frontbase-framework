import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createApiApp, migrateUp } from '../dist/index.js';
import { UserStore } from '../dist/db/users.js';
import { TenantStore } from '../dist/db/tenants.js';
import { fullCalls, observedFetch } from './full-calls.mjs';

// Run the real tenant and signed billing assertions. Only successful requests
// count, and any failure of the owning suite must fail this inventory too.
await import('./admin-tenants.mjs');
await import('./cloud-billing.mjs');
await import('./team-invites.mjs');
await import('./cloud-projects.mjs');

const spec = edition => JSON.parse(readFileSync(new URL('../contracts/openapi.' + edition + '.json', import.meta.url))).paths;
const community = spec('community');
const extra = Object.entries(spec('full')).flatMap(([path, item]) =>
    Object.keys(item).filter(method => /^(get|put|post|patch|delete|options|head)$/i.test(method) && !community[path]?.[method])
        .map(method => method.toUpperCase() + ' ' + path));
assert.equal(extra.length, 55);
const db = sqliteRunner(':memory:');
await migrateUp(db);
const now = () => '2026-01-01T00:00:00Z';
await new TenantStore(db).createTenant('atlas', 'Atlas', now());
const app = await createApiApp({
    makeRunner: async () => db, now, cloudMode: true,
    resolvePrincipal: async () => ({ tenant: 'atlas', user: { id: 'master', role: 'master_admin', email: 'master@example.test' } }),
    sessionSecret: 'full-contract-local-only-test-secret', userStoreFor: t => new UserStore(db, t),
    externalFetch: async () => { throw Error('Unexpected external request'); },
});
const call = (method, path, body) => observedFetch(app, new Request('https://probe.test' + path, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}));
const plans = '/api/admin/plans';
const plan = plans + '/atlas-test';
async function request(method, path, status, body) {
    const res = await call(method, path, body);
    assert.equal(res.status, status, method + ' ' + path + ' returned ' + res.status);
    return res.json();
}
const list = async () => (await request('GET', plans, 200)).plans;
const mine = () => request('GET', '/api/tenants/me/plan', 200);
const { limits } = await request('GET', plans + '/limit-registry', 200);
assert.ok(limits.some(limit => limit.key === 'team_members' && limit.kind === 'int'));
assert.equal((await list()).length, 0);
const input = { slug: 'Atlas-test', name: 'Atlas', limits: { team_members: 7 } };
assert.equal((await request('POST', plans, 201, input)).plan.slug, 'atlas-test');
await request('POST', plans, 409, input);
assert.equal((await list())[0].name, 'Atlas');
assert.equal((await mine()).limits.team_members, 7);
await request('PUT', plan, 400, { limits: { invalid: 4 } });
assert.equal((await mine()).limits.team_members, 7);
const update = { name: 'Updated', limits: { team_members: 13 } };
assert.equal((await request('PUT', plan, 200, update)).plan.name, update.name);
assert.equal((await list())[0].name, update.name);
assert.equal((await mine()).limits.team_members, 13);
assert.equal((await request('DELETE', plan, 200)).message, "Plan 'atlas-test' deactivated");
assert.equal((await list()).length, 1);
assert.notEqual((await mine()).plan.slug, 'atlas-test');
assert.equal((await request('DELETE', plan, 200)).message, "Plan 'atlas-test' permanently deleted");
assert.equal((await list()).length, 0);
await request('DELETE', plan, 404);

// Compare exactly by method and path segments. A missing fixture on a real
// route is never interchangeable with an unregistered URL.
const normalized = key => key.replace(/:[\w]+|\{[^}]+\}/g, ':id');
const registered = new Set(app.routes.map(r => normalized(r.method + ' ' + r.path)));
const missing = [];
const supported = [];
for (const key of extra) {
    if (fullCalls.has(normalized(key))) {
        supported.push(key);
        continue;
    }
    assert(!registered.has(normalized(key)), 'Registered handler needs a successful effect test: ' + key);
    const [method, path] = key.split(' ');
    const res = await call(method, path.replace(/\{[^}]+\}/g, 'fixture'), method === 'GET' ? undefined : {});
    const text = await res.text();
    assert.equal(res.status, 404, key + ' returned ' + res.status);
    assert.equal(text, '404 Not Found', key);
    missing.push(key);
}
assert.equal(supported.length, 33, supported.join(', '));
assert.equal(missing.length, 22);
console.log('Full-only requests with successful suite assertions:', supported);
console.log('Unregistered full-only operations with confirmed router 404:', missing);
db.close();
