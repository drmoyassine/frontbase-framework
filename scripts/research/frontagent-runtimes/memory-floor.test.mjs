// Unit tests for the explicit free-memory floor override of the qualification scripts.
// Run: node --test scripts/research/frontagent-runtimes/memory-floor.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';

const helper = new URL('./memory-floor.mjs', import.meta.url).href;
// The helper reads its settings when it is imported, so each case runs in a
// fresh process with only the environment variables it names.
function probe(env) {
    const clean = Object.fromEntries(Object.entries(process.env)
        .filter(([key]) => !/^(FRONTAGENT_TEST_MIN_FREE_MIB|FRONTBASE_TEST_BROWSER_RESERVE_MIB)$/.test(key)));
    const code = 'import {memoryFloor, browserReserve, memoryFloorNote} from ' + JSON.stringify(helper) + ';' +
        'console.log(JSON.stringify([memoryFloor(2250), memoryFloor(2048), memoryFloor(1024), browserReserve(3650), browserReserve(4190), memoryFloorNote]));';
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...clean, ...env }, encoding: 'utf8' }).trim());
}
function refusal(env) {
    try { probe(env); return null; }
    catch (error) { return String(error.stderr).match(/RangeError: [^\n]+/)?.[0] ?? String(error.message); }
}

test('without the settings every floor is the original one', () => {
    assert.deepEqual(probe({}), [2250, 2048, 1024, 3650, 4190, 'default']);
    // An empty value counts as unset.
    assert.deepEqual(probe({ FRONTAGENT_TEST_MIN_FREE_MIB: '', FRONTBASE_TEST_BROWSER_RESERVE_MIB: '' }), [2250, 2048, 1024, 3650, 4190, 'default']);
});

test('the override lowers a floor only down to the requested value', () => {
    assert.deepEqual(probe({ FRONTAGENT_TEST_MIN_FREE_MIB: '768' }), [768, 768, 768, 3650, 4190, 'FRONTAGENT_TEST_MIN_FREE_MIB=768']);
});

test('the override can never raise a floor', () => {
    assert.deepEqual(probe({ FRONTAGENT_TEST_MIN_FREE_MIB: '9000', FRONTBASE_TEST_BROWSER_RESERVE_MIB: '9000' }).slice(0, 5), [2250, 2048, 1024, 3650, 4190]);
});

test('the browser start reserve lowers separately and never below 2 GiB', () => {
    assert.deepEqual(probe({ FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2048' }), [2250, 2048, 1024, 2048, 2048, 'FRONTBASE_TEST_BROWSER_RESERVE_MIB=2048']);
    assert.deepEqual(probe({ FRONTAGENT_TEST_MIN_FREE_MIB: '768', FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2500' }), [768, 768, 768, 2500, 2500, 'FRONTAGENT_TEST_MIN_FREE_MIB=768 FRONTBASE_TEST_BROWSER_RESERVE_MIB=2500']);
});

test('unsafe or malformed settings are refused', () => {
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '511' }), /at least 512/);
    // The minimum itself is accepted.
    assert.equal(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '512' }), null);
    assert.deepEqual(probe({ FRONTAGENT_TEST_MIN_FREE_MIB: '512' }).slice(0, 3), [512, 512, 512]);
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: 'abc' }), /whole number/);
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '768.5' }), /whole number/);
    assert.match(refusal({ FRONTAGENT_TEST_MIN_FREE_MIB: '-1' }), /at least 512/);
    assert.match(refusal({ FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2047' }), /at least 2048/);
    assert.match(refusal({ FRONTBASE_TEST_BROWSER_RESERVE_MIB: '2,048' }), /whole number/);
});
