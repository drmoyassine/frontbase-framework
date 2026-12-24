// Pure helpers of the real elapsed-time schedule verification (ITEM 2).
// No Docker, no clock side effects: this module exists so the arithmetic the
// wall-clock harness relies on can be tested before a thirty-minute live run.
import { createHmac } from 'node:crypto';

export function base32Decode(str) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = '';
    for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
    const bytes = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
    return Buffer.from(bytes);
}

// RFC 6238: HMAC-SHA1, a 30-second step and six digits.
export function totp(secret, timestamp = Date.now()) {
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(Math.floor(timestamp / 30000)));
    const hmac = createHmac('sha1', base32Decode(secret)).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
    return String(code % 1000000).padStart(6, '0');
}

// Claim and terminal timestamps for each slot against its due time. Events
// start with "claimed " and a terminal event is the first one that carries " · ".
// A database row carries each time twice ({at: ISO date, atMs}); an API response
// carries it once, as epoch milliseconds ({at}). `firstSlot` is the number of
// the first claimed slot, when earlier slots were skipped while paused.
const eventMs = event => typeof event.atMs === 'number' ? event.atMs : typeof event.at === 'number' ? event.at : Date.parse(event.at);
const eventUtc = event => typeof event.at === 'number' ? new Date(event.at).toISOString() : event.at;
export function receipts(row, dues, firstSlot = 1) {
    const claims = row.events.filter(e => /^claimed /.test(e.event));
    const terminals = row.events.filter(e => / · /.test(e.event));
    return claims.map((c, i) => ({
        slot: firstSlot + i,
        dueUtc: new Date(dues[i]).toISOString(),
        claimedUtc: eventUtc(c),
        driftMs: eventMs(c) - dues[i],
        terminalUtc: terminals[i] ? eventUtc(terminals[i]) : null,
        inferenceMs: terminals[i] ? eventMs(terminals[i]) - eventMs(c) : null,
        outcome: terminals[i]?.event ?? null,
    }));
}

// The state each policy must reach for the observed pair of replies. A missing
// reply means verification failed and the schedule stopped as unverified.
export function conditionalState(policy, replies, limit = 2) {
    const agree = replies[0]?.trim() === replies[1]?.trim();
    if (!replies[0] || !replies[1]) return 'unverified';
    if (agree && policy === 'finish-on-agreement') return 'completed';
    if (!agree && policy === 'pause-on-difference') return 'paused';
    return limit <= 1 ? 'completed' : 'ready';
}

// A log mark slightly in the past, shifted by the clock offset between the
// Docker VM and this host, so nothing emitted after the mark is missed.
export function markFor(nowMs, skewMs = 0) {
    return new Date(nowMs + (skewMs || 0) - 1500).toISOString();
}
