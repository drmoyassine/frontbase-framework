// Reusable real elapsed-time Docker Compose schedule verification (ITEM 2).
// NO clock advancement, NO manual tick calls, NO shortened cadence.
// Keeps credentials, TOTP secrets, and session cookies strictly in a mode-600
// private state file beside --env-file (never inside --out JSON).
//
// Phases (each < 7 minutes so CI/shell timeouts never interrupt a run):
//   node scripts/research/frontagent-runtimes/schedule-wallclock.mjs \
//     --env-file /tmp/stack/.env --project frontagent-item2 --out /tmp/item2.json \
//     --phase setup|slot1|conditionals|interrupt|revoke|slot2|expiry|all
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { hashPassword } from '../../../packages/edge-infra/dist/index.js';

const flag = (name, fallback) => {
    const idx = process.argv.indexOf(name);
    return idx >= 0 ? process.argv[idx + 1] : fallback;
};

const ENV_FILE = resolve(flag('--env-file', ''));
const PROJECT = flag('--project', 'frontagent-item2');
const OUT_FILE = resolve(flag('--out', '/tmp/frontagent-item2-results.json'));
const COMPOSE = resolve(flag('--compose', 'docker-compose.yml'));
const PHASE = flag('--phase', 'all');
const STATE_FILE = join(dirname(ENV_FILE), 'state.private.json');
const MODEL = 'qwen3.5-0.8b';
const API = '/api/edge-workspace-models/';
const PROFILES = '/api/edge-engines/local-edge/agent-profiles';
const VERBATIM = 'Copy a single value verbatim from the record. Omit its label. Preserve the exact spelling and case. No additional text.';
const MIN = 60000;

if (!ENV_FILE || !existsSync(ENV_FILE)) {
    console.error('Usage: schedule-wallclock.mjs --env-file <path> --project <name> --out <json> --phase <phase>');
    process.exit(1);
}

const env = Object.fromEntries(
    readFileSync(ENV_FILE, 'utf8').trim().split('\n').filter(l => l && !l.startsWith('#')).map(l => {
        const i = l.indexOf('=');
        return [l.slice(0, i), l.slice(i + 1)];
    })
);
const BASE = 'http://127.0.0.1:' + env.FRONTBASE_PORT;

const results = existsSync(OUT_FILE) && PHASE !== 'setup' && PHASE !== 'all'
    ? JSON.parse(readFileSync(OUT_FILE, 'utf8'))
    : {
        startedAt: new Date().toISOString(),
        composeProject: PROJECT,
        threads: Number(env.FRONTAGENT_THREADS || 4),
        context: Number(env.FRONTAGENT_CONTEXT || 4096),
        cacheRamMiB: Number(env.FRONTAGENT_CACHE_RAM || 128),
        runtime: {},
        checks: {},
        exercises: {},
        timeline: [],
        errors: [],
    };

