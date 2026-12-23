// Run via test-frontagent-profiles.mjs --catalog. The in-memory backend only
// supplies a published profile. No model-selected action reaches that backend.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fork } from 'node:child_process';
import { extra, longId, readCases } from './frontagent-reply-quality.mjs';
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
    // Match the real Local Edge envelope before timing against the stub.
    const check = await app.fetch(new Request(url + '/tool', {
        method: 'POST', headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'engine_status', args: {} }),
    }));
    assert.equal(check.status, 200, 'Local Edge health-check tool');
    const health = JSON.parse((await check.json()).result);
    assert.equal(health.service, 'frontbase-edge');
    assert.equal(health.status, 'ok');
    assert.equal(health.bindings.stateDb.status, 'ok');
    // Exercise the authenticated tool against a real disposable page as well
    // as the two synthetic timing IDs. An authorized field read must return
    // the current page, and the workspace still validates the ID.
    const post = (path,body) => app.fetch(new Request(origin+path,{
        method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body),
    }));
    const created=await post('/api/pages/', {name:'Calendar',slug:'calendar',title:'Calendar'});
    assert.equal(created.status,201);
    const {data:{id}}=await created.json();
    const title=id=>post('/api/edge-workspace-models/profile/tool',{name:'pages_get',args:{id}});
    const actual=await title(id);
    assert.equal(actual.status,200);
    const record=JSON.parse((await actual.json()).result);
    assert(record.success && record.data.id===id && record.data.title==='Calendar');
    assert.equal((await title('page-42')).status,400);
    const controlPrompt = process.env.FB_CONVERSATION_CONTROL === '2'
        ? 'You are a helpful assistant. Give the requested result directly, completely and accurately. Use plain text. Answer questions briefly. If essential information is missing, ask for it.'
        : process.env.FB_CONVERSATION_CONTROL === '1'
        ? 'You are a helpful assistant. Complete the task directly in plain text. Be concise, accurate and friendly. If information is missing, ask for it.'
        : defaultPrompt;
    const control = await app.fetch(new Request(url, {
        method: 'PUT', headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...registry.profile, systemPrompt: controlPrompt, tools: [] }),
    }));
    assert.equal(control.status, 204);
    const controlProfile = await get();
    assert.deepEqual(controlProfile.profile.tools, []);
    assert.equal((await title(id)).status,403);
    assert.equal(controlProfile.profile.systemPrompt, controlPrompt);
    if (controlPrompt !== defaultPrompt) {
        assert(!process.argv.includes('--system1') && !process.argv.includes('--discovery'));
        console.log('Conversation control', controlPrompt);
        return [controlProfile];
    }
    return [registry, controlProfile];
}

// Keep the original synthetic short ID for comparison. The actual backend
// requires UUIDs, so use an additional control in the schema experiment.
const typed = process.env.FB_TYPED_READS === '1';
const qualify = process.env.FB_CHECK_REPLIES === '1';
const reads = readCases(typed || qualify);

const cases = [
    ...['hi', 'Hello!', 'Hey there!', 'Good morning', 'Thanks!', 'Goodbye'].map(q => ['social', q]),
    ...['How are you?', 'Count to 10.', 'What is 7 plus 5?', 'What is the capital of France?',
        'Explain what a web page is in one sentence.', 'Write a short welcome message for my website.']
        .map(q => ['chat', q]),
    ...reads.map(([q, name, args]) => ['tool', q, name, args]),
    ...(qualify ? extra.map(q=>['extra',q]) : []),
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
            const marker='turn?:TurnQuery,notes?:NotePolicy,';
            assert(source.includes(marker));
            return source.replace(marker,'turn?:TurnQuery,notes:NotePolicy|undefined=window.memoryPolicy,');
        }
        if (id.endsWith('/agent/deviceInference.ts')) {
            const marker = 'if (advice && useCutoff) {';
            assert(source.includes(marker));
            const traced = source.replace(marker, 'window.recordAdvice(advice); ' + marker);
            // B and --system1 exercise the actual LFM router. A retains the original
            // classifier policy shared with Qwen, without changing the decoder.
            // Optional cross-model comparison with the LFM cutoff. Keep the
            // production Qwen policy unchanged in the ordinary --system1 run.
            if (process.argv.includes('--policy=B') && process.argv.includes('qwen')) {
                const flag = "const useCutoff = selected.id !== 'qwen';";
                assert(traced.includes(flag));
                return traced.replace(flag, 'const useCutoff = true;');
            }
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
            const marker = 'const value = await tool.run(args, scoped);';
            assert(source.includes(marker));
            return source.replace(marker, 'window.recordRead(tool.name, args); ' + marker);
        }
    },
};

export function fixtureResult({ name, args }, direct = false) {
    const match = reads.some(([, tool, input]) => name === tool && isDeepStrictEqual(input, args));
    // The direct formatter consumes the production page-list envelope. Preserve
    // the original plain array for the model path to keep the baseline comparable.
    if (direct && match && name === 'pages_get')
        return { result: JSON.stringify({ success:true, data:args.id===longId ? { id:longId, title:'Cedar Workshop' } : page }) };
    if (direct && match && name === 'engine_status')
        return { result: JSON.stringify({ service: 'frontbase-edge', status: 'ok', bindings: { stateDb: { status: 'ok' } } }) };
    if (direct && match && name === 'pages_list')
        return { result: JSON.stringify({ success: true, total: 1, data: [page] }) };
    if (name === 'pages_get' && match && args.id === longId)
        return { result: JSON.stringify({ id: longId, title: 'Cedar Workshop' }) };
    return { result: JSON.stringify(match && results.has(name) ? results.get(name) : { error: 'Unavailable or invalid arguments' }) };
}

