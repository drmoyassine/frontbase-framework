// No harness may stop below the shared floor on its own. A script that
// compares free memory with a number below 2,048 MiB bypasses memory-floor.mjs,
// so the default cannot protect it and no setting can raise it.
// Run: node --test scripts/research/frontagent-runtimes/memory-floor-scan.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_FLOOR_MIB } from './memory-floor.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const scope = ['scripts/*.mjs', 'scripts/**/*.mjs', 'packages/*/test/*.mjs'];
const helpers = new Set(['scripts/research/frontagent-runtimes/memory-floor.mjs',
    'scripts/research/frontagent-runtimes/memory-floor.test.mjs',
    'scripts/research/frontagent-runtimes/memory-floor-scan.test.mjs']);
// A memory sample compared with a bare number, or a running minimum compared
// with one. A number at or above the floor is a stricter stop and is allowed.
const patterns = [
    /\b(?:free|memory|mem|mb|freemem|freeMiB)\s*\(\s*\)\s*\)?\s*(?:[<>]=?|===?|!==?)\s*(\d{3,5})\b/g,
    /\b(?:low|floor|min|minimum\w*|lowest)\s*(?:[<>]=?|===?|!==?)\s*(\d{3,5})\b/g,
];

test('no script stops below the shared 2 GiB floor without the helper', () => {
    const listed = execFileSync('git', ['ls-files', '-z', '--', ...scope], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
        .split('\0').filter(file => file && !helpers.has(file));
    assert.ok(listed.length > 100, 'expected the harness inventory, found ' + listed.length + ' files');
    const offenders = [];
    for (const file of listed) {
        readFileSync(root + file, 'utf8').split('\n').forEach((line, index) => {
            for (const pattern of patterns) {
                for (const match of line.matchAll(pattern)) {
                    if (Number(match[1]) < DEFAULT_FLOOR_MIB) offenders.push(file + ':' + (index + 1) + ' ' + line.trim().slice(0, 100));
                }
            }
        });
    }
    assert.deepEqual(offenders, [], 'Use memoryFloor(...) from scripts/research/frontagent-runtimes/memory-floor.mjs instead of a number below ' +
        DEFAULT_FLOOR_MIB + ':\n' + offenders.join('\n'));
});
