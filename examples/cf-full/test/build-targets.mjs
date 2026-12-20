// Run after the full build, in a disposable checkout. Exercise actual esbuild writes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildTarget } from '../../../scripts/build-target.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
assert.equal(buildTarget([]), 'all');
assert.equal(buildTarget(['--target=all']), 'all');
assert.equal(buildTarget(['--refresh-console', '--target=cloudflare']), 'cloudflare');
for (const args of [['--target'], ['--target', 'other'], ['--target=vercel', '--target', 'docker'], ['--targt']]) {
    assert.throws(() => buildTarget(args));
}

const outputs = {
    docker: ['dist/node.mjs'],
    cloudflare: ['dist/worker.mjs', 'dist/pg-worker.mjs'],
    vercel: ['dist/vercel.mjs', 'dist/state-db.mjs'],
    deno: ['dist/deno.mjs', 'dist/state-db.mjs', 'deno-dist/deno.mjs', 'deno-dist/deno.json'],
};
const tracked = [
    ...readdirSync('dist').filter(f => f.endsWith('.mjs')).map(f => 'dist/' + f),
    'api/cms.mjs', 'deno-dist/deno.mjs', 'deno-dist/deno.json',
    'operator-dist/publication-operator.mjs', '.cloud-e2e/server.mjs', '.publication-e2e/browser.mjs',
];
const times = () => new Map(tracked.map(f => [f, statSync(f, { bigint: true }).mtimeNs]));
for (const [host, expected] of Object.entries(outputs)) {
    const before = times();
    const build = spawnSync(process.execPath, ['build.mjs', '--target', host], {
        stdio: 'inherit', env: { ...process.env, FRONTBASE_SKIP_VERCEL_STAGE: '0' },
    });
    assert.equal(build.status, 0, host);
    // A byte-identical tracked function is deliberately left untouched.
    const changed = [...times()].filter(([file, t]) => before.get(file) !== t).map(([file]) => file);
    if (host === 'vercel') {
        assert.ok(readFileSync('dist/vercel.mjs').equals(readFileSync('api/cms.mjs')));
    } else {
        assert.ok(!changed.includes('api/cms.mjs'));
    }
    if (host === 'deno') assert.ok(readFileSync('dist/deno.mjs').equals(readFileSync('deno-dist/deno.mjs')));
    assert.deepEqual(changed.filter(f => f !== 'api/cms.mjs').sort(), expected.slice().sort(), host);
    for (const file of ['frontbase-admin/index.html', 'frontbase-admin/builder-sw.js', 'react/hydrate.js', 'react/frontend-rich-text.js']) {
        assert.ok(statSync('console-dist/' + file).size > 0, file);
    }
    console.log('Verified target outputs:', host);
}
