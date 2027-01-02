import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { backendOutputFilter, stageBackendDist } from '../../packages/frontbase/backend-outputs.mjs';
import { audit, declarations, references } from './dependencies.mjs';
import { targets, compare } from './package-sizes.mjs';

const empty = { indirect: [], splits: {} };
const row = { dir: 'packages/a', name: 'lib', imported: true, version: '1.0.0' };
const other = { ...row, dir: 'examples/b' };
const allowed = { ...empty, splits: { lib: { reason: 'Test tooling', versions: {
    '1.0.0': [row.dir], '2.0.0': [other.dir],
} } } };

test('collect package imports and subpaths while ignoring comments', () => {
    assert.deepEqual(references("import type {X} from '@test/core/x'; export * from 'pkg/y'; require('sdk'); import('parser'); // import 'unused'"),
        ['@test/core', 'pkg', 'sdk', 'parser']);
});

test('reject duplicate declarations, allow a peer with a dev copy', () => {
    const pkg = { name: 'pkg', devDependencies: { lib: '1' } };
    assert.throws(() => declarations({ ...pkg, dependencies: { lib: '1' } }), /repeats/);
    assert.deepEqual(declarations({ ...pkg, peerDependencies: { lib: '^1' } }), ['lib']);
});

test('report new, extended, changed and stale version splits', () => {
    const split = [row, { ...other, version: '2.0.0' }];
    assert.deepEqual(audit([row, other], empty), []);
    assert.equal(audit(split, empty).length, 1);
    assert.deepEqual(audit(split, allowed), []);
    assert.equal(audit([...split, { ...row, dir: '.' }], allowed).length, 1);
    assert.equal(audit([row, { ...other, version: '3.0.0' }], allowed).length, 1);
    assert.equal(audit([row, other], allowed).length, 1);
});

test('indirect uses require scoped justification and expire when used or removed', () => {
    const policy = { ...empty, indirect: [{ dir: row.dir, names: ['lib'], reason: 'CSS plugin' }] };
    const candidate = { ...row, imported: false };
    assert.equal(audit([candidate], empty).length, 1);
    assert.deepEqual(audit([candidate], policy), []);
    assert.equal(audit([candidate, { ...other, imported: false }], policy).length, 1);
    assert.equal(audit([row], policy).length, 1);
    assert.equal(audit([], policy).length, 1);
});

test('release command must enumerate each staged package exactly once', () => {
    const script = 'npm pack ./dist ./dist/standalone/backend';
    assert.equal(targets(script, ['backend']).length, 2);
    assert.throws(() => targets(script, ['backend','agent']));
    assert.throws(() => targets(script + ' ./dist', ['backend']));
    assert.throws(() => targets(script, ['../backend']));
});

const ref = { pkg: { packed: 100000, unpacked: 200000 } };
const entry = { name: 'pkg', size: 103000, unpackedSize: 206000 };
test('independent limits for download and extraction, including small archives', () => {
    assert.deepEqual(compare([entry], ref).errors, []);
    assert.match(compare([{ ...entry, size: 103001 }], ref).errors[0], /packed exceeds/);
    assert.match(compare([{ ...entry, unpackedSize: 206001 }], ref).errors[0], /unpacked exceeds/);
    const small = { pkg: { packed: 50, unpacked: 150 } };
    assert.deepEqual(compare([{ name: 'pkg', size: 1074, unpackedSize: 4246 }], small).errors, []);
});

test('both public console archives exclude the platform admin even within budget', () => {
    for (const root of ['app/console-dist/', 'console-dist/']) {
        const check = path => compare([{ ...entry, files: [{ path: root + path }] }], ref).errors;
        assert.deepEqual(check('frontbase-admin/index.html'), []);
        assert.match(check('admin/assets/chunk.js')[0], /Cloud admin console/);
    }
});

test('missing, renamed, duplicate and malformed archive results fail', () => {
    assert.ok(compare([], ref).errors.length);
    assert.ok(compare([{ ...entry, name: 'new' }], ref).errors.length);
    assert.ok(compare([entry, entry], ref).errors.length);
    assert.throws(() => compare([{ ...entry, size: undefined }], ref));
});

test('stage the current backend, excluding deleted sources and rejecting partial builds', t => {
    const root = mkdtempSync(join(tmpdir(), 'frontbase-output-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const put = name => {
        const file = join(root, name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, '');
    };
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { rootDir: 'src', outDir: 'dist', declaration: true, sourceMap: true },
        include: ['src'],
    }));
    put('src/api/current.ts');
    for (const name of ['api/current', 'api/retired', 'compat/old']) {
        for (const ext of ['.js', '.js.map', '.d.ts']) put('dist/' + name + ext);
    }
    const filter = backendOutputFilter(root);
    for (const path of ['dist', 'dist/api', 'dist/api/current.js', 'dist/api/current.js.map', 'dist/api/current.d.ts']) {
        assert.equal(filter(join(root, path)), true, path);
    }
    for (const path of ['dist/api/retired.js', 'dist/api/retired.js.map', 'dist/api/retired.d.ts', 'dist/compat']) {
        assert.equal(filter(join(root, path)), false, path);
    }
    for (const name of ['community-spec', 'zod.gen']) {
        put('src/api/' + name + '.ts');
        put('dist/api/' + name + '.d.ts');
        put('dist/api/' + name + '.js.map');
        writeFileSync(join(root, 'dist/api/' + name + '.js'), 'export {};\n//# sourceMappingURL=' + name + '.js.map');
    }
    const staged = join(root, 'staged');
    stageBackendDist(root, staged);
    assert.ok(existsSync(join(staged, 'api/current.js.map')));
    for (const name of ['community-spec', 'zod.gen']) {
        assert.ok(existsSync(join(root, 'dist/api/' + name + '.js.map')));
        assert.ok(!existsSync(join(staged, 'api/' + name + '.js.map')));
        assert.ok(existsSync(join(staged, 'api/' + name + '.d.ts')));
        assert.equal(readFileSync(join(staged, 'api/' + name + '.js'), 'utf8'), 'export {};\n');
    }
    put('src/api/new.ts');
    assert.throws(() => backendOutputFilter(root), /Expected backend build output/);
});
