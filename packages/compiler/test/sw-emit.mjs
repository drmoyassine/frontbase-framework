/** Exercise the CLI starter itself so the payload budget follows what users install. */
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { scaffoldProject } from '../dist/cli/scaffold.js';
import { emitSwBundle, assertSwBudget } from '../dist/emit/swBundle.js';

let failures = 0;
const check = (l, c) => { if (c) console.log(`  ✅ ${l}`); else { failures++; console.log(`  ❌ ${l}`); } };

// A child of the compiler package resolves its installed edge-core peer dependency.
const dir = mkdtempSync(join(process.cwd(), '.sw-test-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const projectRoot = join(dir, 'starter');
scaffoldProject(projectRoot, 'pure');
const entry = join(projectRoot, 'src', 'sw.ts');
const outDir = join(projectRoot, 'dist');
const SW_ENTRY = readFileSync(entry, 'utf8');

const res = await emitSwBundle({ entry, projectRoot, outDir });
check('emitted file exists', existsSync(res.path));
check('filename is content-hashed (sw.<hash>.js)', /^sw\.[0-9a-f]{12}\.js$/.test(res.filename));
const handlers = new Map();
let skipped = false, claimed = false;
runInNewContext(readFileSync(res.path, 'utf8'), {
    self: {
        addEventListener: (type, callback) => handlers.set(type, callback),
        skipWaiting: async () => { skipped = true; },
        clients: { claim: async () => { claimed = true; } },
    },
});
handlers.get('install')({});
let activation;
handlers.get('activate')({ waitUntil: promise => { activation = promise; } });
await activation;
check('emitted lifecycle worker takes over on activation', skipped && claimed && !!activation);
let intercepted = false;
handlers.get('fetch')({ request: { mode: 'navigate' }, respondWith: () => { intercepted = true; } });
check('published navigations reach the host', !intercepted);

const budget = assertSwBudget(res);
check('SW bundle under 150 KB gzip', budget.ok);

const res2 = await emitSwBundle({ entry, projectRoot, outDir });
check('deterministic: same input → same hash', res2.hash === res.hash);

// A side-effecting change (tree-shaking won't drop it; minification won't strip it)
// must flip the hash.
writeFileSync(entry, SW_ENTRY + '\nself.__fb_marker = "content-changed-12345";\n');
const res3 = await emitSwBundle({ entry, projectRoot, outDir });
check('content change → new hash', res3.hash !== res.hash);

console.log(`  (emitted gzip: ${budget.gzipKb.toFixed(1)} KB)`);
console.log(failures === 0 ? '\nsw-emit: PASS ✅' : `\nsw-emit: FAIL ❌ (${failures})`);
process.exit(failures === 0 ? 0 : 1);
