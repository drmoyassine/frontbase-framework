import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Observe the built entry points in a fresh process before loading any authoring helpers.
const loaded = new Set();
const directoryUrl = new URL('../dist/directory/', import.meta.url).href;
const hooks = registerHooks({
    load(url, context, nextLoad) {
        if (url.startsWith(directoryUrl)) loaded.add(url.slice(directoryUrl.length));
        return nextLoad(url, context);
    },
});
let contract, starter;
try {
    contract = await import('@frontbase/edge-core/directory/contract');
    for (const name of ['bindings', 'publication-list', 'publication']) {
        assert.ok(!loaded.has(name + '.js'), 'Validation pulled in ' + name);
    }
    await import('@frontbase/edge-core/directory/publication');
    for (const name of ['configuration', 'starter', 'landing', 'standard-repeater', 'booking-list-controls']) {
        assert.ok(!loaded.has(name + '.js'), 'Publication or validation pulled in ' + name);
    }
    starter = await import('../dist/directory/starter.js');
    assert.ok(!loaded.has('configuration.js') && !loaded.has('standard-repeater.js'));
} finally {
    hooks.deregister();
}

const directory = await import('@frontbase/edge-core/directory/configuration');
for (const [key, value] of Object.entries(contract)) assert.equal(directory[key], value, key);
const lists = await import('../dist/directory/publication-list.js');
assert.equal(directory.publicationListSourceSchema, lists.publicationListSourceSchema);
assert.equal(directory.standardPublicationQueries, lists.standardPublicationQueries);

const draft = directory.emptyDirectoryConfiguration();
const legacy = { schemaVersion: 1, revision: 7, configuration: draft };
assert.deepEqual(directory.directoryConfigurationIssues(draft), []);
assert.ok(directory.directoryConfigurationReadiness(draft).includes('site.name'));
assert.throws(() => directory.requireDirectorySourceConfiguration(draft), /directory_configuration_incomplete/);
assert.deepEqual(directory.readSourceConfiguration(legacy), legacy);
const config = structuredClone(draft);
Object.assign(config.site, { name: 'Example', origin: 'https://example.org' });
config.datasourceId = 'example';
for (const role of ['institution', 'program', 'city']) {
    const collection = config.collections[role];
    collection.table = role;
    Object.assign(collection.fields, { id: 'id', title: 'name', originalPath: 'path', institutionId: 'institution_id', cityId: 'city_id' });
    collection.scope = { field: 'country', value: 22 };
}
const stored = directory.encodeSourceConfiguration(config, 8);
assert.deepEqual(directory.readSourceConfiguration(stored), { ...legacy, revision: 8, configuration: config });
assert.deepEqual(directory.directoryConfigurationReadiness(config), []);
const immutable = directory.immutableDirectoryConfiguration(config);
assert.ok(Object.isFrozen(immutable.collections.program.fields));
assert.equal(directory.requireDirectorySourceConfiguration(immutable).configuration, immutable);
assert.throws(() => directory.readSourceConfiguration({ ...stored, extra: true }));
assert.throws(() => directory.readSourceConfiguration({ ...stored, sourceBindings: { ...stored.sourceBindings, bindings: {} } }));
assert.deepEqual(directory.directoryConfigurationIssues({ ...config, routes: { ...config.routes, directory: '//external.example/' } }), ['routes.directory']);

const layout = {
    root: { siteConfiguration: { version: 1, role: 'directory' } },
    content: ['institution', 'program'].map(role => ({
        type: 'Repeater', id: role,
        props: { directoryQuery: { version: 1, queryId: 'directory.' + role + '.list', params: { limit: 12 } } },
        children: [{ type: 'Heading', id: role + '-title', props: { recordBindings: { text: 'title' } } }],
    })),
};
const original = structuredClone(layout);
const hash = 'a'.repeat(64);
const fresh = directory.createVersionedExploreDraft(layout, config.browsing);
const migrated = directory.migrateExploreRepeater(layout, hash, config);
assert.deepEqual(layout, original);
assert.deepEqual(directory.standardPublicationQueries(fresh), []);
assert.deepEqual(directory.standardPublicationQueries(migrated), ['directory.institution.list', 'directory.program.list']);
assert.equal(migrated.content[1].children[0].props.text, '{{ record.title }}');
assert.throws(() => directory.migrateExploreRepeater(layout, 'bad', config));
assert.throws(() => directory.migrateExploreRepeater(migrated, hash, config), /exactly two/);
const nested = { ...layout, content: [{ id: 'wrapper', type: 'Container', children: layout.content }] };
const nestedMigration = directory.migrateExploreRepeater(nested, hash, config);
assert.deepEqual(directory.standardPublicationQueries(nestedMigration), ['directory.institution.list', 'directory.program.list']);
assert.equal(nestedMigration.content[1].children[0].versions[0].overrides.props.binding.source.hash, hash);
const invalid = structuredClone(migrated);
invalid.content[1].versions[0].overrides.props.binding.tableName = 'unknown';
assert.throws(() => directory.standardPublicationQueries(invalid), /invalid_snapshot_binding/);
const template = starter.addDirectoryTemplate({ layoutData: { root: layout.root, content: [] } }, layout.content[0].props.directoryQuery);
assert.equal(template.content.at(-1).props.directoryQuery.queryId, 'directory.institution.list');
console.log('Directory import boundaries, source contracts, starters and Explore migration passed');
