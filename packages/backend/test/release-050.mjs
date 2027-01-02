// Run from the repository root after pnpm -r build. Treat the reference as immutable.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { sqliteRunner } from '@frontbase/edge-infra';
import { renderPage } from '../../edge-core/dist/index.js';
import { migrateLayout } from '../../compiler/dist/manifest/migrate.js';
import { MIGRATIONS, migrateUp, schemaFingerprint } from '../dist/db/migrations.js';

const source = '14df66e7b8eca5ab1de0d5421e1d2082aaac138e';
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const hash = input => createHash('sha256').update(input).digest('hex');
const fixture = 'docs/evidence/release-050-baseline.json';
const probe = read(process.argv[2]);
assert.equal(probe.total, 334);
const observed = new Map(probe.operations.map(o => [o.operation, o]));
assert.equal(observed.size, 334);
const specs = {};
for (const [edition, count] of [['community', 334], ['full', 389]]) {
    const spec = read('packages/backend/contracts/openapi.' + edition + '.json');
    const routes = {};
    for (const [path, methods] of Object.entries(spec.paths)) {
        for (const [method, op] of Object.entries(methods)) {
            if (!op.operationId) continue;
            const key = method.toUpperCase() + ' ' + path;
            const measured = observed.get(key);
            if (edition === 'community') assert.ok(measured, key);
            routes[key] = [op.operationId, hash(JSON.stringify(op))];
        }
    }
    assert.equal(Object.keys(routes).length, count);
    specs[edition] = { schemas: hash(JSON.stringify(spec.components)), routes };
}
assert.ok([...observed.keys()].every(k => Object.hasOwn(specs.full.routes, k)));
const responses = Object.fromEntries([...observed].map(([k, o]) => [k, o.httpStatus ?? null]));
const categories = Object.fromEntries(Object.entries(probe.buckets).filter(([k]) => k !== 'CONFORMS'));

const db = sqliteRunner(':memory:');
const fresh = sqliteRunner(':memory:');
const clock = () => '2026-12-12T00:00:00Z';
await migrateUp(db, clock, MIGRATIONS.slice(0, 3));
for (const tenant of ['left', 'right']) {
    await db.query('INSERT INTO tenants (slug,name,created_at) VALUES (?,?,?)', [tenant, tenant, clock()]);
    await db.query('INSERT INTO users (id,email,password_hash,tenant_slug,created_at) VALUES (?,?,?,?,?)',
        [tenant, 'test@example.test', 'fixture', tenant, clock()]);
    for (const table of ['drafts', 'published_pages']) {
        await db.query('INSERT INTO '+table+' (slug,tenant_slug,layout_data) VALUES (?,?,?)',
            ['home', tenant, JSON.stringify({ tenant, table })]);
    }
}
async function contents() {
    return Promise.all(['SELECT slug,name FROM tenants ORDER BY slug',
        'SELECT id,email,password_hash,role,tenant_slug FROM users ORDER BY id',
        ...['drafts', 'published_pages'].map(t => 'SELECT slug,tenant_slug,layout_data FROM '+t+' ORDER BY tenant_slug')]
        .map(sql => db.query(sql)));
}
const before = await contents();
// Pin the historical fingerprint before applying additive Cloud and offline tables.
// Then independently verify the whole current schema and every default project.
await migrateUp(db, clock, MIGRATIONS.filter(m => m.version <= 31));
const schema = await schemaFingerprint(db);
assert.deepEqual(await contents(), before);
assert.deepEqual(await migrateUp(db, clock), [32,33,34,35]);
assert.deepEqual(await db.query("SELECT tenant_slug,id,name FROM cloud_projects ORDER BY tenant_slug"),
    ['left','right'].map(tenant_slug=>({tenant_slug,id:'default',name:tenant_slug})));
assert.deepEqual(await migrateUp(db, clock), []);
assert.deepEqual(await contents(), before);
await migrateUp(fresh, clock);
const current = await schemaFingerprint(db);
assert.equal(current, await schemaFingerprint(fresh));
const added = new Set(['cloud_projects','cloud_project_members','cloud_project_grants','cloud_tenant_profiles','offline_changes','support_records']);
const supportIndex = 'index:support_inbox:CREATE INDEX support_inbox ON support_records(tenant_slug,kind,owner_key,modified)';
assert.ok(current.split('\n').includes(supportIndex));
const original = current.split('\n').filter(line => {
    if (line===supportIndex) return false;
    const [kind,table] = line.split(':');
    return kind!=='table' || !added.delete(table);
});
assert.equal(added.size,0);
assert.equal(original.join('\n'),schema);

const pages = {};
const corpus = read('golden-corpus/manifest.json');
for (const { name } of corpus.entries) {
    // The two demo layouts now have updated text. Replay their original
    // inputs for the immutable 0.5.0 hashes, independently of current parity.
    const dir = name === 'homee' || name === 'enterprise'
        ? 'packages/backend/test/fixtures/release-050/' : 'golden-corpus/layouts/';
    const { title, records, layout } = read(dir + name + '.json');
    const ts = corpus.context.pinnedTimestamp;
    const context = { page: { id:name, title, url:'/'+name, slug:name, description:'', published:true,
        createdAt:ts, updatedAt:ts, image:'', type:'page', custom:{} },
        user:null, visitor:{}, url:{}, cookies:{}, local:{}, session:{}, system:{}, records, app:corpus.context.app };
    const html = await renderPage(layout, context);
    assert.equal(hash(await renderPage(migrateLayout({version:1,page:{layoutData:layout}}), context)), hash(html), name);
    pages[name] = hash(html);
    if (process.env.RENDER_CAPTURE_DIR) writeFileSync(process.env.RENDER_CAPTURE_DIR+'/'+name+'.html', html);
}
assert.equal(Object.keys(pages).length, 15);
const actual = { source, specs, responses, categories, schema:hash(schema), pages };
if (process.argv.includes('--capture')) {
    assert.equal(execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim(), source);
    writeFileSync(fixture, JSON.stringify(actual, null, 2)+'\n', {flag:'wx'});
} else {
    const reference = read(fixture);
    // Adapt the frozen v0.5.0 schema without rewriting it. A missing prerequisite
    // has no observed HTTP status and is checked separately from actual responses.
    const { PRODUCT_VERIFIED_REFUSAL: exceptions, ...categories050 } = reference.categories;
    reference.categories = {
        ...categories050,
        EXPECTED_REFUSAL: exceptions.filter(row => !row.includes(' — unmeasurable: ')),
        BLOCKED_FIXTURE: exceptions.filter(row => row.includes(' — unmeasurable: ')),
    };
    assert.deepEqual(actual, reference);
}
console.log('0.5.0 baseline: 334 community probes, 389 full contracts, two-tenant upgrade and 15 migrated renders passed');
