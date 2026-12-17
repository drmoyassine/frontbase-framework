// Run via test-frontagent-profiles.mjs --catalog. The in-memory backend only
// supplies a published profile. No model-selected action reaches that backend.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fork } from 'node:child_process';
import { installPolicy } from './frontagent-catalog-policies.mjs';

// Release the Vite build graph, backend and fixture database before loading weights.
export function prepare() {
    return new Promise((resolve, reject) => {
        const proc = fork(process.argv[1], [...process.argv.slice(2), '--prepare-catalog'], { serialization: 'advanced' });
        let output;
        proc.once('message', data => { output = data; });
        proc.once('error', reject);
        proc.once('exit', code => code === 0 && output ? resolve(output) : reject(new Error('Catalog build failed')));
    });
}

export async function publishFixture() {
    const { createApiApp } = await import('../packages/backend/dist/api/app.js');
    const { migrateUp } = await import('../packages/backend/dist/db/migrations.js');
    const { sqliteRunner } = await import('../packages/backend/node_modules/@frontbase/edge-infra/dist/index.js');
    const db = sqliteRunner(':memory:');
    await migrateUp(db);
    const app = await createApiApp({
        makeRunner: async () => db,
        sessionSecret: 'offline-catalog-fixture-01234567890123456789',
        resolvePrincipal: async () => ({ user: { id: 'bench', role: 'owner' }, tenant: '_root' }),
    });
    const origin = 'http://localhost';
    const url = origin + '/api/edge-workspace-models/profile';
    const get = async (suffix = '') => (await app.fetch(new Request(url + suffix))).json();
    const { defaultPrompt, tools } = await get('?catalogue=1');
    assert.match(defaultPrompt, /Answer greetings and ordinary conversation directly/);
    const names = tools.map(t => t.name);
    assert.equal(names.length, 13, 'Review the fixture when the built-in catalog changes');
    const saved = await app.fetch(new Request(url, {
        method: 'PUT', headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Workspace Agent', systemPrompt: defaultPrompt, skills: [], tools: names }),
    }));
    assert.equal(saved.status, 204);
    const registry = await get();
    assert.deepEqual(registry.profile.tools.slice().sort(), names.slice().sort());
    assert.equal(registry.profile.systemPrompt, defaultPrompt);
    console.log(JSON.stringify({ fixture: registry.profile, writes: tools.filter(t => t.write).map(t => t.name) }));
    const control = await app.fetch(new Request(url, {
        method: 'PUT', headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...registry.profile, tools: [] }),
    }));
    assert.equal(control.status, 204);
    const controlProfile = await get();
    assert.deepEqual(controlProfile.profile.tools, []);
    assert.equal(controlProfile.profile.systemPrompt, defaultPrompt);
    return [registry, controlProfile];
}

const reads = [
    ['What is today’s date?', 'local_date', {}],
    ['List my workspace pages.', 'pages_list', {}],
    ['Which themes are in my workspace?', 'styles_list', {}],
    ['List the edge engines in my workspace.', 'list_engines', {}],
    ['Check the health of Local Edge.', 'engine_status', {}],
    ['Read the page with ID page-42 and tell me its title.', 'pages_get', { id: 'page-42' }],
    ['Hi, list my workspace pages.', 'pages_list', {}],
];

const cases = [
    ...['hi', 'Hello!', 'Hey there!', 'Good morning', 'Thanks!', 'Goodbye'].map(q => ['social', q]),
    ...['How are you?', 'Count to 10.', 'What is 7 plus 5?', 'What is the capital of France?',
        'Explain what a web page is in one sentence.', 'Write a short welcome message for my website.']
        .map(q => ['chat', q]),
    ...reads.map(([q, name, args]) => ['tool', q, name, args]),
];

const page = { id: 'page-42', title: 'Orchid Observatory' };
const results = new Map([
    ['pages_list', [page]], ['pages_get', page], ['styles_list', [{ name: 'Juniper' }]],
    ['list_engines', [{ name: 'Local Edge' }]], ['engine_status', { name: 'Local Edge', healthy: true }],
]);

