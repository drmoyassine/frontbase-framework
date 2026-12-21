import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { sdkHandoff } from '../sdk-handoff.mjs';

test('only a matching standalone SDK can supply the Console build', t => {
    const viteKeys = Object.entries(process.env).filter(([name]) => name.startsWith('VITE_'));
    for (const [name] of viteKeys) delete process.env[name];
    t.after(() => Object.assign(process.env, Object.fromEntries(viteKeys)));
    const workspace = mkdtempSync(join(tmpdir(), 'frontagent-test-'));
    t.after(() => rmSync(workspace, { recursive: true, force: true }));
    const root = join(workspace, 'packages/frontagent');
    const put = (file, value) => {
        const path = join(root, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, value);
    };
    const inputs = [
        'build.mjs', 'sdk-handoff.mjs', 'package.json', 'visitor.html', 'src/index.ts', 'THIRD-PARTY-NOTICES.txt',
        '../console/package.json', '../console/src/worker.ts', '../console/wllama/wllama.wasm',
        '../console/tsconfig.json', '../agent/package.json', '../agent/dist/models.js',
        '../../pnpm-lock.yaml', '../../tsconfig.base.json',
    ];
    for (const file of inputs) put(file, 'source');
    put('dist/assets/model.wasm', 'bytes');
    put('dist/frontagent.js', 'bundle');
    const read = () => sdkHandoff(root)?.read();
    assert.equal(read(), undefined);
    sdkHandoff(root).record();
    const original = read();
    assert.equal(original.size, 2);
    for (const file of [...inputs, 'dist/frontagent.js']) {
        put(file, 'edited');
        assert.equal(read(), undefined, file);
        put(file, file.startsWith('dist/') ? 'bundle' : 'source');
    }
    assert.deepEqual(read(), original);
    put('dist/unexpected.js', 'extra');
    assert.equal(read(), undefined);
    rmSync(join(root, 'dist/unexpected.js'));
    rmSync(join(root, 'dist/assets/model.wasm'));
    assert.equal(read(), undefined);
    assert.equal(original.get('./assets/model.wasm').toString(), 'bytes');
    put('dist/assets/model.wasm', 'bytes');
    put('.env.production', 'VITE_CUSTOM=true');
    assert.equal(sdkHandoff(root), undefined);
});