// Runs in Chromium. Record proposals before execution, including the device clock
// which is handled locally. Keep weights warm but pass exactly one user message.
export async function run({ model, registry, q, system1, source, typed }) {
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
            if (row.direct) {
                const headers = new Headers(init?.headers);
                headers.set('x-fixture-direct', '1');
                init = { ...init, headers };
            }
            const began = elapsed();
            return originalFetch(input, init).finally(() => {
                if (String(input).endsWith('/profile/tool')) row.toolMs = (row.toolMs ?? 0) + elapsed() - began;
            });
        };
    }
    const observe = {
        async generate(...args) {
            const completion = args[8];
            // Experimental browser schema only. Keep every tool grant and
            // the real execution barrier unchanged, including for writes.
            if (typed) for (const { function: spec } of completion.tools ?? []) {
                if (['engine_info', 'pages_get', 'styles_get'].includes(spec.name)) {
                    spec.parameters = { type: 'object', properties: { id: { type: 'string' } },
                        required: ['id'], additionalProperties: false };
                }
            }
            const native = window.benchPolicy?.addFunction(completion);
            const pass = {
                tools: completion.tools?.map(t => t.function.name) ?? [],
                system: completion.messages.find(m => m.role === 'system')?.content,
                proposals: [],
            };
            if(window.auditEnabled){
                pass.input=completion.messages.at(-1)?.content;
                pass.quotes=completion.contextLimits?.fragments?.filter(r=>r.section==='retrieved' && r.required).map(r=>r.text);
            }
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
            pass.startMs = elapsed();
            await session.generate(...args);
            pass.endMs = elapsed();
            if (terminal) terminal.finish();
        },
    };
    const status = s => {
        if (s.startsWith('Finding relevant')) routingStart = elapsed();
        const match = s.match(/Reading prompt on CPU · (\d+) thread/);
        if (match) row.threads = Number(match[1]);
        if (s==='Calculated locally · integers') row.calculated=true;
        if (s==='Direct conversation · no tools') row.plain=true;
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
        if (typed) {
            assert(system1 && policy === 'B' && model.id === 'qwen');
            fixtures = fixtures.slice(0, 1);
        }
        if (!qualify && model.id === 'qwen' && system1 && !policy) await clockControl(tab, model, fixtures[0], free);
        for (const registry of fixtures) await measure(tab, model, registry, free, system1, policy);
    } finally {
        if (!tab.isClosed()) await tab.evaluate(() => window.benchSession?.close());
    }
}

// Keep the cold two-pass clock request separate from the stock catalog.
// The extra instruction prevents direct formatting without adding grants.
async function clockControl(tab, model, registry, free) {
    const custom = { ...registry, profile: { ...registry.profile, tools: ['local_date'],
        systemPrompt: registry.profile.systemPrompt + '\nUse the local clock to answer time requests.' } };
    for (const [mode, account] of [['cold', custom], ['warm', custom], ['default', registry]]) {
        const row = await tab.evaluate(run, { model: model.model, registry: account, q: 'What is the current time?', system1: true });
        for (const pass of row.passes) delete pass.system;
        console.log(JSON.stringify({ clock: mode, ...row, freeMiB: free() }));
        assert(!row.error && row.text);
        assert.deepEqual(row.calls, ['local_date']);
        if (mode === 'default') assert.equal(row.direct?.name, 'local_date');
        else {
            assert.equal(row.threads, 6);
            assert.equal(row.passes.length, 2);
        }
    }
}

async function measure(tab, model, registry, free, system1, policy) {
    assert(await tab.evaluate(() => crossOriginIsolated));
    const names = registry.profile.tools.slice().sort();
    const mode = names.length ? 'full' : 'control';
    for (const [category, q, expected, args] of cases) {
        if (!names.length && (expected || category==='extra')) continue;
        const row = await tab.evaluate(run, { model: model.model, registry, q, system1, typed });
        const first = row.passes[0];
        if (row.calculated) {
            assert(system1 && !first && !row.calls.length && !row.direct && !row.error && !expected && row.text);
        } else if (row.direct) {
            assert(system1 && names.includes(row.direct.name) && !first && !row.decision);
            assert(!row.error && row.text, row.error ?? 'Direct read returned no text');
        } else {
            assert.equal(row.threads, 6, JSON.stringify(row).slice(-900));
            assert.match(row.context ?? '', /\/4096/, JSON.stringify(row).slice(-900));
            if (system1 && names.length) {
                assert(row.decision && Number.isFinite(row.rankingMs), 'Missing validated MiniLM advice for ' + q);
                assert(first.tools.every(name => names.includes(name)));
                if (policy !== 'A' && (model.id !== 'qwen' || policy === 'B')) {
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
            if (row.plain) {
                assert(system1 && !first.tools.length && registry.profile.systemPrompt===registry.defaultPrompt);
                assert.equal(first.system, registry.profile.systemPrompt, 'A tool-free turn must retain the published instructions');
            } else assert(first.system?.includes(registry.profile.systemPrompt));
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
        const rawToolSyntax = /<(?:\|?tool_call|function[=>])/i.test(row.text);
        console.log(JSON.stringify({ id: model.id, policy, typed, system1, mode, category, q, expected, args,
            exact, rawToolSyntax, ...row, freeMiB: free() }));
    }
}