const loadPrivate = () => existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {};
const savePrivate = data => writeFileSync(STATE_FILE, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
const persist = () => writeFileSync(OUT_FILE, JSON.stringify(results, null, 2) + '\n');
const log = (phase, detail = {}) => {
    const entry = { at: new Date().toISOString(), phase, ...detail };
    results.timeline.push(entry);
    console.log(JSON.stringify(entry));
    persist();
};

const compose = (...args) => execFileSync(
    'docker', ['compose', '-p', PROJECT, '--env-file', ENV_FILE, '-f', COMPOSE, ...args],
    { encoding: 'utf8', timeout: 180000 }
).trim();

const psql = sql => execFileSync(
    'docker', ['compose', '-p', PROJECT, '--env-file', ENV_FILE, '-f', COMPOSE,
        'exec', '-T', 'postgres', 'sh', '-ec',
        'set -a; . /run/frontbase/credentials.env; exec env PGPASSWORD="$FRONTBASE_POSTGRES_PASSWORD" psql -h 127.0.0.1 -U frontbase -d frontbase -v ON_ERROR_STOP=1 -At'],
    { input: sql, encoding: 'utf8', timeout: 60000 }
).trim();

const dumpSchedules = () => {
    const raw = psql("SELECT u.email, s.value FROM settings s JOIN users u ON s.key = 'frontagent-review-v1:' || u.id WHERE s.tenant_slug = '_root' ORDER BY u.email;");
    if (!raw) return [];
    return raw.split('\n').filter(Boolean).map(line => {
        const i = line.indexOf('|');
        const email = line.slice(0, i);
        const s = JSON.parse(line.slice(i + 1));
        return {
            email,
            state: s.state,
            used: s.used,
            limit: s.limit,
            policy: s.policy,
            hasText: !!s.text,
            next: new Date(s.next).toISOString(),
            nextMs: s.next,
            expires: new Date(s.expires).toISOString(),
            expiresMs: s.expires,
            timeZone: s.timeZone,
            reviews: (s.reviews || []).map(r => ({ name: r.name, revision: r.revision, reply: r.reply })),
            events: (s.events || []).map(e => ({ at: new Date(e.at).toISOString(), atMs: e.at, event: e.event })),
            raw: s,
        };
    });
};

const countProviderRequests = sinceIso => {
    const logs = compose('logs', '--since', sinceIso, 'frontagent');
    const completions = logs.match(/POST \/v1\/chat\/completions/g) || [];
    const evalLines = logs.match(/slot launch_slot_|eval time =/g) || [];
    return { completions: completions.length, evalLines: evalLines.length };
};

function base32Decode(str) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = '';
    for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
    const bytes = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
    return Buffer.from(bytes);
}

function totp(secret, timestamp = Date.now()) {
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(Math.floor(timestamp / 30000)));
    const hmac = createHmac('sha1', base32Decode(secret)).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
    return String(code % 1000000).padStart(6, '0');
}

async function waitNextTotpWindow() {
    await wait(30000 - (Date.now() % 30000) + 1500);
}