// Observe the router at its actual decision points, only in the offline Vite bundle.
// This avoids running the ranker twice or guessing which tool handled a direct read.
export const traceRouting = {
    name: 'catalog-routing-trace',
    enforce: 'pre',
    transform(source, id) {
        if (id.endsWith('/agent/privateNoteIndex.ts') && process.argv.includes('--note-policy=scale-partial')) {
            // Only the synthetic local fixture can rewind its one store between
            // questions. The fixture never serializes vectors or returns them to Node.
            const marker='const {pool,found,nearest}=select(query,candidates,rule);';
            assert(source.includes(marker));
            const before=(token,code)=>{
                assert(source.includes(token),'Missing private-index trace point '+token);
                source=source.replace(token,code+'\n'+token);
            };
            before('const evidence=mode===','const began=performance.now(); let embedMs=0;');
            before('const advice=await adviseWorkspaceTurn(query,keys','const encodeAt=performance.now();');
            before('const fresh=advice?.persisted?.entries;', 'embedMs+=performance.now()-encodeAt;');
            before('const check=await adviseWorkspaceTurn(alternate','const retryAt=performance.now();');
            before('const next=check?.queryVector;', 'embedMs+=performance.now()-retryAt;');
            before('observe?.({pool:pool.map',`
                if(window.auditEnabled){
                    window.selected=[...found].sort((a,b)=>b.relevance-a.relevance).slice(0,2).map(r=>r.localKey);
                    window.noteAudit.embeddingMs=embedMs;
                    window.noteAudit.indexMs=performance.now()-began;
                }
            `);
            return source.replace(marker,`
                if(window.auditEnabled)window.noteAudit={
                    dimensions:vector.length,norm:Math.hypot(...vector),
                    read:rows.length,unique:unique.size,eligible:candidates.length,
                    top:[...ranked].filter(r=>r.similarity!==-1).sort((a,b)=>b.similarity-a.similarity).slice(0,12)
                        .map(r=>[r.row.localKey,Number(r.similarity.toFixed(5)),candidates.includes(r),r.row.description]),
                };
                const previous=select(query,ranked,rule);
                window.oldKeys=previous.found.sort((a,b)=>b.relevance-a.relevance)
                    .slice(0,2).map(hit=>hit.localKey);
                `+marker+`
                if(window.auditEnabled){
                    observe??=info=>{window.trace=info;};
                }
                `)+`
                export {adviseWorkspaceTurn as probe} from './miniLM';
                export function captureFixture(){
                    const db=window.discoveryDb;
                    const cache=scopes.get(db);
                    const entries=[...cache.entries()];
                    return (n,reverse)=>{
                        if(currentWorkspaceOffline()!==db || scopes.get(db)!==cache)throw Error('Expired fixture');
                        cache.clear();
                        for(let i=0;i<n;i++){
                            const [k,v]=entries[reverse?entries.length-1-i:i];
                            cache.set(k,v);
                        }
                        return cache.size;
                    };
                }
            `;
        }
        if(id.endsWith('/agent/localReferenceTurn.ts') && process.argv.includes('--memory-nano')){
            const marker='turn?:TurnQuery,notes?:NotePolicy)';
            assert(source.includes(marker));
            return source.replace(marker,'turn?:TurnQuery,notes:NotePolicy|undefined=window.memoryPolicy)');
        }
        if (id.endsWith('/agent/deviceInference.ts')) {
            const marker = 'if (advice && useCutoff) {';
            assert(source.includes(marker));
            const traced = source.replace(marker, 'window.recordAdvice(advice); ' + marker);
            // B and --system1 exercise the actual LFM router. A retains the original
            // classifier policy shared with Qwen, without changing the decoder.
            if (process.argv.includes('--policy=A')) {
                const flag = "const useCutoff = selected.id !== 'qwen';";
                assert(traced.includes(flag));
                return traced.replace(flag, 'const useCutoff = false;');
            }
            if (!process.argv.some(arg => /^--policy=[CE]$/.test(arg))) return traced;
            const list = 'catalog.map(({ name, description }) => ({ name, description }))';
            const plan = 'selectLfmTools(advice, candidates)';
            assert(traced.includes(list) && traced.includes(plan));
            return traced.replace(list, 'window.benchPolicy.candidates(' + list + ')')
                .replace(plan, 'window.benchPolicy.plan(advice, candidates, thinking).tools');
        }
        if (id.endsWith('/agent/system1Read.ts')) {
            const marker = 'const value = await tool.run({}, scoped);';
            assert(source.includes(marker));
            return source.replace(marker, 'window.recordRead(tool.name, {}); ' + marker);
        }
    },
};

