// Exercise the same browser adapter and mapper that PropertiesPanel uses.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { globalRegistry, registerComponents } from '../dist/registry/index.js';

const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../../console/src/lib/builder/registryDescriptor.ts', import.meta.url))],
    bundle: true, write: false, platform: 'browser', format: 'esm',
    define: { 'import.meta.env.BASE_URL': '"/"', 'process.env.NODE_ENV': '"production"' },
});
const panel = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
await registerComponents();
const registry = panel.reshapeRegistryDescriptor(globalRegistry.exportForAgent());
const fields = (component) => Object.fromEntries(panel.mapComponentPropsToFields(component).map(f => [f.name, f]));
const heading = fields(registry.components.Heading);
assert.equal(heading.text.type, 'text');
assert.equal(heading.level.type, 'select');
assert.deepEqual(heading.level.options.map(o => o.value), ['1','2','3','4','5','6']);
const demo = panel.reshapeRegistryDescriptor([{ type: 'Demo', props: [
    { name: 'title', type: 'text', label: 'Title' },
    { name: 'count', type: 'number', default: 0 },
    { name: 'published', type: 'boolean', default: false },
    { name: 'theme', type: 'select', default: 'light', options: ['light','dark'].map(value => ({ label: value, value })) },
    { name: 'items', type: 'array' },
    { name: 'hidden', type: 'text', hidden: true },
    { name: 'padding', type: 'number', styleTarget: 'stylesData' },
] }]);
const byName = fields(demo.components.Demo);
// Arrays need a bespoke editor. CSS belongs to Styling.
assert.deepEqual(Object.keys(byName), ['title','count','published','theme']);
assert.equal(byName.title.label, 'Title');
assert.equal(byName.count.type, 'number');
assert.equal(byName.count.defaultValue, 0);
assert.equal(byName.published.type, 'boolean');
assert.equal(byName.published.defaultValue, false);
assert.equal(byName.theme.type, 'select');
assert.equal(byName.theme.options.length, 2);
assert.equal(byName.theme.defaultValue, 'light');

// In CI a changed registry must produce the very same controls for all three paths.
const { builtins } = await import('../dist/registry/builtins.js');
const { createBuilderEngine } = await import('../dist/BuilderEngine.js');
const { panelValues } = await import('../dist/registry/descriptor.js');
let embedded;
const app = createBuilderEngine({
    loadPage: async id => ({ id, layout: { content: [], root: {} } }),
    savePage: async () => { throw new Error('Unexpected save'); },
    builderTemplate: (_id, _html, json) => { embedded = JSON.parse(json); return 'ok'; },
});
const wire = await (await app.request('/api/registry')).json();
assert.ok(Array.isArray(wire) && wire.length >= 44 && wire.every(c => 'allowChildren' in c));
assert.equal((await app.request('/edit/test')).status, 200);
assert.deepEqual(embedded, builtins);
const online = panel.reshapeRegistryDescriptor(wire);
assert.deepEqual(JSON.parse(JSON.stringify(online)), builtins);
// Property panels enumerate components in authored order. Object equality ignores key order.
assert.deepEqual(Object.keys(builtins.components), Object.keys(online.components));
assert.deepEqual(Object.keys(embedded.components), Object.keys(online.components));
for (const [type, definition] of Object.entries(builtins.components)) {
    assert.deepEqual(fields(panel.getDescriptorComponent(type)), fields(online.components[type]), type);
    assert.deepEqual(fields(definition), fields(online.components[type]), type);
}
const old = Object.freeze({ inputType: 'email' });
assert.equal(panelValues('Input', old).type, 'email');
assert.equal(panelValues('Input', { ...old, type: 'password' }).type, 'password');
assert.equal(panelValues('Heading', { level: 'h3' }).level, '3');
assert.equal(fields(builtins.components.Input).type.type, 'select');
assert.ok(fields(builtins.components.Avatar).name && fields(builtins.components.Avatar).fallback);
const render = (type, props) => globalRegistry.renderComponent(type, props);
assert.match(render('Input', old), / type="email"/);
assert.match(render('Input', { ...old, type: 'number' }), / type="number"/);
assert.match(render('Input', { inputType: 'file' }), / type="text"/);
assert.match(render('Avatar', { fallback: '<AB>' }), /&lt;AB&gt;/);
assert.match(render('Avatar', { name: 'Ada Builder', fallback: 'old' }), />\s*AB\s*<\/div>/);
assert.match(render('Heading', { level: 'h3', text: 'Hello' }), /<h3\b/);
// Exercise the embedded vanilla panel too, with the actual JSON bootstrap.
const { JSDOM } = await import('jsdom');
const { PropertyPanel } = await import('../dist/editing/PropertyPanel.js');
const dom = new JSDOM('<main></main>');
globalThis.document = dom.window.document;
const editor = new PropertyPanel(embedded);
try {
    const container = document.querySelector('main');
    editor.attach({ container, onPropertyChange() { throw new Error('Reading a draft must not edit it'); } });
    editor.renderPropertyPanel('input', 'Input', old);
    assert.equal(container.querySelector('[data-prop-input="type"]').value, 'email');
    editor.updateValues({ inputType: 'password' });
    assert.equal(container.querySelector('[data-prop-input="type"]').value, 'password');
    editor.renderPropertyPanel('heading', 'Heading', { level: 'h3' });
    assert.equal(container.querySelector('[data-prop-input="level"]').value, '3');
} finally {
    editor.destroy();
    dom.window.close();
    delete globalThis.document;
}
console.log('panel: PASS', wire.length, 'types');