async function req(path, { method = 'POST', body, cookie, headers = {} } = {}) {
    return fetch(BASE + path, {
        method,
        headers: {
            origin: BASE,
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
            ...(cookie ? { cookie } : {}),
            ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
}

async function provisionAdmin(email) {
    const password = randomBytes(16).toString('hex');
    psql(`DELETE FROM users WHERE email = '${email}';`);
    const hash = await hashPassword(password);
    psql(`INSERT INTO users (id, email, password_hash, role, tenant_slug, created_at) VALUES ('${randomUUID()}', '${email}', '${hash}', 'master_admin', '_root', '${new Date().toISOString()}');`);
    return loginAndEnroll(email, password);
}

async function loginAndEnroll(email, password) {
    const r1 = await req('/api/auth/login', { body: { email, password } });
    assert.equal(r1.status, 200, 'login failed for ' + email);
    const c1 = r1.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const optRes = await req('/api/account/authenticator/options/', { body: { password }, cookie: c1 });
    assert.equal(optRes.status, 200, 'mfa options failed for ' + email);
    const opts = await optRes.json();
    const secret = opts.secret || (opts.otpauthUrl && new URL(opts.otpauthUrl).searchParams.get('secret'));
    assert(secret, 'missing TOTP secret');
    const confirmRes = await req('/api/account/authenticator/confirm/', {
        body: { ticket: opts.ticket, code: totp(secret), saved: true }, cookie: c1,
    });
    assert.equal(confirmRes.status, 200, 'mfa confirm failed for ' + email);
    return { email, password, secret };
}

async function signInWithMfa(acct) {
    const r = await req('/api/auth/login', {
        body: { email: acct.email, password: acct.password, authenticator_code: totp(acct.secret) },
    });
    assert.equal(r.status, 200, 'mfa login failed for ' + acct.email);
    return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}

function makeClient(cookie, acct, tag) {
    return {
        cookie, acct, tag,
        async ok(path, body, method = body === undefined ? 'GET' : 'POST', headers = {}) {
            const r = await req(path, { method, body, cookie, headers });
            if (!r.ok) throw Error(`${method} ${path} -> ${r.status} ${(await r.text()).slice(0, 160)}`);
            return r.status === 204 ? null : r.json();
        },
        async setupSupervisor(maxOutputTokens = 48) {
            await this.ok(API + 'profile', {
                name: 'Item2 Supervisor', systemPrompt: 'PRIVATE', tools: ['pages_list'], skills: [],
                loop: { mode: 'tools', handoff: 'ask', fallbackModels: [{ source: 'binding:local-edge', model: MODEL }], browserThreads: 4, turnBudgetMs: 60000 },
                generation: { temperature: 0, topP: null, maxOutputTokens }, context: { saveChats: true, budget: 4096 },
            }, 'PUT');
            this.tag = (await this.ok(API + 'profile', undefined, 'GET')).routingTag;
            return this.tag;
        },
        schedule(cmd) {
            return this.ok(API + 'chat', { hybrid: 'schedule', ...cmd }, 'POST', { 'x-frontbase-routing-tag': this.tag });
        },
        scheduleRaw(cmd, routing = this.tag) {
            return req(API + 'chat', { body: { hybrid: 'schedule', ...cmd }, cookie, headers: { 'x-frontbase-routing-tag': routing } });
        },
        async status() { return (await this.schedule({ action: 'status' })).schedule; },
        async approve(plan) {
            const cur = await this.schedule({ action: 'status' });
            return (await this.schedule({ action: 'approve', after: cur.after, plan })).schedule;
        },
        async adjust(action, version) {
            return (await this.schedule({ action, version })).schedule;
        },
    };
}

async function clientFor(key, priv) {
    const entry = priv.accounts[key];
    return makeClient(await signInWithMfa(entry), entry, priv.tags[key]);
}

const snap = s => s && ({
    state: s.state, used: s.used, limit: s.limit, next: new Date(s.next).toISOString(),
    expires: new Date(s.expires).toISOString(), timeZone: s.timeZone, policy: s.policy,
    reviews: s.reviews, events: s.events.map(e => ({ at: new Date(e.at).toISOString(), event: e.event })),
});

async function waitForHealth() {
    for (let i = 0; i < 90; i++) {
        const ok = await fetch(BASE + '/health', { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false);
        if (ok) return;
        await wait(1000);
    }
    throw Error('frontbase did not become healthy');
}

async function waitUntil(targetMs, label) {
    const ms = targetMs - Date.now();
    if (ms > 0) {
        log('wait', { label, ms, targetUtc: new Date(targetMs).toISOString() });
        await wait(ms);
    }
}

async function publishReviewer(client, slug, instructions = VERBATIM) {
    const { id, revisionState } = await client.ok(PROFILES + '?draft=1', {
        name: 'Item2 ' + slug, slug, system_prompt: 'PRIVATE ' + slug,
        visitor_runtime: 'docker', visitor_instructions: instructions,
    }, 'POST');
    const state = (await client.ok(PROFILES + '/' + id + '/revisions', { version: revisionState.version, action: 'publish' }, 'POST')).revisionState;
    return { id, revision: state.activeRevision, path: PROFILES + '/' + id + '/revisions', version: state.version };
}

async function captureRuntime() {
    const memCurrent = Number(compose('exec', '-T', 'frontagent', 'cat', '/sys/fs/cgroup/memory.current'));
    const memMax = compose('exec', '-T', 'frontagent', 'cat', '/sys/fs/cgroup/memory.max');
    const cmdline = compose('exec', '-T', 'frontagent', 'sh', '-c',
        'for p in /proc/[0-9]*/cmdline; do tr "\\0" " " < "$p" 2>/dev/null; echo; done | grep llama-server | grep -v grep | head -n 1');
    const imageDigests = {
        frontbaseCms: execFileSync('docker', ['image', 'inspect', 'frontbase-cms:local', '--format', '{{.Id}}'], { encoding: 'utf8' }).trim(),
        frontbaseFrontagent: execFileSync('docker', ['image', 'inspect', 'frontbase-frontagent:local', '--format', '{{.Id}}'], { encoding: 'utf8' }).trim(),
        postgres: execFileSync('docker', ['image', 'inspect', 'public.ecr.aws/supabase/postgres:15.20.0.006', '--format', '{{.Id}}'], { encoding: 'utf8' }).trim(),
    };
    results.runtime = { llamaCmdline: cmdline, frontagentMemMiB: Math.round(memCurrent / 1048576), frontagentMemMax: memMax, imageDigests };
    log('runtime_captured', { memMiB: results.runtime.frontagentMemMiB, memMax });
}

async function waitForStateInDb(email, predicate, timeoutMs, pollMs = 100) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const row = dumpSchedules().find(r => r.email === email);
        if (row && predicate(row)) return row;
        await wait(pollMs);
    }
    throw Error(`Timed out waiting for DB state on ${email}`);
}

async function runSetup() {
    await captureRuntime();
    const accounts = {};
    accounts.A = await loginAndEnroll(env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
    const extra = [
        ['C', 'item2-c@example.test'],
        ['D', 'item2-d@example.test'],
        ['X', 'item2-expiry@example.test'],
        ['I', 'item2-cancel@example.test'],
        ['J', 'item2-crash@example.test'],
        ['E', 'item2-revoke-rev@example.test'],
        ['G', 'item2-revoke-pw@example.test'],
    ];
    for (const [k, email] of extra) accounts[k] = await provisionAdmin(email);
    await waitNextTotpWindow();
    const tags = {};
    const clients = {};
    for (const [k, acct] of Object.entries(accounts)) {
        clients[k] = makeClient(await signInWithMfa(acct), acct);
        tags[k] = await clients[k].setupSupervisor(k === 'I' || k === 'J' ? 256 : 48);
    }
    assert.equal((await req(API + 'chat', { body: { hybrid: 'schedule', action: 'status' } })).status, 401);
    const stamp = Date.now();
    const revR = await publishReviewer(clients.A, 'r-region-' + stamp);
    const revS = await publishReviewer(clients.A, 'r-site-' + stamp);
    const revX = await publishReviewer(clients.X, 'r-exp-' + stamp);
    const revLong = await publishReviewer(clients.I, 'r-long-' + stamp,
        'Write a detailed multi-paragraph analysis listing every possible implication, then conclude with the requested value on its own line.');
    const rev1 = await publishReviewer(clients.E, 'r-rev1-' + stamp);
    const rev2 = await publishReviewer(clients.G, 'r-rev2-' + stamp);

    const T0 = Date.now();
    const markStart = new Date(T0).toISOString();
    // A: 2-slot 15-min fixed schedule (slot 1 at T0+2m, PG+app restart at T0+2.75m, slot 2 at T0+17m)
    const firstA = T0 + 2 * MIN;
    const sA0 = await clients.A.approve({
        model: MODEL, text: 'Region: Kuwait\nSite: Hawalli\nBackup: Salmiya', fields: ['Region', 'Site'],
        reviewers: [{ id: revR.id, revision: revR.revision }, { id: revS.id, revision: revS.revision }],
        timeZone: 'Asia/Kuwait', first: firstA, intervalMinutes: 15, limit: 2, policy: 'fixed',
    });
    // X: 2-slot 15-min fixed schedule staggered AFTER A (slot 1 at T0+3.5m AFTER PG+app restart, slot 2 at T0+18.5m, expires T0+23.5m)
    const firstX = T0 + 3.5 * MIN;
    const sX0 = await clients.X.approve({
        model: MODEL, text: 'Region: EXPIRY_SENTINEL_99\nSite: Muscat', fields: ['Region'],
        reviewers: [{ id: revX.id, revision: revX.revision }],
        timeZone: 'UTC', first: firstX, intervalMinutes: 15, limit: 2, policy: 'fixed',
    });

    const priv = {
        T0, markStart, firstA, firstX,
        expiresA: sA0.expires, expiresX: sX0.expires,
        accounts, tags,
        reviewers: { revR, revS, revX, revLong, rev1, rev2 },
    };
    savePrivate(priv);
    log('setup_complete', {
        T0Utc: new Date(T0).toISOString(),
        firstAUtc: new Date(firstA).toISOString(),
        slot2AUtc: new Date(firstA + 15 * MIN).toISOString(),
        firstXUtc: new Date(firstX).toISOString(),
        slot2XUtc: new Date(firstX + 15 * MIN).toISOString(),
        expiresXUtc: new Date(sX0.expires).toISOString(),
    });
}

async function runSlot1() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const A = await clientFor('A', priv);
    const X = await clientFor('X', priv);
    await waitUntil(priv.firstA + 45000, 'A slot 1');
    const sA1 = await A.status();
    assert.equal(sA1.used, 1, 'A slot 1 used');
    assert.equal(sA1.state, 'ready', 'A slot 1 state');
    assert.deepEqual(sA1.reviews.map(r => r.reply), ['Kuwait', 'Hawalli']);
    results.exercises.A_slot1 = snap(sA1);
    const slot1Event = sA1.events.find(e => e.event === 'ran' || e.event === 'completed');
    log('done_A_slot1', {
        expectedUtc: new Date(priv.firstA).toISOString(),
        driftMs: slot1Event ? slot1Event.at - priv.firstA : null,
        used: sA1.used, nextUtc: new Date(sA1.next).toISOString(),
    });

    // Restart BOTH postgres AND frontbase between A slot 1 and slot 2 (and before X slot 1!)
    log('restarting_postgres_and_frontbase', {});
    compose('restart', 'postgres');
    compose('restart', 'frontbase');
    await waitForHealth();
    const sAPersist = await A.status();
    assert.equal(sAPersist.used, 1, 'A slot 1 must persist across PG restart');
    assert.deepEqual(sAPersist.reviews.map(r => r.reply), ['Kuwait', 'Hawalli']);
    results.exercises.A_after_pg_and_app_restart = snap(sAPersist);
    log('verified_A_persistence_after_pg_restart', { used: sAPersist.used });

    await waitUntil(priv.firstX + 45000, 'X slot 1 after PG+app restart');
    const sX1 = await X.status();
    assert.equal(sX1.used, 1, 'X slot 1 used');
    assert.equal(sX1.state, 'ready', 'X slot 1 state');
    results.exercises.X_slot1 = snap(sX1);
    log('done_X_slot1', { used: sX1.used, nextUtc: new Date(sX1.next).toISOString(), expiresUtc: new Date(sX1.expires).toISOString() });
}

async function runConditionals() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const C = await clientFor('C', priv);
    const D = await clientFor('D', priv);
    const refR = { id: priv.reviewers.revR.id, revision: priv.reviewers.revR.revision };
    const refS = { id: priv.reviewers.revS.id, revision: priv.reviewers.revS.revision };

    // Approve D and immediately pause across its full 5-min window (checked in slot2)
    const firstD = Date.now() + 60000;
    const sD0 = await D.approve({
        model: MODEL, text: 'Region: Doha\nSite: Lusail', fields: ['Region'],
        reviewers: [refR], timeZone: 'UTC', first: firstD, intervalMinutes: 15, limit: 2, policy: 'fixed',
    });
    const sDPaused = await D.adjust('pause', sD0.version);
    assert.equal(sDPaused.state, 'paused');
    priv.firstD = firstD;
    savePrivate(priv);
    log('approved_and_paused_D', { firstDUtc: new Date(firstD).toISOString() });

    const cCases = [
        ['C1_finishOnAgree_equal', 'finish-on-agreement', 'Region: Amman\nSite: Amman\nBackup: Aqaba', 'completed', ['Amman', 'Amman']],
        ['C2_pauseOnDiff_unequal', 'pause-on-difference', 'Region: Manama\nSite: Riffa\nBackup: Muharraq', 'paused', ['Manama', 'Riffa']],
        ['C3_pauseOnDiff_equal', 'pause-on-difference', 'Region: Riyadh\nSite: Riyadh\nBackup: Jeddah', 'ready', ['Riyadh', 'Riyadh']],
        ['C4_finishOnAgree_unequal', 'finish-on-agreement', 'Region: Cairo\nSite: Giza\nBackup: Luxor', 'ready', ['Cairo', 'Giza']],
    ];
    for (const [label, policy, text, expectedState, expectedReplies] of cCases) {
        const due = Date.now() + 20000;
        await C.approve({ model: MODEL, text, fields: ['Region', 'Site'], reviewers: [refR, refS], timeZone: 'UTC', first: due, intervalMinutes: 15, limit: 2, policy });
        await waitUntil(due + 35000, label);
        const cur = await C.status();
        results.exercises[label] = snap(cur);
        assert.equal(cur.state, expectedState, label + ' expected ' + expectedState + ' got ' + cur.state);
        assert.deepEqual(cur.reviews.map(r => r.reply), expectedReplies);
        const cleared = ['ready', 'paused'].includes(cur.state) ? await C.adjust('cancel', cur.version) : cur;
        await C.adjust('clear', cleared.version);
        log('done_' + label, { state: cur.state, used: cur.used });
    }
}

async function runInterrupt() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const I = await clientFor('I', priv);
    const J = await clientFor('J', priv);
    const revLong = priv.reviewers.revLong;

    // 1. Cancel during live inference
    const markCancel = new Date().toISOString();
    const dueI = Date.now() + 20000;
    await I.approve({
        model: MODEL, text: 'CANCEL_SENTINEL: Explain all aspects of urban transit reliability across 10 numbered paragraphs with examples.',
        reviewers: [{ id: revLong.id, revision: revLong.revision }], timeZone: 'UTC',
        first: dueI, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    log('cancel_test_approved', { firstUtc: new Date(dueI).toISOString() });
    const runningI = await waitForStateInDb('item2-cancel@example.test', r => r.state === 'running', 90000, 100);
    const cancelAt = new Date().toISOString();
    const cancelledRes = await I.adjust('cancel', runningI.raw.version);
    assert.equal(cancelledRes.state, 'cancelled', 'expected cancelled during running inference');
    assert.deepEqual(cancelledRes.reviews, []);
    await wait(12000);
    const dbIAfter = dumpSchedules().find(r => r.email === 'item2-cancel@example.test');
    assert.equal(dbIAfter.state, 'cancelled', 'late inference must not overwrite cancelled state');
    assert.equal(dbIAfter.hasText, false, 'cancelled schedule must drop text');
    assert.deepEqual(dbIAfter.reviews, []);
    results.checks.cancelDuringInference = {
        runningObservedAt: runningI.events.at(-1)?.at, cancelSentAt: cancelAt,
        finalDbState: dbIAfter.state, hasText: dbIAfter.hasText, reviewsCount: dbIAfter.reviews.length,
        providerLogs: countProviderRequests(markCancel), events: dbIAfter.events.map(({ at, event }) => ({ at, event })),
    };
    log('done_cancel_during_inference', results.checks.cancelDuringInference);

    // 2. Interruption after durable claim (stop -t 1 mid-running, restart, verify interrupted, 0 retries)
    const markCrash = new Date().toISOString();
    const dueJ = Date.now() + 20000;
    await J.approve({
        model: MODEL, text: 'CRASH_SENTINEL: Describe 12 detailed architectural tradeoffs in distributed storage with concrete formulas.',
        reviewers: [{ id: revLong.id, revision: revLong.revision }], timeZone: 'UTC',
        first: dueJ, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    log('crash_test_approved', { firstUtc: new Date(dueJ).toISOString() });
    const runningJ = await waitForStateInDb('item2-crash@example.test', r => r.state === 'running', 90000, 100);
    const stopAt = new Date().toISOString();
    compose('stop', '-t', '1', 'frontbase');
    log('crash_frontbase_stopped_mid_claim', { stopAt });
    await wait(5000);
    compose('start', 'frontbase');
    await waitForHealth();
    await wait(35000);
    const dbJAfter = dumpSchedules().find(r => r.email === 'item2-crash@example.test');
    assert.equal(dbJAfter.state, 'interrupted', 'expected interrupted after crash mid-claim, got ' + dbJAfter.state);
    assert.equal(dbJAfter.used, 1, 'claimed run must stay counted as used=1 (no replay)');
    assert.equal(dbJAfter.hasText, false, 'interrupted row must drop text');
    assert.deepEqual(dbJAfter.reviews, []);
    results.checks.interruptionAfterClaim = {
        runningObservedAt: runningJ.events.at(-1)?.at, stoppedAt: stopAt,
        finalDbState: dbJAfter.state, used: dbJAfter.used, hasText: dbJAfter.hasText, reviewsCount: dbJAfter.reviews.length,
        providerLogs: countProviderRequests(markCrash), events: dbJAfter.events.map(({ at, event }) => ({ at, event })),
    };
    log('done_interruption_after_claim', results.checks.interruptionAfterClaim);
}

async function runRevoke() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const E = await clientFor('E', priv);
    const G = await clientFor('G', priv);
    const { rev1, rev2 } = priv.reviewers;

    await E.approve({
        model: MODEL, text: 'Region: Rabat\nSite: Fes', fields: ['Region'],
        reviewers: [{ id: rev1.id, revision: rev1.revision }], timeZone: 'UTC',
        first: Date.now() + 10 * MIN, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    const draft = await E.ok(rev1.path, { version: rev1.version, profile: { visitor_instructions: 'Changed ' + VERBATIM, visitor_runtime: 'docker' } }, 'PUT');
    await E.ok(rev1.path, { version: draft.revisionState.version, action: 'publish' }, 'POST');
    const eRevoked = await E.status();
    assert.equal(eRevoked.state, 'revoked');
    assert.deepEqual(eRevoked.reviews, []);
    assert.equal(await E.adjust('clear', eRevoked.version), null);
    results.checks.reviewerRevocation = { state: eRevoked.state, clearedNull: true };

    const firstG = Date.now() + 50000;
    await G.approve({
        model: MODEL, text: 'Region: PW_SENTINEL_77\nSite: Tripoli', fields: ['Region'],
        reviewers: [{ id: rev2.id, revision: rev2.revision }], timeZone: 'UTC',
        first: firstG, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    await waitNextTotpWindow();
    const pwRes = await req('/api/account/password/', {
        body: { currentPassword: priv.accounts.G.password, newPassword: randomBytes(16).toString('hex') },
        cookie: G.cookie,
        headers: { 'x-frontbase-authenticator-code': totp(priv.accounts.G.secret) },
    });
    assert.equal(pwRes.status, 200);
    assert.equal((await G.scheduleRaw({ action: 'status' })).status, 401);
    const gDb = await waitForStateInDb('item2-revoke-pw@example.test', r => r.state === 'revoked', 90000, 1000);
    const rawG = psql("SELECT s.value FROM settings s JOIN users u ON s.key = 'frontagent-review-v1:' || u.id WHERE s.tenant_slug = '_root' AND u.email = 'item2-revoke-pw@example.test';");
    assert.equal(gDb.used, 0);
    assert.equal(gDb.hasText, false);
    assert(!rawG.includes('PW_SENTINEL_77'));
    results.checks.credentialRevocation = { oldSessionStatus: 401, state: gDb.state, used: gDb.used, hasText: gDb.hasText, sentinelAbsent: true };
    log('done_revoke', results.checks.credentialRevocation);
}

async function runSlot2() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const A = await clientFor('A', priv);
    const D = await clientFor('D', priv);
    const X = await clientFor('X', priv);
    const expectedSlot2A = priv.firstA + 15 * MIN;
    await waitUntil(expectedSlot2A + 45000, 'A slot 2 (real 15m interval after PG+app restart)');
    const sA2 = await A.status();
    assert.equal(sA2.used, 2, 'A slot 2 used');
    assert.equal(sA2.state, 'completed', 'A slot 2 state');
    assert.deepEqual(sA2.reviews.map(r => r.reply), ['Kuwait', 'Hawalli']);
    const dbA = dumpSchedules().find(r => r.email === env.ADMIN_EMAIL);
    assert.equal(dbA.hasText, false, 'completed A must erase prompt text');
    const slot2Events = dbA.events.filter(e => e.event === 'ran' || e.event === 'completed');
    const lastAEvent = slot2Events.at(-1);
    results.exercises.A_slot2_final = {
        ...snap(sA2),
        expectedSlot2Utc: new Date(expectedSlot2A).toISOString(),
        slot2DriftMs: lastAEvent ? lastAEvent.atMs - expectedSlot2A : null,
        hasTextInDb: dbA.hasText,
    };
    await A.adjust('clear', sA2.version);
    log('done_A_slot2_completed', { driftMs: results.exercises.A_slot2_final.slot2DriftMs, used: sA2.used });

    // D missed slot 1 while paused -> skipped to firstD + 15m -> resume -> cancel -> clear
    const sDCheck = await D.status();
    assert.equal(sDCheck.state, 'paused');
    assert.equal(sDCheck.used, 0);
    assert.equal(sDCheck.next, priv.firstD + 15 * MIN);
    results.exercises.D_paused_missed_slot = snap(sDCheck);
    const sDResumed = await D.adjust('resume', sDCheck.version);
    assert.equal(sDResumed.state, 'ready');
    const sDCancelled = await D.adjust('cancel', sDResumed.version);
    await D.adjust('clear', sDCancelled.version);
    log('done_D_pause_miss_resume', { skippedToUtc: new Date(sDCheck.next).toISOString() });

    // Confirm X is ready with used=1, then STOP frontbase BEFORE X slot 2 (next > expires repro!)
    const sXPre = await X.status();
    assert.equal(sXPre.state, 'ready');
    assert.equal(sXPre.used, 1);
    assert(Date.now() < sXPre.next - 5000, 'must stop frontbase before X slot 2: now=' + new Date().toISOString() + ' next=' + new Date(sXPre.next).toISOString());
    compose('stop', 'frontbase');
    log('stopped_frontbase_before_X_slot2', {
        slot2XUtc: new Date(sXPre.next).toISOString(),
        expiresXUtc: new Date(sXPre.expires).toISOString(),
    });
}

async function runExpiry() {
    const priv = loadPrivate();
    const expiresX = priv.expiresX;
    await waitUntil(expiresX + 5000, 'past X expires window while frontbase stopped');
    compose('start', 'frontbase');
    await waitForHealth();
    // Do NOT call X.status()! Verify directly in Postgres that background timer expires and erases text (b1bc44e)!
    const row = await waitForStateInDb('item2-expiry@example.test', r => r.state === 'expired', 60000, 1000);
    const rawVal = psql("SELECT s.value FROM settings s JOIN users u ON s.key = 'frontagent-review-v1:' || u.id WHERE s.tenant_slug = '_root' AND u.email = 'item2-expiry@example.test';");
    assert.equal(row.state, 'expired');
    assert.equal(row.hasText, false, 'expired row must erase prompt text');
    assert(!rawVal.includes('EXPIRY_SENTINEL_99'), 'sentinel must be absent from DB after expiry');
    results.checks.expiryNextGreaterThanExpires = {
        state: row.state, used: row.used, limit: row.limit,
        next: row.next, expires: row.expires, nextAfterExpires: row.nextMs > row.expiresMs,
        hasText: row.hasText, sentinelAbsentInDb: !rawVal.includes('EXPIRY_SENTINEL_99'),
        events: row.events.map(({ at, event }) => ({ at, event })),
        observedAt: new Date().toISOString(),
    };
    results.checks.providerLogCounts = countProviderRequests(priv.markStart);
    log('done_expiry_b1bc44e_verified', results.checks.expiryNextGreaterThanExpires);
}

async function main() {
    const run = {
        setup: [runSetup],
        slot1: [runSlot1],
        conditionals: [runConditionals],
        interrupt: [runInterrupt],
        revoke: [runRevoke],
        slot2: [runSlot2],
        expiry: [runExpiry],
        all: [runSetup, runSlot1, runConditionals, runInterrupt, runRevoke, runSlot2, runExpiry],
    }[PHASE];
    if (!run) throw Error('Unknown --phase: ' + PHASE);
    for (const step of run) await step();
    results.finishedAt = new Date().toISOString();
    persist();
    log('PHASE_COMPLETE', { phase: PHASE });
}

main().catch(err => {
    results.errors.push(err.stack || String(err));
    results.finishedAt = new Date().toISOString();
    persist();
    console.error('ITEM2_FAILED:', err);
    process.exit(1);
});
