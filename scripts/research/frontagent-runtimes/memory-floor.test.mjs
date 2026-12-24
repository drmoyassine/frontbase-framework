// Unit tests for the one free-memory floor of the qualification scripts.
// Run: node --test scripts/research/frontagent-runtimes/memory-floor.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';

const helper = new URL('./memory-floor.mjs', import.meta.url).href;
const settings = /^(FRONTAGENT_TEST_MIN_FREE_MIB|FRONTBASE_TEST_BROWSER_RESERVE_MIB)$/;
// The helper reads its settings when it is imported, so each case runs in a
// fresh process with only the environment variables it names.
function probe(env) {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !settings.test(key)));
    // Two floors are requested, so a repeated call must not announce twice.
    const code = 'import {memoryFloor, browserReserve, memoryFloorNote, DEFAULT_FLOOR_MIB} from ' + JSON.stringify(helper) + ';' +
        'const first=[memoryFloor(2250), memoryFloor(2048), memoryFloor(1024), browserReserve(3650), browserReserve(4190), memoryFloorNote];' +
        'memoryFloor(1500);' +
        'console.log(JSON.stringify({floors:first, again:memoryFloor(1024)===first[2], default:DEFAULT_FLOOR_MIB}));';
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...clean, ...env }, encoding: 'utf8' });
    if (out.status !== 0) throw Object.assign(Error('helper refused the settings'), { stderr: String(out.stderr) });
    return { ...JSON.parse(out.stdout.trim()), notes: String(out.stderr).split('\n').filter(line => line.startsWith('[memory-floor]')) };
}
const floors = env => probe(env).floors;
function refusal(env) {
    try { probe(env); return null; }
    catch (error) { return String(error.stderr).match(/RangeError: [^\n]+/)?.[0] ?? error.message; }
}

test('without the setting no floor is below 2 GiB', () => {
    assert.deepEqual(floors({}), [2250, 2048, 2048, 3650, 4190, 'default']);
    // An empty value counts as unset.
    assert.deepEqual(floors({ FRONTAGENT_TEST_MIN_FREE_MIB: '', FRONTBASE_TEST_BROWSER_RESERVE_MIB: '' }), [2250, 2048, 2048, 3650, 4190, 'default']);
    assert.equal(probe({}).default, 2048);
});

test('the setting lowers a floor only down to the requested value', () => {
    assert.deepEqual(floors({ FRONTAGENT_TEST_MIN_FREE_MIB: '768' }), [768, 768, 768, 3650, 4190, 'FRONTAGENT_TEST_MIN_FREE_MIB=768']);
    // The default itself still lowers a higher threshold to it, and no lower.
    assert.deepEqual(floors({ FRONTAGENT_TEST_MIN_FREE_MIB: '2048' }), [2048, 2048, 2048, 3650, 4190, 'FRONTAGENT_TEST_MIN_FREE_MIB=2048']);
});

test('the setting can never raise a floor', () => {
    assert.deepEqual(floors({ FRONTAGENT_TEST_MIN_FREE_MIB: '9000', FRONTBASE_TEST_BROWSER_RESERVE_MIB: '9000' }),
        [2250, 2048, 2048, 3650, 4190, 'FRONTAGENT_TEST_MIN_FREE_MIB=9000 FRONTBASE_TEST_BROWSER_RESERVE_MIB=9000']);
});

test('the browser start reserve lowers separately and never below 2 GiB', () => {
    assert.deepEqual(floors({ FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2048' }), [2250, 2048, 2048, 2048, 2048, 'FRONTBASE_TEST_BROWSER_RESERVE_MIB=2048']);
    assert.deepEqual(floors({ FRONTAGENT_TEST_MIN_FREE_MIB: '768', FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2500' }),
        [768, 768, 768, 2500, 2500, 'FRONTAGENT_TEST_MIN_FREE_MIB=768 FRONTBASE_TEST_BROWSER_RESERVE_MIB=2500']);
});

test('the floor in force is announced once, and a lower floor says so', () => {
    const normal = probe({});
    assert.equal(normal.again, true);
    assert.deepEqual(normal.notes, ['[memory-floor] stop floor for this run: 2250 MiB free (default)']);
    const lowered = probe({ FRONTAGENT_TEST_MIN_FREE_MIB: '768' });
    assert.equal(lowered.again, true);
    assert.equal(lowered.notes.length, 1);
    assert.match(lowered.notes[0], /^(\[memory-floor\]) stop floor for this run: 768 MiB free \(FRONTAGENT_TEST_MIN_FREE_MIB=768\) -- BELOW the 2048 MiB default, allowed only by that setting$/);
});

test('unsafe or malformed settings are refused', () => {
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '511' }), /at least 512/);
    // The minimum itself is accepted.
    assert.equal(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '512' }), null);
    assert.deepEqual(floors({ FRONTAGENT_TEST_MIN_FREE_MIB: '512' }).slice(0, 3), [512, 512, 512]);
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: 'abc' }), /whole number/);
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '768.5' }), /whole number/);
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '-1' }), /at least 512/);
    assert.match(refusal({ FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2047' }), /at least 2048/);
    assert.match(refusal({ FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2,048' }), /whole number/);
});
