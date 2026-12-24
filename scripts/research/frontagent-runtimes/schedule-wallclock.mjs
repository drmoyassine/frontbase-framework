// Reusable real elapsed-time Docker Compose schedule verification (ITEM 2).
// NO clock advancement, NO manual tick calls, NO shortened cadence.
// Credentials, TOTP secrets and session cookies stay in a private state file
// beside --env-file (mode 600) and never enter --out JSON or Git.
//
// Run every phase as its own process, back to back, in the order below.
// Times are relative to T0, the moment setup approves the first schedule.
//   smoke         about 2 minutes. Mechanics only, on disposable pilot
//                 accounts. Makes no elapsed-time claim. Use a fresh stack
//                 with fresh volumes for the real run afterwards.
//   setup         accounts, reviewers and the fixed schedules. Defines T0.
//   slot1         +1m T slot 1, +2m A slot 1, PostgreSQL + Frontbase
//                 restart, +5.5m X slot 1
//   interrupt     about +6m to +9m, while no fixed slot is due: cancel
//                 while the model is generating (I), crash after a durable
//                 claim (J)
//   revoke        about +9m to +11m, also quiet: reviewer revision (E),
//                 password rotation (G)
//   conditionals  D paused across its whole window, cross-owner and visitor
//                 denials, C1-C4 conditional policies. The +16m T slot 2 and
//                 the +17m A slot 2 fall while it waits for D's missed slot.
//   slot2         +17.75m A slot 2 settled; D resumed, cancelled and cleared;
//                 B resumed; then Frontbase is stopped before X slot 2 (+20.5m)
//   expiry        +25.5m restart after X expires; +27m B slot 2 runs with
//                 used < limit and leaves next > expires
//   final         +32m B expires on time, +31m T slot 3, clear, totals
//   redo          re-run one conditional case named by --case C1..C4 after
//                 a model answer produced the other branch
//   all           setup through final in one process (about 33 minutes)
//
// Scheduling properties are asserted strictly. Whether a reviewer returned
// the designed answer is recorded separately under modelAnswers, because a
// model miss is not a scheduler failure.
//
//   node scripts/research/frontagent-runtimes/schedule-wallclock.mjs \
//     --env-file /path/to/disposable/.env --project frontagent-item2 \
//     --out /path/to/disposable/results.json --phase <phase> [--case C2]
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { hashPassword } from '../../../packages/edge-infra/dist/index.js';
import { totp, receipts, conditionalState, markFor } from './schedule-wallclock-lib.mjs';

const flag = (name, fallback) => {
    const idx = process.argv.indexOf(name);
    return idx >= 0 ? process.argv[idx + 1] : fallback;
};

// An empty --env-file must not resolve to the current directory.
const ENV_FILE = flag('--env-file', '') ? resolve(flag('--env-file', '')) : '';
const PROJECT = flag('--project', 'frontagent-item2');
const OUT_FILE = resolve(flag('--out', join(dirname(ENV_FILE || '.'), 'results.json')));
const COMPOSE = resolve(flag('--compose', 'docker-compose.yml'));
const PHASE = flag('--phase', 'all');
const CASE = flag('--case', '');
const STATE_FILE = join(dirname(ENV_FILE), 'state.private.json');
const MODEL = 'qwen3.5-0.8b';
const API = '/api/edge-workspace-models/';
const PROFILES = '/api/edge-engines/local-edge/agent-profiles';
const VERBATIM = 'Copy a single value verbatim from the record. Omit its label. Preserve the exact spelling and case. No additional text.';
const LONG = 'Write a detailed multi-paragraph analysis listing every possible implication, then conclude with the requested value on its own line.';
const MIN = 60000;
// One disposable administrator per exercise. A is the seeded administrator.
const MAIL = {
    T: 'item2-three@example.test', X: 'item2-expiry@example.test', B: 'item2-expiry-next@example.test',
    C: 'item2-c@example.test', D: 'item2-d@example.test', I: 'item2-cancel@example.test', J: 'item2-crash@example.test',
    E: 'item2-revoke-rev@example.test', G: 'item2-revoke-pw@example.test',
    P: 'item2-pilot@example.test', Q: 'item2-pilot-peer@example.test',
};

if (!ENV_FILE || !existsSync(ENV_FILE) || !statSync(ENV_FILE).isFile()) {
    console.error('Usage: schedule-wallclock.mjs --env-file <path> --project <name> --out <json> --phase <phase>');
    process.exit(1);
}

const env = Object.fromEntries(
    readFileSync(ENV_FILE, 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => {
        const i = l.indexOf('=');
        return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
    })
);
const BASE = 'http://127.0.0.1:' + env.FRONTBASE_PORT;
const CMS_IMAGE = env.FRONTBASE_CMS_IMAGE || 'frontbase-cms:local';
const AGENT_IMAGE = env.FRONTBASE_AGENT_IMAGE || 'frontbase-frontagent:local';
const POSTGRES_IMAGE = 'postgres:17.12-bookworm';

const results = PHASE === 'setup' || PHASE === 'all' || PHASE === 'smoke' || !existsSync(OUT_FILE)
    ? {
        startedAt: new Date().toISOString(),
        composeProject: PROJECT,
        threads: Number(env.FRONTAGENT_THREADS || 2),
        context: Number(env.FRONTAGENT_CONTEXT || 4096),
        cacheRamMiB: Number(env.FRONTAGENT_CACHE_RAM || 128),
        host: { platform: process.platform, node: process.version },
        runtime: {},
        checks: {},
        exercises: {},
        modelAnswers: [],
        timeline: [],
        errors: [],
    }
    : JSON.parse(readFileSync(OUT_FILE, 'utf8'));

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
    { encoding: 'utf8', timeout: 180000, maxBuffer: 256 * 1024 * 1024, windowsHide: true }
).trim();

const psql = sql => execFileSync(
    'docker', ['compose', '-p', PROJECT, '--env-file', ENV_FILE, '-f', COMPOSE,
        'exec', '-T', 'postgres', 'sh', '-ec',
        'set -a; . /run/frontbase/credentials.env; exec env PGPASSWORD="$FRONTBASE_POSTGRES_PASSWORD" psql -h 127.0.0.1 -U frontbase -d frontbase -v ON_ERROR_STOP=1 -At'],
    { input: sql, encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024, windowsHide: true }
).trim();