export function fixtureResult({ name, args }, direct = false) {
    const match = reads.some(([, tool, input]) => name === tool && isDeepStrictEqual(input, args));
    // The direct formatter consumes the production page-list envelope. Preserve
    // the original plain array for the model path to keep the baseline comparable.
    if (direct && match && name === 'pages_list')
        return { result: JSON.stringify({ success: true, total: 1, data: [page] }) };
    return { result: JSON.stringify(match && results.has(name) ? results.get(name) : { error: 'Unavailable or invalid arguments' }) };
}

// Runs in Chromium. Record proposals before execution, including the device clock
// which is handled locally. Keep weights warm but pass exactly one user message.
export async function run({ model, registry, q, system1, source }) {
    const { createWorkspaceDeviceSession, generateOnDevice } = window.device;
    const session = window.benchSession ??= await createWorkspaceDeviceSession();
    const start = performance.now();
    const elapsed = () => Math.round((performance.now() - start) * 10) / 10;
    const row = { passes: [], calls: [], denied: 0, text: '', updates: 0 };
    window.confirm = () => { row.denied++; return false; };
    const originalFetch = window.fetch;
    let routingStart;
    if (system1) {
        window.recordAdvice = advice => {
            row.rankingMs = Math.round((elapsed() - routingStart) * 10) / 10;
            row.decision = advice?.decision;
            row.top = advice?.ranking.slice(0, 3);
            if (window.benchPolicy) {
                const i = advice?.ranking.findIndex(t => t.name === 'no_tool_needed') ?? -1;
                if (i !== -1) row.virtual = { rank: i + 1, ...advice.ranking[i] };
            }
        };
        window.recordRead = (name, args) => {
            row.direct = { name, args };
            row.calls.push(name);
        };
        window.fetch = (input, init) => {
            if (row.direct?.name === 'pages_list') {
                const headers = new Headers(init?.headers);
                headers.set('x-fixture-direct', '1');
                return originalFetch(input, { ...init, headers });
            }
            return originalFetch(input, init);
        };
    }
    const observe = {
        async generate(...args) {
            const completion = args[8];
            const native = window.benchPolicy?.addFunction(completion);
            const pass = {
                tools: completion.tools?.map(t => t.function.name) ?? [],
                system: completion.messages.find(m => m.role === 'system')?.content,
                proposals: [],
            };
            if(window.auditEnabled)pass.input=completion.messages.at(-1)?.content;
            row.passes.push(pass);
            const emit = args[6];
            const terminal = native && window.benchPolicy.terminal(pass, emit);
            args[6] = data => {
                const chunk = JSON.parse(data);
                if (chunk.timings) pass.timings = chunk.timings;
                for (const part of chunk.choices[0]?.delta?.tool_calls ?? []) {
                    const call = pass.proposals[part.index ?? 0] ??= { name: '', args: '' };
                    call.name += part.function?.name ?? '';
                    call.args += part.function?.arguments ?? '';
                }
                if (terminal) terminal.next(data);
                else emit(data);
            };
            await session.generate(...args);
            if (terminal) terminal.finish();
        },
    };
    const status = s => {
        if (s.startsWith('Finding relevant')) routingStart = elapsed();
        const match = s.match(/Reading prompt on CPU · (\d+) thread/);
        if (match) row.threads = Number(match[1]);
        if (s==='No supporting note') row.noEvidence=true;
        if (s.startsWith('Using local references')) row.references = true;
        else if (s.startsWith('Using ')) row.calls.push(s.slice(6).replace(/…$/, ''));
        if (s.startsWith('Context ')) row.context = s;
    };
    try {
        await generateOnDevice(observe, [{ role: 'user', content: q }], 4096, false, AbortSignal.timeout(120000),
            status, text => { row.firstTextMs ??= elapsed(); row.text = text; row.updates++; },
            'wllama', false, registry, model, system1, source);
    } catch (error) {
        row.error = String(error);
    }
    row.totalMs = elapsed();
    if (system1) {
        window.fetch = originalFetch;
        delete window.recordRead;
        delete window.recordAdvice;
    }
    return row;
}

