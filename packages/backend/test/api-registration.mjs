import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import {
    createApiApp, communityOps, communitySpec, communityTag, SIGNUP_RESERVED_SLUGS,
    createCompatApp, productOps, productSpec, PRODUCT_RESERVED_SLUGS,
    implementedOps, migrateUp, RESERVED_SLUGS, slugValid,
} from '../dist/index.js';

assert.equal(createApiApp, createCompatApp);
assert.equal(communityOps, productOps);
assert.equal(communitySpec, productSpec);
assert.equal(SIGNUP_RESERVED_SLUGS, PRODUCT_RESERVED_SLUGS);
assert.equal(communitySpec().info.title, 'Frontbase API');
assert.equal(communityOps().length, 334);

// Compare the entire embedded contract, accounting only for the three
// known optional sort fields absent from the deployed 0.5 specification.
// Never edit the cached runtime object or the checked-in reference.
const source = JSON.parse(readFileSync(new URL('../contracts/openapi.community.json', import.meta.url), 'utf8'));
const embedded = communitySpec();
for (const name of ['DatasourceViewCreate', 'DatasourceViewResponse', 'DatasourceViewUpdate']) {
    if (!Object.hasOwn(embedded.components.schemas[name].properties, 'default_sort')) {
        delete source.components.schemas[name].properties.default_sort;
    }
}
assert.deepEqual(embedded, source);
assert.equal(communityTag('GET', '/'), communitySpec().paths['/'].get.tags[0]);
assert.deepEqual([...SIGNUP_RESERVED_SLUGS], [
    'app', 'api', 'www', 'admin', 'auth', 'login', 'signup', 'dashboard', 'test',
    'demo', 'staging', 'dev', 'mail', 'smtp', 'ftp', 'ns1', 'ns2', 'cdn', 'static',
    'assets', 'docs', 'help', 'support', 'status', 'blog', 'community', 'account',
    'billing', 'payments', 'checkout', 'webhook',
]);
assert.equal(RESERVED_SLUGS.size, 35);
for (const slug of RESERVED_SLUGS) assert.equal(slugValid(slug), false, slug);

const runner = sqliteRunner(':memory:');
await migrateUp(runner);
for (const [options, standalone] of [
    [{}, false], [{includeApiRoot:true}, true], [{includeProductRoot:true}, true],
    [{includeApiRoot:false, includeProductRoot:true}, false],
    [{includeApiRoot:true, includeProductRoot:false}, true],
]) {
    const app = await createApiApp({
        makeRunner: async () => runner,
        resolvePrincipal: async () => ({user:null, tenant:undefined}),
        ...options,
    });
    assert.equal(implementedOps(app).has('GET /'), standalone);
    const health = await app.request('/health');
    assert.equal(health.status, 200);
    const pages = await app.request('/api/pages/');
    assert.equal(pages.status, 401);
    if (standalone) {
        const res = await app.request('/');
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), {message:'Frontbase API is running', test_mode:true});
    }
}
console.log('Public API aliases, 334 operations, 35 reserved names and root negotiation passed.');
