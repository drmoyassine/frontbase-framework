// No weights or browser required. Follow this check with the real two-tab test.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Wllama } from './index.mjs';

const read = name => readFileSync(new URL(name, import.meta.url));
const bytes = read('wllama.wasm');
const native = new WebAssembly.Module(bytes);
assert.equal(WebAssembly.Module.customSections(native, 'wllama_js').length, 1);
for (const id of ['load_fb1', 'sls2_req']) {
    assert(read('index.mjs').includes(id), 'Unexpected JS bridge');
    assert(bytes.includes(id), 'Unexpected native bridge');
}
const fake = {
    checkModelLoaded() {},
    proxy: { async wllamaAction(action, body) {
        assert.equal(action, 'slot_save');
        assert.equal(body._name, 'sls2_req');
        assert.equal(body.id_slot, 0);
        return { success: true, data: body.shared_prefix_tokens };
    } },
};
const save = Wllama.prototype.saveSlotState.bind(fake);
assert.equal(await save(), 0);
assert.equal(await save(0, 227), 227);
for (const bad of [NaN, -1, 1.5, 4097]) await assert.rejects(save(0, bad), RangeError);
for (const file of ['wllama.wasm', 'index.mjs']) {
    console.log(createHash('sha256').update(read(file)).digest('hex'), file);
}

// Optional post-build check for the console, visitor build and its downloadable archive.
// Rollup can split the bridge out of the public entry when another worker is imported.
function verifySdk(load, label) {
    const main = load('frontagent.js');
    const chunks = [...main.toString().matchAll(/\bfrom\s*["']\.\/(assets\/[\w-]+\.js)["']/g)];
    assert(main.includes('sls2_req') || chunks.some(([,path]) => load(path).includes('sls2_req')), 'Missing bridge in ' + label);
}
if (process.argv.includes('--dist')) {
    const compat = read('../node_modules/@wllama/wllama-compat/wasm/wllama.wasm');
    const entry = /^(?:wllama-.*|wllama)\.wasm$/;
    for (const dir of ['../dist/', '../dist/frontagent/', '../../frontagent/dist/']) {
        const assets = dir + 'assets/';
        const files = readdirSync(new URL(assets, import.meta.url));
        const wasmDir = dir === '../dist/' ? dir + 'frontagent/assets/' : assets;
        const modules = readdirSync(new URL(wasmDir, import.meta.url)).filter(name => entry.test(name));
        assert.equal(modules.length, 2, 'Expected native and compatibility modules in ' + wasmDir);
        for (const expected of [bytes, compat]) {
            assert(modules.some(file => expected.equals(read(wasmDir + file))), 'Stale module in ' + wasmDir);
        }
        if (dir === '../dist/') {
            assert(!files.some(name => entry.test(name)), 'Duplicate workspace wllama module');
            for (const file of modules) assert(files.some(name => name.endsWith('.js') && read(assets + name).includes('frontagent/assets/' + file)), 'Workspace missing shared module reference');
            assert(files.some(name => name.endsWith('.js') && read(assets + name).includes('sls2_req')), 'Missing bridge in ' + dir);
        } else {
            verifySdk(path => read(dir + path), dir);
        }
        console.log('Matched', dir, modules.join(', '));
    }
    const version = JSON.parse(read('../../frontagent/package.json')).version;
    const archive = fileURLToPath(new URL('../dist/frontagent/frontbase-frontagent-' + version + '.tgz', import.meta.url));
    const tar = (...args) => execFileSync('tar', args, { maxBuffer: compat.length * 2 });
    const members = tar('-tf', archive).toString().split(/\r?\n/)
        .filter(name => name.startsWith('package/dist/assets/') && entry.test(name.split('/').pop()));
    assert.equal(members.length, 2);
    const binaries = members.map(file => tar('-xOf', archive, file));
    for (const expected of [bytes, compat]) assert(binaries.some(file => expected.equals(file)), 'Stale module in the downloadable archive');
    verifySdk(path => tar('-xOf', archive, 'package/dist/' + path), archive);
    console.log('Matched browser package', version);
}