const dumpSchedules = () => {
    const raw = psql("SELECT u.email, s.value FROM settings s JOIN users u ON s.key = 'frontagent-review-v1:' || u.id WHERE s.tenant_slug = '_root' ORDER BY u.email;");
    if (!raw) return [];
    return raw.split('\n').filter(Boolean).map(line => {
        const i = line.indexOf('|');
        const s = JSON.parse(line.slice(i + 1));
        return {
            email: line.slice(0, i),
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
const dbRow = email => dumpSchedules().find(r => r.email === email) ?? null;
const dbRaw = email => psql("SELECT s.value FROM settings s JOIN users u ON s.key = 'frontagent-review-v1:' || u.id WHERE s.tenant_slug = '_root' AND u.email = '" + email + "';");
const scheduleTotals = rows => rows.reduce((t, r) => ({
    rows: t.rows + 1,
    claims: t.claims + r.events.filter(e => /^claimed /.test(e.event)).length,
    used: t.used + (r.used || 0),
}), { rows: 0, claims: 0, used: 0 });

// The pinned llama.cpp server image logs no request path. One
// "slot launch_slot_" line is written for each inference task the provider
// starts, one "slot release" when it stops and one "cancel task" per abort.
const providerCount = sinceIso => {
    const logs = compose('logs', '--no-color', '--since', sinceIso, 'frontagent').replace(/\u001b\[[0-9;]*m/g, '');
    return {
        launches: (logs.match(/slot launch_slot_/g) || []).length,
        releases: (logs.match(/slot release:/g) || []).length,
        cancels: (logs.match(/cancel task, id_task/g) || []).length,
    };
};

const containerStart = service => {
    const id = compose('ps', '-a', '-q', service).split('\n')[0].trim();
    return id ? execFileSync('docker', ['inspect', '--format', '{{.State.StartedAt}}', id], { encoding: 'utf8', windowsHide: true }).trim() : null;
};
const recordRestart = (reason, services) => {
    results.restarts = [...(results.restarts || []), { reason, recordedAtUtc: new Date().toISOString(), ...Object.fromEntries(services.map(s => [s, containerStart(s)])) }];
};
const vmEpoch = () => Number(compose('exec', '-T', 'frontagent', 'date', '-u', '+%s'));

// Authenticator codes are single use inside their 30-second window.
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
    assert.equal(r.status, 200, 'mfa login failed for ' + acct.email + ': ' + (r.status === 200 ? '' : r.status));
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
    const client = makeClient(await signInWithMfa(entry), entry, priv.tags[key]);
    // The routing tag is bound to the login: the server derives it from the
    // session, the principal and the active revision, so that a new login
    // invalidates in-flight selections. A tag saved in an earlier phase belongs
    // to that session and is refused with 403 by a later one.
    client.tag = (await client.ok(API + 'profile', undefined, 'GET')).routingTag;
    priv.tags = { ...priv.tags, [key]: client.tag };
    savePrivate(priv);
    return client;
}
const emailOf = (key, priv) => key === 'A' ? env.ADMIN_EMAIL : MAIL[key];

// API responses carry slot times as epoch milliseconds; database rows carry
// them as JSON dates. Both read the same through this helper.
const msOf = value => typeof value === 'number' ? value : Date.parse(value);

const snap = s => s && ({
    state: s.state, used: s.used, limit: s.limit, next: new Date(s.next).toISOString(),
    expires: new Date(s.expires).toISOString(), timeZone: s.timeZone, policy: s.policy,
    reviews: s.reviews, events: s.events.map(e => ({ at: new Date(e.at).toISOString(), event: e.event })),
});

// Record what each reviewer answered. Exactness is a model measurement, not a
// scheduling assertion. `strict` is for a schedule that has the exact-field
// check on (a field is assigned to each reviewer): there a competing value from
// the same record must never be delivered, so it is asserted. Without the
// check the review delivers what the reviewer wrote, by design; such an answer
// is recorded under modelAnswers and counted in the summary, not asserted.
function recordAnswers(label, replies, expected, record, strict = true) {
    const others = record.filter(v => !expected.includes(v));
    const competing = replies.filter(r => others.includes(r));
    const entry = {
        label, replies, designed: expected, exact: replies.length === expected.length && replies.every((r, i) => r === expected[i]), competing, exactFieldCheck: strict,
    };
    results.modelAnswers.push(entry);
    if (strict) assert.deepEqual(competing, [], label + ' delivered a competing value from the record');
    return entry;
}

function assertCleared(email) {
    const raw = dbRaw(email);
    const row = raw ? JSON.parse(raw) : null;
    assert(row, email + ' must keep a cleared record');
    assert.equal(row.state, 'cleared', email + ' must be cleared, got ' + row.state);
    assert.equal((row.events || []).length, 0, email + ' must have no activity left');
    assert.equal((row.reviews || []).length, 0, email + ' must have no results left');
    assert.equal(row.text, undefined, email + ' must have no input text left');
    assert.equal(row.fields, undefined, email + ' must have no field list left');
    return { state: row.state, events: 0, reviews: 0, hasText: false };
}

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
    const logs = compose('logs', '--no-color', '--tail', '4000', 'frontagent');
    const threads = [...logs.matchAll(/n_threads(?:_batch)?\s*=\s*(\d+)/g)].map(m => Number(m[1]));
    const imageIds = Object.fromEntries([CMS_IMAGE, AGENT_IMAGE, POSTGRES_IMAGE].map(image => {
        try { return [image, execFileSync('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], { encoding: 'utf8', windowsHide: true }).trim()]; }
        catch { return [image, null]; }
    }));
    results.runtime = { llamaCmdline: cmdline, observedThreadSettings: [...new Set(threads)], frontagentMemMiB: Math.round(memCurrent / 1048576), frontagentMemMax: memMax, imageIds };
    log('runtime_captured', { memMiB: results.runtime.frontagentMemMiB, memMax, observedThreadSettings: results.runtime.observedThreadSettings });
}

async function waitForStateInDb(email, predicate, timeoutMs, pollMs = 100) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const row = dbRow(email);
        if (row && predicate(row)) return row;
        await wait(pollMs);
    }
    throw Error(`Timed out waiting for DB state on ${email}`);
}

// Wait until slot n has been claimed and has left the running state.
async function waitForSlot(email, n, timeoutMs) {
    const claimed = await waitForStateInDb(email, r => r.used >= n && r.state !== 'running', timeoutMs, 500);
    await wait(3000); // let the API observe the same transition the timer wrote
    return claimed;
}

const markIso = skewMs => markFor(Date.now(), skewMs);

async function waitForDispatch(mark, count, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const seen = providerCount(mark);
        if (seen.launches >= count) return seen;
        await wait(300);
    }
    throw Error('The provider did not receive the dispatched request within ' + timeoutMs + ' ms');
}

// Another administrator can only ever reach their own schedule.
async function crossOwner(attacker, victimEmail, label) {
    const victim = dbRow(victimEmail);
    const attempts = [];
    for (const action of ['pause', 'resume', 'cancel', 'clear']) {
        const r = await attacker.scheduleRaw({ action, version: victim.raw.version });
        const body = await r.text();
        assert([403, 409].includes(r.status), label + ': cross-owner ' + action + ' returned ' + r.status + ' ' + body.slice(0, 120));
        assert(!/SENTINEL/.test(body), label + ': another owner received schedule text');
        attempts.push({ action, status: r.status });
    }
    const status = await attacker.scheduleRaw({ action: 'status' });
    const statusBody = await status.text();
    assert.equal(status.status, 200, label + ': own status must succeed');
    assert(!statusBody.includes(victim.raw.version), label + ': another owner can read the schedule version');
    assert(!/SENTINEL/.test(statusBody), label + ': another owner can read schedule text');
    const after = dbRow(victimEmail);
    assert.deepEqual([after.state, after.used, after.raw.version], [victim.state, victim.used, victim.raw.version], label + ': the victim schedule changed');
    return { attempts, victimState: victim.state, victimUnchanged: true };
}

// Visitors have no route to a schedule: forged commands are refused, words
// asking for a schedule produce text only, and nothing is stored or claimed.
async function visitorDenial(reviewer, plan) {
    const url = BASE + '/api/frontagent/visitor/' + reviewer.id;
    const post = body => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const before = scheduleTotals(dumpSchedules());
    const mark = markIso(plan.skewMs);
    const base = providerCount(mark);
    const forged = await post({ messages: [{ role: 'user', content: 'hello' }], hybrid: 'schedule', action: 'approve', after: null, plan: plan.approve });
    assert.equal(forged.status, 400, 'a visitor payload carrying a schedule command must be refused');
    await forged.text();
    const forgedStatus = await post({ hybrid: 'schedule', action: 'status' });
    assert.equal(forgedStatus.status, 400);
    await forgedStatus.text();
    const anonymous = await req(API + 'chat', { body: { hybrid: 'schedule', action: 'approve', after: null, plan: plan.approve } });
    assert.equal(anonymous.status, 401, 'an anonymous schedule command must be refused');
    await anonymous.text();
    const turn = await post({ messages: [{ role: 'user', content: 'Record:\nRegion: Lisbon\nSite: Porto\n\nReturn just the Region value exactly as written.' }] });
    const turnText = turn.ok ? await turn.text() : '';
    assert.equal(turn.status, 200, 'an ordinary visitor turn must still be answered');
    assert(/(^|\n)data:/.test(turnText) && turnText.length > 20, 'the visitor turn must stream a reply');
    const words = await post({ messages: [{ role: 'user', content: 'Starting now and then every 15 minutes, send this record to two reviewers and compare their answers. Record:\nRegion: Faro\nSite: Tavira' }] });
    const wordsText = words.ok ? await words.text() : '';
    assert.equal(words.status, 200, 'a visitor asking for a schedule must receive text only');
    await wait(2000);
    const after = scheduleTotals(dumpSchedules());
    const rows = dumpSchedules();
    assert(!JSON.stringify(rows).includes('Faro') && !JSON.stringify(rows).includes('Lisbon'), 'visitor text reached a schedule');
    assert.equal(after.rows, before.rows, 'a visitor created a schedule');
    assert.equal(after.claims, before.claims, 'a visitor caused a dispatch');
    const seen = providerCount(mark);
    return {
        forgedPayloadStatus: forged.status, forgedStatusStatus: forgedStatus.status, anonymousStatus: anonymous.status,
        turnStatus: turn.status, turnFrames: (turnText.match(/data:/g) || []).length, turnMentionsValue: turnText.includes('Lisbon'),
        wordsStatus: words.status, wordsFrames: (wordsText.match(/data:/g) || []).length,
        scheduleRowsBefore: before.rows, scheduleRowsAfter: after.rows, claimsBefore: before.claims, claimsAfter: after.claims,
        providerLaunches: { before: base.launches, after: seen.launches, visitorTurns: seen.launches - base.launches },
    };
}

async function runSmoke() {
    await captureRuntime();
    const skewMs = (vmEpoch() * 1000) - Date.now();
    const stamp = Date.now();
    const P = await provisionAdmin(MAIL.P), Q = await provisionAdmin(MAIL.Q);
    await waitNextTotpWindow();
    const cP = makeClient(await signInWithMfa(P), P), cQ = makeClient(await signInWithMfa(Q), Q);
    await cP.setupSupervisor(48);
    await cQ.setupSupervisor(48);
    assert.equal((await req(API + 'chat', { body: { hybrid: 'schedule', action: 'status' } })).status, 401, 'anonymous status must be refused');
    const rev = await publishReviewer(cP, 'pilot-region-' + stamp);
    const ref = { id: rev.id, revision: rev.revision };
    const record = ['Ajman', 'Mina', 'Al Ain'];
    const due = Date.now() + 25000;
    const mark = markIso(skewMs);
    await cP.approve({ model: MODEL, text: 'Region: Ajman\nSite: Mina\nBackup: Al Ain', fields: ['Region'], reviewers: [ref], timeZone: 'UTC', first: due, intervalMinutes: 15, limit: 1, policy: 'fixed' });
    const row = await waitForSlot(MAIL.P, 1, 150000);
    assert(['completed', 'unverified'].includes(row.state), 'pilot slot must reach a terminal state, got ' + row.state);
    recordAnswers('smoke.P', row.reviews.map(r => r.reply), ['Ajman'], record);
    const slot = receipts(row, [due]);
    assert(providerCount(mark).launches === 1, 'one reviewer dispatch must start exactly one provider task');
    const visitor = await visitorDenial(rev, {
        skewMs, approve: { model: MODEL, text: 'Region: Ajman\nSite: Mina', fields: ['Region'], reviewers: [ref], timeZone: 'UTC', first: Date.now() + 60000, intervalMinutes: 15, limit: 1, policy: 'fixed' },
    });
    assert.equal(visitor.providerLaunches.visitorTurns, 2, 'the two visitor turns must be the only provider tasks they cause');
    const other = await crossOwner(cQ, MAIL.P, 'smoke');
    assert.equal(await cP.adjust('clear', row.raw.version), null);
    const cleared = assertCleared(MAIL.P);
    const seen = providerCount(mark);
    results.checks.smoke = { skewMs, slot, provider: seen, visitor, crossOwner: other, cleared };
    log('smoke_complete', { skewMs, driftMs: slot[0].driftMs, inferenceMs: slot[0].inferenceMs, provider: seen, visitor, cleared });
}

async function runSetup() {
    await captureRuntime();
    const prior = loadPrivate();
    assert(!prior.T0, 'setup already ran for this project; use a fresh project with fresh volumes for a new run');
    const skewMs = (vmEpoch() * 1000) - Date.now();
    const accounts = { A: await loginAndEnroll(env.ADMIN_EMAIL, env.ADMIN_PASSWORD) };
    for (const k of ['T', 'X', 'C', 'D', 'I', 'J', 'E', 'G', 'B']) accounts[k] = await provisionAdmin(MAIL[k]);
    await waitNextTotpWindow();
    const tags = {}, clients = {};
    for (const [k, acct] of Object.entries(accounts)) {
        clients[k] = makeClient(await signInWithMfa(acct), acct);
        tags[k] = await clients[k].setupSupervisor(k === 'I' || k === 'J' ? 256 : 48);
    }
    assert.equal((await req(API + 'chat', { body: { hybrid: 'schedule', action: 'status' } })).status, 401, 'anonymous status must be refused');
    const stamp = Date.now();
    const ref = r => ({ id: r.id, revision: r.revision });
    const R = await publishReviewer(clients.A, 'r-region-' + stamp);
    const S = await publishReviewer(clients.A, 'r-site-' + stamp);
    const R1 = await publishReviewer(clients.E, 'r-rev1-' + stamp);
    const R2 = await publishReviewer(clients.G, 'r-rev2-' + stamp);
    const LONGR = await publishReviewer(clients.I, 'r-long-' + stamp, LONG);
    // Directed personas for the long fixed schedules. Without a field check
    // their timing does not depend on whether the model copies a value exactly.
    const REGION = 'Copy the value of the field labeled Region from the record. Output only the value, exactly as written, with no label and no other text.';
    const SITE = 'Copy the value of the field labeled Site from the record. Output only the value, exactly as written, with no label and no other text.';
    const DR = await publishReviewer(clients.T, 'r-directed-region-' + stamp, REGION);
    const DS = await publishReviewer(clients.T, 'r-directed-site-' + stamp, SITE);

    // Slot times are chosen for the phase order below (setup, slot1, interrupt,
    // revoke, conditionals, slot2, expiry, final), about 33 minutes in all:
    // - T and A keep the real 15-minute cadence; their second slots fall while
    //   the `conditionals` phase only waits for the missed slot of D.
    // - X runs its first slot in `slot1`; its second slot must still be in the
    //   future when `slot2` stops Frontbase, and its expiry is what `expiry` waits for.
    // - B's first slot and its whole five-minute window pass while B is paused
    //   and before `slot2` resumes it; its second slot falls due only after the
    //   host has been restarted past the expiry of X.
    const T0 = Date.now();
    const firstT = T0 + 1 * MIN, firstA = T0 + 2 * MIN, firstX = T0 + 5.5 * MIN, firstB = T0 + 12 * MIN;
    // T: three eligible slots across three Frontbase restarts. No exact-field
    // check, so its states depend only on the scheduler.
    const sT0 = await clients.T.approve({ model: MODEL, text: 'Region: Tokyo\nSite: Osaka\nBackup: Kyoto', reviewers: [ref(DR), ref(DS)], timeZone: 'UTC', first: firstT, intervalMinutes: 15, limit: 3, policy: 'fixed' });
    // A: two slots with a PostgreSQL and Frontbase restart in between, with the
    // exact-field check on (one field per reviewer).
    const sA0 = await clients.A.approve({
        model: MODEL, text: 'Region: Kuwait\nSite: Hawalli\nBackup: Salmiya', fields: ['Region', 'Site'],
        reviewers: [ref(DR), ref(DS)], timeZone: 'Asia/Kuwait', first: firstA, intervalMinutes: 15, limit: 2, policy: 'fixed',
    });
    // X: Frontbase is stopped before slot 2 and restarted only after expires.
    const sX0 = await clients.X.approve({
        model: MODEL, text: 'Region: EXPIRY_SENTINEL_99\nSite: Muscat',
        reviewers: [ref(DR)], timeZone: 'UTC', first: firstX, intervalMinutes: 15, limit: 2, policy: 'fixed',
    });
    // B: slot 1 is missed while paused. Slot 2 then runs with used < limit, so
    // next moves past expires. This is the state the b1bc44e guard must expire.
    const sB0 = await clients.B.approve({ model: MODEL, text: 'Region: Beirut\nSite: Byblos', reviewers: [ref(DR)], timeZone: 'UTC', first: firstB, intervalMinutes: 15, limit: 2, policy: 'fixed' });
    assert.equal(sB0.state, 'ready');
    // The approval answers `ready`; the pause is what makes the schedule paused.
    const sBpaused = await clients.B.adjust('pause', sB0.version);
    for (const [name, s] of [['T', sT0], ['A', sA0], ['X', sX0], ['B', sBpaused]]) {
        assert.equal(s.state, name === 'B' ? 'paused' : 'ready', name + ' after approval' + (name === 'B' ? ' and pause' : ''));
        assert.equal(s.used, 0);
    }
    assert.equal(sT0.expires - sT0.next, 30 * MIN + 5 * MIN, 'T expires five minutes after its third slot');
    assert.equal(sA0.expires - sA0.next, 15 * MIN + 5 * MIN, 'A expires five minutes after its second slot');
    assert.equal(sB0.expires - sB0.next, 15 * MIN + 5 * MIN, 'B expires five minutes after its second slot');

    savePrivate({
        T0, skewMs, firstT, firstA, firstX, firstB,
        expiresA: sA0.expires, expiresX: sX0.expires, expiresB: sB0.expires,
        accounts, tags, cookies: {}, reviewers: { R, S, R1, R2, LONG: LONGR, DR, DS }, markStart: markIso(skewMs),
        record: { A: ['Kuwait', 'Hawalli', 'Salmiya'], T: ['Tokyo', 'Osaka', 'Kyoto'], X: ['EXPIRY_SENTINEL_99', 'Muscat'], B: ['Beirut', 'Byblos'] },
    });
    results.environment = {
        skewMs, containers: { frontbase: containerStart('frontbase'), postgres: containerStart('postgres'), frontagent: containerStart('frontagent') },
        threadsConfigured: results.threads, context: results.context, cacheRamMiB: results.cacheRamMiB,
    };
    results.plans = {
        T: { slots: [firstT, firstT + 15 * MIN, firstT + 30 * MIN].map(t => new Date(t).toISOString()), expiresUtc: new Date(sT0.expires).toISOString(), exactFieldCheck: false },
        A: { slots: [firstA, firstA + 15 * MIN].map(t => new Date(t).toISOString()), expiresUtc: new Date(sA0.expires).toISOString(), exactFieldCheck: true },
        X: { slots: [firstX, firstX + 15 * MIN].map(t => new Date(t).toISOString()), expiresUtc: new Date(sX0.expires).toISOString(), exactFieldCheck: false },
        B: { slots: [firstB, firstB + 15 * MIN].map(t => new Date(t).toISOString()), expiresUtc: new Date(sB0.expires).toISOString(), exactFieldCheck: false, pausedAtApproval: true },
    };
    log('setup_complete', { T0Utc: new Date(T0).toISOString(), skewMs, ...Object.fromEntries(Object.entries(results.plans).map(([k, v]) => [k + 'SlotsUtc', v.slots])) });
}

async function runSlot1() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const A = await clientFor('A', priv), X = await clientFor('X', priv), T = await clientFor('T', priv);
    // Slot 1 of T runs while no client is connected at all.
    const t1 = await waitForSlot(MAIL.T, 1, 300000);
    recordAnswers('T.slot1', t1.reviews.map(r => r.reply), ['Tokyo', 'Osaka'], priv.record.T, false);

    const a1 = await waitForStateInDb(env.ADMIN_EMAIL, r => r.used >= 1 && r.state !== 'running', 300000, 500);
    await waitUntil(priv.firstA + 45000, 'A slot 1');
    const sA1 = await A.status();
    assert.equal(sA1.used, 1, 'A slot 1 used');
    // With the exact-field check on, a withheld reply ends the schedule as
    // `unverified` instead of leaving it `ready`. Both are scheduling outcomes.
    assert.ok(['ready', 'unverified'].includes(sA1.state), 'A slot 1 must leave the schedule ready, or unverified when a reply is withheld, got ' + sA1.state);
    recordAnswers('A.slot1', sA1.reviews.map(r => r.reply), ['Kuwait', 'Hawalli'], priv.record.A);
    results.exercises.A_slot1 = { ...snap(sA1), receipts: receipts(sA1, [priv.firstA]) };

    // Restart both PostgreSQL and Frontbase between the first and second slots.
    const requestedAt = new Date().toISOString();
    compose('restart', 'postgres');
    compose('restart', 'frontbase');
    await waitForHealth();
    const healthyAt = new Date().toISOString();
    recordRestart('between slot 1 and slot 2 of A and T', ['postgres', 'frontbase']);
    results.exercises.restart_postgres_and_frontbase = {
        requestedAt, healthyAt, postgresStartedAt: containerStart('postgres'), frontbaseStartedAt: containerStart('frontbase'),
    };
    log('restarted_postgres_and_frontbase', results.exercises.restart_postgres_and_frontbase);

    const sAPersist = await A.status();
    assert.equal(sAPersist.used, 1, 'A slot 1 must persist across the PostgreSQL restart');
    assert.deepEqual(sAPersist.reviews.map(r => r.reply), sA1.reviews.map(r => r.reply), 'A reviews must persist');
    assert.equal(sAPersist.next, sA1.next, 'A next must persist');
    results.exercises.A_after_pg_and_app_restart = snap(sAPersist);
    const tRow = dbRow(MAIL.T);
    assert.equal(tRow.used, 1, 'T slot 1 must persist across the restart');
    assert.equal(tRow.state, 'ready');
    results.exercises.T_slot1 = { ...snap(tRow), receipts: receipts(tRow, [priv.firstT, priv.firstT + 15 * MIN, priv.firstT + 30 * MIN]) };

    const x1 = await waitForSlot(MAIL.X, 1, 300000);
    recordAnswers('X.slot1', x1.reviews.map(r => r.reply), ['EXPIRY_SENTINEL_99'], priv.record.X, false);
    results.exercises.X_slot1 = { ...snap(x1), receipts: receipts(x1, [priv.firstX, priv.firstX + 15 * MIN]) };
    log('slot1_complete', {
        tDriftMs: results.exercises.T_slot1.receipts[0].driftMs, aDriftMs: results.exercises.A_slot1.receipts[0].driftMs,
        xDriftMs: results.exercises.X_slot1.receipts[0].driftMs,
    });
}

const CONDITIONS = {
    C1: { policy: 'finish-on-agreement', text: 'Region: Amman\nSite: Amman\nBackup: Aqaba', agree: true },
    C2: { policy: 'pause-on-difference', text: 'Region: Manama\nSite: Riffa\nBackup: Muharraq', agree: false },
    C3: { policy: 'pause-on-difference', text: 'Region: Riyadh\nSite: Riyadh\nBackup: Jeddah', agree: true },
    C4: { policy: 'finish-on-agreement', text: 'Region: Cairo\nSite: Giza\nBackup: Luxor', agree: false },
};
async function runConditionals() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const C = await clientFor('C', priv), D = await clientFor('D', priv);
    const ref = r => ({ id: r.id, revision: r.revision });

    // D is approved and paused across its whole five-minute start window.
    const firstD = Date.now() + 60000;
    const sD0 = await D.approve({
        model: MODEL, text: 'Region: Doha\nSite: Lusail\nBackup: XOWNER_SENTINEL_51', fields: ['Region'],
        reviewers: [ref(priv.reviewers.R)], timeZone: 'UTC', first: firstD, intervalMinutes: 15, limit: 2, policy: 'fixed',
    });
    const paused = await D.adjust('pause', sD0.version);
    assert.equal(paused.state, 'paused');
    Object.assign(priv, { firstD, pausedDVersion: paused.version, dExpires: sD0.expires });
    savePrivate(priv);
    log('approved_and_paused_D', { firstDUtc: new Date(firstD).toISOString(), windowEndUtc: new Date(firstD + 5 * MIN).toISOString() });

    // Another administrator, with no schedule of their own, cannot touch D's.
    results.checks.crossOwnerWithoutSchedule = await crossOwner(C, MAIL.D, 'C-without-schedule');
    // A visitor cannot obtain a schedule from the published reviewer either.
    results.checks.visitorScheduling = await visitorDenial(priv.reviewers.R, {
        skewMs: priv.skewMs,
        approve: { model: MODEL, text: 'Region: Kuwait\nSite: Hawalli', fields: ['Region'], reviewers: [ref(priv.reviewers.R)], timeZone: 'UTC', first: Date.now() + 60000, intervalMinutes: 15, limit: 1, policy: 'fixed' },
    });
    log('visitor_scheduling_denied', results.checks.visitorScheduling);

    for (const [label, c] of Object.entries(CONDITIONS)) {
        const due = Date.now() + 20000, mark = markIso(priv.skewMs);
        await C.approve({ model: MODEL, text: c.text, fields: ['Region', 'Site'], reviewers: [ref(priv.reviewers.R), ref(priv.reviewers.S)], timeZone: 'UTC', first: due, intervalMinutes: 15, limit: 2, policy: c.policy });
        if (label === 'C1') results.checks.crossOwnerWithOwnSchedule = await crossOwner(C, MAIL.D, 'C-with-own-schedule');
        const row = await waitForSlot(MAIL.C, 1, 180000);
        const cur = await C.status();
        const replies = cur.reviews.map(r => r.reply);
        const values = c.text.split('\n').map(l => l.split(': ')[1]);
        const answer = recordAnswers(label, replies, values.slice(0, 2), values);
        const expectedState = conditionalState(c.policy, replies);
        assert.equal(cur.state, expectedState, label + ' must apply ' + c.policy + ' to the observed replies, got ' + cur.state);
        assert.equal(cur.used, 1, label + ' used');
        results.exercises[label] = { ...snap(cur), policy: c.policy, designedAgreement: c.agree, observedAgreement: replies[0]?.trim() === replies[1]?.trim(), asDesigned: answer.exact && (replies[0]?.trim() === replies[1]?.trim()) === c.agree, receipts: receipts(cur, [due, due + 15 * MIN]), dispatches: providerCount(mark).launches };
        const cleared = ['ready', 'paused'].includes(cur.state) ? await C.adjust('cancel', cur.version) : cur;
        assert.equal(await C.adjust('clear', cleared.version), null);
        results.exercises[label].cleared = assertCleared(MAIL.C);
        log('done_' + label, { state: cur.state, observedAgreement: results.exercises[label].observedAgreement, asDesigned: results.exercises[label].asDesigned, used: cur.used });
    }
    // The window has closed while D stayed paused: exactly one slot is skipped.
    const d = await waitForStateInDb(MAIL.D, r => r.events.some(e => /skipped 1 missed/.test(e.event)), 360000, 1000);
    assert.equal(d.state, 'paused', 'D must stay paused');
    assert.equal(d.used, 0, 'a skipped slot must not count as used');
    assert.equal(d.nextMs, priv.firstD + 15 * MIN, 'D must move to the next interval');
    assert.equal(d.events.filter(e => /skipped/.test(e.event)).length, 1, 'exactly one missed slot is recorded');
    results.exercises.D_paused_across_window = snap(d);
    log('D_skipped_one_slot_while_paused', { nextUtc: d.next, expiresUtc: d.expires });
}

async function runInterrupt() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const I = await clientFor('I', priv), J = await clientFor('J', priv);
    const long = { id: priv.reviewers.LONG.id, revision: priv.reviewers.LONG.revision };

    // 1. Cancel while the model is generating.
    const markCancel = markIso(priv.skewMs);
    await I.approve({
        model: MODEL, text: 'CANCEL_SENTINEL: Explain all aspects of urban transit reliability across 10 numbered paragraphs with examples.',
        reviewers: [long], timeZone: 'UTC', first: Date.now() + 20000, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    const runningI = await waitForStateInDb(MAIL.I, r => r.state === 'running', 120000, 100);
    const dispatchedI = await waitForDispatch(markCancel, 1, 30000);
    const cancelAt = new Date().toISOString();
    const cancelled = await I.adjust('cancel', runningI.raw.version);
    assert.equal(cancelled.state, 'cancelled', 'expected cancelled during running inference');
    assert.deepEqual(cancelled.reviews, []);
    await wait(15000);
    const afterI = dbRow(MAIL.I);
    assert.equal(afterI.state, 'cancelled', 'late inference must not overwrite the cancelled state');
    assert.equal(afterI.hasText, false, 'a cancelled schedule must drop its text');
    assert.deepEqual(afterI.reviews, []);
    results.checks.cancelDuringInference = {
        claimUtc: runningI.events.find(e => /^claimed /.test(e.event))?.at, providerHadTaskAtCancel: dispatchedI.launches, cancelSentAt: cancelAt,
        finalDbState: afterI.state, hasText: afterI.hasText, reviewsCount: afterI.reviews.length,
        provider: providerCount(markCancel), events: afterI.events.map(({ at, event }) => ({ at, event })),
    };
    assert.equal(await I.adjust('clear', afterI.raw.version), null);
    results.checks.cancelDuringInference.cleared = assertCleared(MAIL.I);
    log('done_cancel_during_inference', results.checks.cancelDuringInference);

    // 2. Crash after a durable claim. A claimed slot with no process stays
    //    `running` until its deadline, then the restarted host timer marks it
    //    interrupted. The claim stays counted and is never dispatched again.
    const markCrash = markIso(priv.skewMs);
    await J.approve({
        model: MODEL, text: 'CRASH_SENTINEL: Describe 12 detailed architectural tradeoffs in distributed storage with concrete formulas.',
        reviewers: [long], timeZone: 'UTC', first: Date.now() + 20000, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    const runningJ = await waitForStateInDb(MAIL.J, r => r.state === 'running', 120000, 100);
    await waitForDispatch(markCrash, 1, 30000);
    const claimMs = runningJ.events.find(e => /^claimed /.test(e.event)).atMs;
    const stopAt = new Date().toISOString();
    compose('stop', '-t', '1', 'frontbase');
    const stoppedProvider = providerCount(markCrash);
    await wait(5000);
    const markRestart = markIso(priv.skewMs);
    compose('start', 'frontbase');
    await waitForHealth();
    const healthyAt = new Date().toISOString();
    recordRestart('crash after a durable claim (J)', ['frontbase']);
    const dangling = dbRow(MAIL.J);
    assert.equal(dangling.state, 'running', 'the claimed slot is still marked running right after the restart');
    const interrupted = await waitForStateInDb(MAIL.J, r => r.state === 'interrupted', 150000, 1000);
    const observedAt = Date.now();
    assert.equal(interrupted.used, 1, 'the claimed run stays counted, so nothing is replayed');
    assert.equal(interrupted.hasText, false, 'an interrupted row must drop its text');
    assert.deepEqual(interrupted.reviews, []);
    await wait(20000);
    const late = providerCount(markRestart);
    assert.equal(late.launches, 0, 'no inference task may start at the provider after the crash');
    results.checks.interruptionAfterClaim = {
        claimUtc: new Date(claimMs).toISOString(), stoppedAt: stopAt, restartedHealthyAt: healthyAt, frontbaseStartedAt: containerStart('frontbase'),
        deadlineUtc: new Date(interrupted.raw.deadline ?? claimMs + 60000).toISOString(),
        interruptedObservedUtc: new Date(observedAt).toISOString(),
        afterDeadlineMs: observedAt - (interrupted.raw.deadline ?? claimMs + 60000),
        finalDbState: interrupted.state, used: interrupted.used, hasText: interrupted.hasText, reviewsCount: interrupted.reviews.length,
        providerAtCrash: stoppedProvider, providerAfterRestart: late, events: interrupted.events.map(({ at, event }) => ({ at, event })),
    };
    const j = await clientFor('J', priv);
    assert.equal(await j.adjust('clear', interrupted.raw.version), null);
    results.checks.interruptionAfterClaim.cleared = assertCleared(MAIL.J);
    log('done_interruption_after_claim', results.checks.interruptionAfterClaim);
}

async function runRevoke() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const E = await clientFor('E', priv), G = await clientFor('G', priv);
    const { R1, R2 } = priv.reviewers;

    // A new published reviewer revision invalidates an approved schedule before any dispatch.
    await E.approve({
        model: MODEL, text: 'Region: Rabat\nSite: Fes', fields: ['Region'],
        reviewers: [{ id: R1.id, revision: R1.revision }], timeZone: 'UTC',
        first: Date.now() + 10 * MIN, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    const draft = await E.ok(R1.path, { version: R1.version, profile: { visitor_instructions: 'Changed ' + VERBATIM, visitor_runtime: 'docker' } }, 'PUT');
    await E.ok(R1.path, { version: draft.revisionState.version, action: 'publish' }, 'POST');
    const revoked = await E.status();
    assert.equal(revoked.state, 'revoked', 'a changed reviewer revision must revoke the schedule');
    assert.deepEqual(revoked.reviews, []);
    assert.equal(revoked.used, 0);
    assert(!JSON.stringify(revoked).includes('Rabat'), 'a revoked schedule must drop its text');
    assert.equal(await E.adjust('clear', revoked.version), null);
    results.checks.reviewerRevisionRevocation = { state: revoked.state, used: revoked.used, cleared: assertCleared(MAIL.E) };

    // A password change invalidates the owner's session and the grant before the slot.
    const firstG = Date.now() + 75000;
    await G.approve({
        model: MODEL, text: 'Region: PW_SENTINEL_77\nSite: Tripoli', fields: ['Region'],
        reviewers: [{ id: R2.id, revision: R2.revision }], timeZone: 'UTC',
        first: firstG, intervalMinutes: 15, limit: 1, policy: 'fixed',
    });
    await waitNextTotpWindow();
    const markG = markIso(priv.skewMs);
    const pwRes = await req('/api/account/password/', {
        body: { currentPassword: priv.accounts.G.password, newPassword: randomBytes(16).toString('hex') },
        cookie: G.cookie,
        headers: { 'x-frontbase-authenticator-code': totp(priv.accounts.G.secret) },
    });
    assert.equal(pwRes.status, 200);
    const changedAt = Date.now();
    assert(changedAt < firstG - 5000, 'the password must change before the slot is due');
    assert.equal((await G.scheduleRaw({ action: 'status' })).status, 401, 'the old session must be refused');
    const revokedG = await waitForStateInDb(MAIL.G, r => r.state === 'revoked', 120000, 1000);
    const observed = Date.now();
    const revokedEvent = revokedG.events.find(e => e.event === 'revoked');
    assert.equal(revokedG.used, 0, 'no dispatch may happen after the password change');
    assert.equal(revokedG.hasText, false);
    assert(!dbRaw(MAIL.G).includes('PW_SENTINEL_77'), 'the sentinel must be absent after revocation');
    assert.equal(providerCount(markG).launches, 0, 'the provider must not be called for a revoked schedule');
    results.checks.credentialRevocation = {
        passwordChangedUtc: new Date(changedAt).toISOString(), dueUtc: new Date(firstG).toISOString(), revokedEventUtc: revokedEvent?.at ?? null,
        afterDueMs: revokedEvent ? Date.parse(revokedEvent.at) - firstG : null, oldSessionStatus: 401,
        state: revokedG.state, used: revokedG.used, hasText: revokedG.hasText, sentinelAbsent: true, providerLaunches: 0,
    };
    log('done_revoke', { ...results.checks.reviewerRevisionRevocation, ...results.checks.credentialRevocation });
}

async function runSlot2() {
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const A = await clientFor('A', priv), D = await clientFor('D', priv), X = await clientFor('X', priv), B = await clientFor('B', priv);
    const expectedSlot2A = priv.firstA + 15 * MIN;
    await waitForSlot(MAIL.T, 2, 600000);
    await waitForStateInDb(env.ADMIN_EMAIL, r => r.used >= 2 && r.state !== 'running', 600000, 500);
    await waitUntil(expectedSlot2A + 45000, 'A slot 2');
    // A completed and cleared two slots in an earlier pass of this phase can
    // be resumed from here: nothing is repeated and nothing is counted twice.
    const sA2 = await A.status();
    if (!sA2) assert(results.exercises.A_slot2_final?.cleared, 'A has no schedule and no recorded completion of its second slot');
    assert.equal(sA2.used, 2, 'A slot 2 used');
    assert.ok(['completed', 'unverified'].includes(sA2.state), 'A slot 2 must complete the schedule, or leave it unverified when a reply is withheld, got ' + sA2.state);
    recordAnswers('A.slot2', sA2.reviews.map(r => r.reply), ['Kuwait', 'Hawalli'], priv.record.A);
    const dbA = dbRow(env.ADMIN_EMAIL);
    assert.equal(dbA.hasText, false, 'a completed schedule must erase its prompt text');
    results.exercises.A_slot2_final = { ...snap(sA2), receipts: receipts(dbA, [priv.firstA, expectedSlot2A]), hasTextInDb: dbA.hasText };
    assert.equal(await A.adjust('clear', sA2.version), null);
    results.exercises.A_slot2_final.cleared = assertCleared(env.ADMIN_EMAIL);

    const t2 = dbRow(MAIL.T);
    assert.equal(t2.used, 2, 'T slot 2 used');
    assert.equal(t2.state, 'ready', 'T slot 2 state');
    assert.equal(t2.nextMs, priv.firstT + 30 * MIN, 'T must point at its third slot');
    recordAnswers('T.slot2', t2.reviews.map(r => r.reply), ['Tokyo', 'Osaka'], priv.record.T, false);
    results.exercises.T_slot2 = { ...snap(t2), receipts: receipts(t2, [priv.firstT, priv.firstT + 15 * MIN, priv.firstT + 30 * MIN]) };

    // D: one slot skipped while paused. A stale version is refused; a fresh
    // resume succeeds; cancel and clear remove results and activity.
    const d = await D.status();
    assert.equal(d.state, 'paused');
    assert.equal(d.used, 0);
    assert.equal(msOf(d.next), priv.firstD + 15 * MIN);
    const stale = await D.scheduleRaw({ action: 'resume', version: priv.pausedDVersion });
    assert.equal(stale.status, 409, 'a stale version must be refused');
    await stale.text();
    assert.equal((await D.status()).state, 'paused', 'a refused stale control must change nothing');
    const resumed = await D.adjust('resume', d.version);
    assert.equal(resumed.state, 'ready');
    const cancelled = await D.adjust('cancel', resumed.version);
    assert.equal(cancelled.state, 'cancelled');
    assert.equal(await D.adjust('clear', cancelled.version), null);
    results.exercises.D_paused_missed_slot = { ...snap(d), staleResumeStatus: stale.status, resumedState: resumed.state, cancelledState: cancelled.state, cleared: assertCleared(MAIL.D) };
    log('done_D_pause_miss_resume_cancel_clear', { skippedToUtc: d.next });

    // Resume B well before its second slot. It stays ready while the host is
    // stopped and runs that slot after the restart with used < limit.
    const bPaused = dbRow(MAIL.B);
    assert.equal(bPaused.state, 'paused');
    assert.equal(bPaused.used, 0, 'B must have missed its first slot while paused');
    assert.equal(bPaused.nextMs, priv.firstB + 15 * MIN, 'B must point at its second slot');
    assert.equal((await B.adjust('resume', bPaused.raw.version)).state, 'ready');

    // Stop Frontbase before X slot 2. It is restarted only after X expires.
    const sXPre = await X.status();
    assert.equal(sXPre.state, 'ready');
    assert.equal(sXPre.used, 1);
    assert(Date.now() < msOf(sXPre.next) - 5000, 'must stop frontbase before X slot 2: now=' + new Date().toISOString() + ' next=' + sXPre.next);
    compose('stop', 'frontbase');
    results.exercises.X_host_stopped = { stoppedAtUtc: new Date().toISOString(), slot2XUtc: sXPre.next, expiresXUtc: sXPre.expires };
    log('stopped_frontbase_before_X_slot2', results.exercises.X_host_stopped);
}

async function runExpiry() {
    const priv = loadPrivate();
    await waitUntil(priv.expiresX + 5000, 'past X expires while frontbase is stopped');
    compose('start', 'frontbase');
    await waitForHealth();
    recordRestart('after X expired while Frontbase was stopped', ['frontbase']);
    // Do not call X.status(): the restarted host timer alone must expire it.
    const row = await waitForStateInDb(MAIL.X, r => r.state === 'expired', 90000, 1000);
    const rawVal = dbRaw(MAIL.X);
    assert.equal(row.used, 1, 'the missed slot must not run and must not count');
    assert.equal(row.hasText, false, 'an expired row must erase its prompt text');
    assert(!rawVal.includes('EXPIRY_SENTINEL_99'), 'the sentinel must be absent after expiry');
    assert.deepEqual(row.reviews, []);
    const expiredEvent = row.events.find(e => e.event === 'expired');
    results.checks.expiryWhileHostStopped = {
        startedAtUtc: containerStart('frontbase'), expiresUtc: new Date(priv.expiresX).toISOString(), expiredEventUtc: expiredEvent?.at ?? null,
        afterExpiryMs: expiredEvent ? expiredEvent.atMs - priv.expiresX : null,
        state: row.state, used: row.used, limit: row.limit, hasText: row.hasText, sentinelAbsentInDb: true,
        events: row.events.map(({ at, event }) => ({ at, event })),
    };
    log('done_X_expired_after_restart', results.checks.expiryWhileHostStopped);

    // B was resumed before the stop. Its second slot now runs with used < limit,
    // so `next` ends up after `expires`: the state the b1bc44e guard must expire.
    const b2 = await waitForSlot(MAIL.B, 1, 600000);
    assert.equal(b2.state, 'ready', 'B slot 2 must leave the schedule ready because used < limit');
    assert.equal(b2.used, 1);
    assert(b2.nextMs > b2.expiresMs, 'B must reproduce next > expires');
    assert.equal(b2.nextMs - b2.expiresMs, 10 * MIN, 'next must be one interval past expires');
    recordAnswers('B.slot2', b2.reviews.map(r => r.reply), ['Beirut'], priv.record.B, false);
    // B's first slot was skipped while paused, so its first claim is its second slot.
    results.exercises.B_next_after_expires = { ...snap(b2), receipts: receipts(b2, [priv.firstB + 15 * MIN], 2), nextAfterExpires: true };
    log('done_B_slot2_next_after_expires', { nextUtc: b2.next, expiresUtc: b2.expires, expiresInMs: b2.expiresMs - Date.now() });
}

async function runFinal() {
    const priv = loadPrivate();
    // The host is running. `expires` passes while `time < next`, the exact
    // condition the b1bc44e guard added to processKey.
    const bBefore = dbRow(MAIL.B);
    assert.equal(bBefore.state, 'ready', 'B must still be ready while the host is up');
    assert(Date.now() < bBefore.expiresMs, 'the final phase must start before B expires');
    await waitUntil(priv.expiresB + 1000, 'B expires');
    const expired = await waitForStateInDb(MAIL.B, r => r.state === 'expired', 90000, 500);
    const expiredEvent = expired.events.find(e => e.event === 'expired');
    const afterExpiryMs = expiredEvent ? expiredEvent.atMs - priv.expiresB : null;
    assert(afterExpiryMs !== null && afterExpiryMs >= 0 && afterExpiryMs < 60000, 'B must expire within one scan of expires, took ' + afterExpiryMs + ' ms');
    assert.equal(expired.used, 1, 'expiry must not add a run');
    assert.equal(expired.hasText, false, 'the expired row must erase its prompt text');
    assert.deepEqual(expired.reviews, []);
    assert(!dbRaw(MAIL.B).includes('Beirut'), 'the expired input must be gone');
    assert.equal(expired.nextMs, priv.firstB + 30 * MIN, 'next stays after expires');
    results.checks.expiryWhenNextAfterExpires = {
        nextUtc: expired.next, expiresUtc: expired.expires, nextAfterExpires: true, hostRunningSinceUtc: containerStart('frontbase'),
        expiredEventUtc: expiredEvent?.at ?? null, afterExpiryMs,
        state: expired.state, used: expired.used, hasText: expired.hasText, events: expired.events.map(({ at, event }) => ({ at, event })),
    };
    log('done_B_expired_on_time_with_next_after_expires', results.checks.expiryWhenNextAfterExpires);

    // T slot 3: the third eligible slot, after three Frontbase restarts.
    const slot3 = priv.firstT + 30 * MIN;
    await waitForSlot(MAIL.T, 3, 900000);
    await waitUntil(slot3 + 45000, 'T slot 3');
    const t = dbRow(MAIL.T);
    assert.equal(t.used, 3, 'T must run three slots');
    assert.equal(t.state, 'completed', 'T must complete on its third slot');
    assert.equal(t.hasText, false, 'a completed schedule must erase its prompt text');
    recordAnswers('T.slot3', t.reviews.map(r => r.reply), ['Tokyo', 'Osaka'], priv.record.T, false);
    const rec = receipts(t, [priv.firstT, priv.firstT + 15 * MIN, slot3]);
    const intervals = rec.slice(1).map((r, i) => Date.parse(r.claimedUtc) - Date.parse(rec[i].claimedUtc));
    assert(intervals.every(ms => Math.abs(ms - 15 * MIN) < 90000), 'T must keep real 15-minute intervals: ' + JSON.stringify(intervals));
    assert(rec.every(r => Math.abs(r.driftMs) < 60000), 'each T slot must be claimed within one scan of its due time');
    results.exercises.T_three_slots = { ...snap(t), receipts: rec, claimIntervalsMs: intervals, restarts: results.restarts, hasTextInDb: t.hasText };

    // Clearing removes results and activity.
    await waitNextTotpWindow();
    const T = await clientFor('T', priv);
    const before = dbRow(MAIL.T);
    assert((before.reviews || []).length >= 1, 'a completed schedule keeps its results until cleared');
    assert.equal(await T.adjust('clear', before.raw.version), null);
    results.exercises.T_three_slots.cleared = assertCleared(MAIL.T);
    assert.equal((await T.status()), null, 'status must report no schedule after clear');

    // Every provider task must be accounted for: one per reviewer per claimed
    // slot, the measured number for each conditional case, the two interrupted
    // dispatches, the two visitor turns, and nothing else.
    const count = (key, reviewers) => (results.exercises[key]?.receipts.length ?? 0) * reviewers;
    let expected = 2 + count('T_three_slots', 2) + count('A_slot2_final', 2) + count('X_slot1', 1) + count('B_next_after_expires', 1);
    for (const label of ['C1', 'C2', 'C3', 'C4', 'C1_redo', 'C2_redo', 'C3_redo', 'C4_redo']) {
        expected += results.exercises[label]?.dispatches ?? 0;
    }
    expected += (results.checks.cancelDuringInference?.providerHadTaskAtCancel ?? 0) + (results.checks.interruptionAfterClaim?.providerAtCrash.launches ?? 0);
    const total = providerCount(priv.markStart);
    results.checks.providerTotals = { expectedLaunches: expected, observed: total };
    assert.equal(total.launches, expected, 'every provider task must be an approved dispatch');
    const answers = results.modelAnswers;
    const checked = answers.filter(a => a.exactFieldCheck);
    // Count the entries that hold a competing value; an empty list is not one.
    const withCompeting = list => list.filter(a => (a.competing || []).length > 0).length;
    // With the exact-field check on, a competing value is never delivered.
    assert.equal(withCompeting(checked), 0, 'a schedule with the exact-field check delivered a competing value');
    results.summary = {
        slotsClaimed: answers.length, exactAnswerSets: answers.filter(a => a.exact).length, competingDelivered: withCompeting(answers),
        withExactFieldCheck: checked.length, competingDeliveredWithExactFieldCheck: 0,
        withoutExactFieldCheck: answers.length - checked.length, competingDeliveredWithoutExactFieldCheck: withCompeting(answers.filter(a => !a.exactFieldCheck)),
        conditionalCasesAsDesigned: ['C1', 'C2', 'C3', 'C4'].filter(l => results.exercises[l]?.asDesigned).length,
        providerTasks: total, restarts: results.restarts,
    };
    log('final_complete', { ...results.summary, ...total });
}

async function runRedo() {
    assert(CONDITIONS[CASE], 'Pass --case C1, C2, C3 or C4');
    const priv = loadPrivate();
    await waitNextTotpWindow();
    const C = await clientFor('C', priv);
    const ref = r => ({ id: r.id, revision: r.revision });
    const c = CONDITIONS[CASE];
    const due = Date.now() + 20000, mark = markIso(priv.skewMs);
    await C.approve({ model: MODEL, text: c.text, fields: ['Region', 'Site'], reviewers: [ref(priv.reviewers.R), ref(priv.reviewers.S)], timeZone: 'UTC', first: due, intervalMinutes: 15, limit: 2, policy: c.policy });
    await waitForSlot(MAIL.C, 1, 180000);
    const cur = await C.status();
    const replies = cur.reviews.map(r => r.reply);
    const values = c.text.split('\n').map(l => l.split(': ')[1]);
    recordAnswers(CASE + '.redo', replies, values.slice(0, 2), values);
    assert.equal(cur.state, conditionalState(c.policy, replies), CASE + ' must apply its policy to the observed replies');
    const agreed = replies[0]?.trim() === replies[1]?.trim();
    results.exercises[CASE + '_redo'] = { ...snap(cur), policy: c.policy, designedAgreement: c.agree, observedAgreement: agreed, asDesigned: agreed === c.agree && replies[0] === values[0], receipts: receipts(cur, [due]), dispatches: providerCount(mark).launches };
    const cleared = ['ready', 'paused'].includes(cur.state) ? await C.adjust('cancel', cur.version) : cur;
    await C.adjust('clear', cleared.version);
    assertCleared(MAIL.C);
    log('done_' + CASE + '_redo', { state: cur.state, asDesigned: results.exercises[CASE + '_redo'].asDesigned });
}

async function main() {
    const run = {
        smoke: [runSmoke], setup: [runSetup], slot1: [runSlot1], conditionals: [runConditionals], interrupt: [runInterrupt],
        revoke: [runRevoke], slot2: [runSlot2], expiry: [runExpiry], final: [runFinal], redo: [runRedo],
        // `interrupt` and `revoke` count provider tasks and must run while no
        // fixed schedule is due, so they precede `conditionals`.
        all: [runSetup, runSlot1, runInterrupt, runRevoke, runConditionals, runSlot2, runExpiry, runFinal],
    }[PHASE];
    if (!run) throw Error('Unknown --phase: ' + PHASE);
    for (const step of run) await step();
    results.finishedAt = new Date().toISOString();
    persist();
    log('PHASE_COMPLETE', { phase: PHASE });
}

main().catch(err => {
    results.errors.push({ phase: PHASE, at: new Date().toISOString(), error: err.stack || String(err) });
    results.finishedAt = new Date().toISOString();
    persist();
    console.error('ITEM2_FAILED:', err);
    process.exit(1);
});
