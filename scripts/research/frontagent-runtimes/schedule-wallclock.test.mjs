// Unit tests for the pure helpers behind the real elapsed-time schedule harness.
// Run: node --test scripts/research/frontagent-runtimes/schedule-wallclock.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac } from 'node:crypto';
import { base32Decode, totp, receipts, conditionalState, markFor } from './schedule-wallclock-lib.mjs';

// RFC 6238 Appendix B, SHA1 column: the secret is the ASCII bytes of "12345678901234567890".
const vectors = [
    [59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
    [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130'],
];
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('base32Decode matches the RFC 4648 test vector', () => {
    assert.equal(base32Decode('MY======').toString('binary'), 'f');
    assert.equal(base32Decode('MZXQ====').toString('binary'), 'fo');
    assert.equal(base32Decode('MZXW6===').toString('binary'), 'foo');
    assert.equal(base32Decode('MZXW6YQ=').toString('binary'), 'foob');
    assert.equal(base32Decode('MZXW6YTB').toString('binary'), 'fooba');
    assert.equal(base32Decode('MZXW6YTBOI======').toString('binary'), 'foobar');
    // The RFC 6238 secret decodes to the ASCII digits it is derived from.
    assert.equal(base32Decode(secret).toString('binary'), '12345678901234567890');
    // Lower case, spaces and hyphens (as issued in an otpauth URL) are tolerated.
    assert.equal(base32Decode('mzxw 6ytb-oi======').toString('binary'), 'foobar');
});

test('totp matches every RFC 6238 SHA1 vector in its six-digit form', () => {
    // The RFC lists eight digits. The server's authenticator schema requires
    // exactly six (/^\d{6}$/), so the code is the last six digits of the value.
    for (const [seconds, eightDigits] of vectors) {
        assert.equal(totp(secret, seconds * 1000), eightDigits.slice(-6), 'T=' + seconds);
    }
});

test('totp is stable inside a window, changes at the boundary and uses only digits', () => {
    assert.equal(totp(secret, 59000), totp(secret, 30000));
    assert.equal(totp(secret, 59999), totp(secret, 59000));
    assert.notEqual(totp(secret, 59999), totp(secret, 60000));
    for (let t = 0; t < 300000; t += 7919) assert.match(totp(secret, t), /^\d{6}$/);
    // Six digits with leading zeros kept.
    assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 20000000000 * 1000).length, 6);
});

test('totp agrees with an independent HMAC computation', () => {
    // Independent derivation of the same algorithm, written separately here.
    const key = Buffer.from('12345678901234567890', 'binary');
    for (const seconds of [1, 29, 30, 31, 4500, 987654321]) {
        const counter = Buffer.alloc(8);
        counter.writeBigUInt64BE(BigInt(seconds / 30 | 0));
        const digest = createHmac('sha1', key).update(counter).digest();
        const o = digest[digest.length - 1] & 0xf;
        const value = ((digest[o] << 24) >>> 0) + (digest[o + 1] << 16) + (digest[o + 2] << 8) + digest[o + 3];
        // The leading sign bit is dropped by the dynamic truncation.
        const bin = (value & 0x7fffffff) % 1000000;
        assert.equal(totp(secret, seconds * 1000), String(bin).padStart(6, '0'));
    }
});

test('receipts pair each claim with its due time and terminal event', () => {
    const due = [1000000, 1000000 + 15 * 60000, 1000000 + 30 * 60000];
    const row = { events: [
        { at: 'x', atMs: due[0] + 8, event: 'approved' },
        { at: 'a', atMs: due[0] + 5000, event: 'claimed 1' },
        { at: 'b', atMs: due[0] + 7000, event: 'answered · ready' },
        { at: 'c', atMs: due[1] + 25000, event: 'claimed 2' },
        { at: 'd', atMs: due[1] + 26500, event: 'differed · completed' },
    ] };
    const r = receipts(row, due);
    assert.deepEqual(r.map(x => x.slot), [1, 2]);
    assert.deepEqual(r.map(x => x.driftMs), [5000, 25000]);
    assert.deepEqual(r.map(x => x.inferenceMs), [2000, 1500]);
    assert.deepEqual(r.map(x => x.outcome), ['answered · ready', 'differed · completed']);
    assert.equal(r[0].dueUtc, new Date(due[0]).toISOString());
    // A slot still running has no terminal event yet.
    assert.deepEqual(receipts({ events: [{ at: 'a', atMs: 10, event: 'claimed 1' }] }, [5]), [
        { slot: 1, dueUtc: new Date(5).toISOString(), claimedUtc: 'a', driftMs: 5, terminalUtc: null, inferenceMs: null, outcome: null },
    ]);
    // An API response carries each time once, as epoch milliseconds.
    const api = { events: [
        { at: due[1] + 6000, event: 'claimed 2' },
        { at: due[1] + 9500, event: 'answered · completed' },
    ] };
    const fromApi = receipts(api, [due[1]], 2);
    assert.deepEqual(fromApi.map(x => [x.slot, x.driftMs, x.inferenceMs]), [[2, 6000, 3500]]);
    assert.deepEqual(fromApi.map(x => [x.claimedUtc, x.terminalUtc, x.dueUtc]), [[
        new Date(due[1] + 6000).toISOString(), new Date(due[1] + 9500).toISOString(), new Date(due[1]).toISOString(),
    ]]);
});

test('conditionalState follows each policy for the observed replies', () => {
    assert.equal(conditionalState('finish-on-agreement', ['Amman', 'Amman']), 'completed');
    assert.equal(conditionalState('finish-on-agreement', ['Cairo', 'Giza']), 'ready');
    assert.equal(conditionalState('pause-on-difference', ['Manama', 'Riffa']), 'paused');
    assert.equal(conditionalState('pause-on-difference', ['Riyadh', 'Riyadh']), 'ready');
    assert.equal(conditionalState('fixed', ['A', 'B']), 'ready');
    // Whitespace does not make equal replies differ.
    assert.equal(conditionalState('finish-on-agreement', [' Same ', 'Same']), 'completed');
    // A failed field check stops the schedule as unverified, whatever the policy.
    assert.equal(conditionalState('fixed', []), 'unverified');
    assert.equal(conditionalState('pause-on-difference', ['Amman']), 'unverified');
    // The last slot ends the schedule even when the rule did not fire.
    assert.equal(conditionalState('pause-on-difference', ['Manama', 'Riffa'], 1), 'paused');
    assert.equal(conditionalState('fixed', ['Manama', 'Riffa'], 1), 'completed');
    assert.equal(conditionalState('finish-on-agreement', ['Cairo', 'Giza'], 1), 'completed');
});

test('markFor shifts by the clock offset and starts a little in the past', () => {
    const now = Date.parse('2026-12-23T12:00:00.000Z');
    assert.equal(markFor(now), '2026-12-23T11:59:58.500Z');
    assert.equal(markFor(now, 4000), '2026-12-23T12:00:02.500Z');
    assert.equal(markFor(now, -2500), '2026-12-23T11:59:56.000Z');
    assert.equal(markFor(now, undefined), markFor(now));
});