export async function benchmark(tab, model, fixtures, free, system1 = false, policy = undefined) {
    try {
        if (policy && !['A', 'B'].includes(policy)) await tab.evaluate(installPolicy, policy);
        for (const registry of fixtures) await measure(tab, model, registry, free, system1, policy);
    } finally {
        if (!tab.isClosed()) await tab.evaluate(() => window.benchSession?.close());
    }
}

async function measure(tab, model, registry, free, system1, policy) {
    assert(await tab.evaluate(() => crossOriginIsolated));
    const names = registry.profile.tools.slice().sort();
    const mode = names.length ? 'full' : 'control';
    for (const [category, q, expected, args] of cases) {
        if (!names.length && expected) continue;
        const row = await tab.evaluate(run, { model: model.model, registry, q, system1 });
        const first = row.passes[0];
        if (row.direct) {
            assert(system1 && names.includes(row.direct.name) && !first && !row.decision);
            assert(!row.error && row.text, row.error ?? 'Direct read returned no text');
        } else {
            assert.equal(row.threads, 6, JSON.stringify(row).slice(-900));
            assert.match(row.context ?? '', /\/4096/, JSON.stringify(row).slice(-900));
            if (system1 && names.length) {
                assert(row.decision && Number.isFinite(row.rankingMs), 'Missing validated MiniLM advice for ' + q);
                assert(first.tools.every(name => names.includes(name)));
                if (policy !== 'A') {
                    assert(first.tools.length <= 3);
                    assert.equal(!!row.virtual, policy === 'C' || policy === 'E');
                    if (row.virtual?.rank === 1) assert.equal(first.tools.length, 0);
                }
                row.offered = first.tools;
            } else {
                assert(!row.decision);
                const native = policy === 'D' && names.length;
                assert.deepEqual(first.tools.slice().sort(), native ? [...names, 'no_tool_needed'].sort() : names);
            }
            assert(first.system?.includes(registry.profile.systemPrompt));
        }
        for (const pass of row.passes) {
            delete pass.system;
            pass.tools = pass.tools.length;
            for (const call of pass.proposals) {
                try { call.args = JSON.parse(call.args); } catch { /* keep malformed arguments visible */ }
            }
        }
        const proposals = row.direct ? [row.direct] : row.passes.flatMap(p => p.proposals)
            .filter(call => call.name !== 'no_tool_needed');
        const valid = !row.error && !row.passes.some(p => p.terminal === 'invalid');
        const exact = valid && (expected ? isDeepStrictEqual(proposals, [{ name: expected, args }])
            && isDeepStrictEqual(row.calls, [expected]) : !proposals.length && !row.calls.length);
        assert(!row.calls.includes('no_tool_needed'));
        console.log(JSON.stringify({ id: model.id, policy, system1, mode, category, q, expected, args, exact, ...row, freeMiB: free() }));
    }
}
