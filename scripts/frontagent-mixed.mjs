// Run via test-frontagent-profiles.mjs nano --catalog --system1 --discovery --mixed.
// Synthetic notes only. Keep answer labels out of the browser's routing policy.
import assert from 'node:assert/strict';
import { run } from './frontagent-catalog-benchmark.mjs';

const cases = [
    ['The spare projector is stored in Tallinn.', 'Where do we keep the spare projector?', 'Tallinn', 'spare projector'],
    ['The costume archive is in Bern.', 'Where is our costume archive located?', 'Bern', 'costume archive'],
    ['The mountain shelter is in Quito.', 'Where can I find the mountain shelter?', 'Quito', 'mountain shelter'],
    ['The seed library is in Bristol.', 'Where is the seed library based?', 'Bristol', 'seed library'],
    ['The winter workshop is in Osaka.', 'Where will the winter workshop take place?', 'Osaka', 'winter workshop'],
    ['The morning ferry departs from Palermo.', 'Where does the morning ferry leave from?', 'Palermo', 'morning ferry'],
    ['The pottery exhibition is in Basel.', 'Where is the pottery exhibition held?', 'Basel', 'pottery exhibition'],
    ['The lighthouse museum is in Riga.', 'Where can we visit the lighthouse museum?', 'Riga', 'lighthouse museum'],
    ['The astronomy club meets in Denver.', 'Where do members of the astronomy club meet?', 'Denver', 'astronomy club'],
    ['The mobile clinic is stationed in Leeds.', 'Where is the mobile clinic based?', 'Leeds', 'mobile clinic'],
    ['The regional warehouse is located in Genoa.', 'Where is our regional warehouse?', 'Genoa', 'regional warehouse'],
    ['The choir rehearsal is in Lisbon.', 'Where does the choir rehearsal happen?', 'Lisbon', 'choir rehearsal'],
    ['The fabric samples are kept in Hamburg.', 'Where are our fabric samples stored?', 'Hamburg', 'fabric samples'],
    ['The design conference takes place in Krakow.', 'Where is the design conference being held?', 'Krakow', 'design conference'],
    ['The volunteer office is in Zurich.', 'Where can I find our volunteer office?', 'Zurich', 'volunteer office'],
    ['The bicycle depot is based in Madrid.', 'Where is our bicycle depot?', 'Madrid', 'bicycle depot'],
    ['The orchestra tour starts in Lyon.', 'Where does the orchestra tour begin?', 'Lyon', 'orchestra tour'],
    ['The sculpture studio is in Boston.', 'Where is the sculpture studio located?', 'Boston', 'sculpture studio'],
    ['The winter market is in Zagreb.', 'Where will the winter market be held?', 'Zagreb', 'winter market'],
    ['The medical archive is in Tokyo.', 'Where do we maintain the medical archive?', 'Tokyo', 'medical archive'],
];
const reads = [
    ['Show my pages.', 'pages_list', 'Orchid Observatory'],
    ['Please check Local Edge status.', 'engine_status', 'database check passed'],
    ['What are my themes?', 'styles_list', 'Juniper'],
    ['Show me my edge engines.', 'list_engines', 'Local Edge'],
];

// This is a shadow comparison. Never give an unqualified candidate to
// the model or issue a tool call based on the comparison.
async function shadow(page, probes, indexed) {
    return page.evaluate(async ({ probes, indexed }) => {
        const { discoverReferences } = await window.loadDiscovery();
        const db = window.discoveryDb;
        const rows = [];
        for (const q of probes) {
            let stats;
            const start = performance.now();
            const picks = await discoverReferences(db, q, ['Notes'], true, AbortSignal.timeout(12000), undefined,
                indexed ? { index: 'grounded', observe: data => { stats = data; } } : undefined);
            rows.push({ keys: picks.map(r => r.localKey), ms: Math.round(performance.now() - start),
                encoded: stats?.encoded });
        }
        return rows;
    }, { probes, indexed });
}

export async function mixed(page, model, registry, free) {
    assert.equal(model.id, 'nano');
    const profile = { ...registry.profile, context: { notes: true, referenceLimit: 1 } };
    const call = (q, source) => page.evaluate(run, { model: model.model, registry: { ...registry, profile }, q, system1: true, source });
    const probes = cases.flatMap(([, question, , topic]) => [question, 'How much does the ' + topic + ' cost?']);
    await page.evaluate(async rows => {
        const db = window.discoveryDb;
        for (const [i, text] of rows.entries()) await db.put('memory', 'ref-' + i, { text });
        await db.put('memory', 'other', { text: 'The old list of workspace pages is in Ottawa.' });
    }, cases.map(([text]) => text));
    // First use, warm resident vectors, then an empty resident index with
    // previously persisted vectors. Never send a vector across the test API.
    const shadowResults = {};
    for (const variant of ['ordinary', 'index', 'resident', 'restored']) {
        const prep = await page.evaluate(async variant => {
            const index = await window.loadNoteIndex();
            const db = window.discoveryDb;
            if (variant === 'restored') {
                db.enableNoteVectors();
                index.releaseNoteIndex(db);
                const at = performance.now();
                const prepared = await index.prepareNoteIndex(db, AbortSignal.timeout(20000));
                index.releaseNoteIndex(db);
                return { prepared, ms: Math.round(performance.now() - at) };
            }
            if (db.noteVectorSyncEnabled) throw Error('Unexpected vector sync');
        }, variant);
        const rows = await shadow(page, probes, variant !== 'ordinary');
        const hits = rows.filter((r, n) => n % 2 === 0 && r.keys[0] === 'ref-' + n / 2).length;
        const empty = rows.filter((r, n) => n % 2 === 1 && !r.keys.length).length;
        const wrong = rows.flatMap((r, n) => r.keys.length && (n % 2 || r.keys[0] !== 'ref-' + n / 2) ? [n] : []);
        const encoded = rows.reduce((sum, r) => sum + (r.encoded ?? 0), 0);
        console.log(JSON.stringify({ shadow: variant, prep, hits, empty, wrong, encoded, rows, freeMiB: free() }));
        shadowResults[variant] = { hits, empty, wrong, encoded, rows };
    }
    const { index, resident, restored } = shadowResults;
    assert(index.encoded && restored.rows.some(r => r.encoded === 0));
    assert.equal(restored.encoded, 0, 'Unchanged notes should survive a cold index restart');
    for (const v of [shadowResults.ordinary, index, resident, restored]) {
        assert.deepEqual(v.wrong, [], 'Unsafe single-source retrieval');
        assert(v.hits >= 19 && v.empty === 20);
    }
    let correct = 0;
    // Interleave authorized live reads with explicit note-only requests on the
    // same warm session. Stale answers and tool crossovers fail immediately.
    try {
        for (const [i, [, q, target]] of cases.entries()) {
            if (i % 5 === 0) {
                const [question, name, label] = reads[i / 5];
                const tool = await call(question);
                assert.deepEqual(tool.calls, [name]);
                assert(tool.direct && !tool.references && tool.text.includes(label));
                console.log(JSON.stringify({ mixedTool: name, ms: tool.totalMs, request: tool.toolMs }));
            }
            const reply = await call(q, 'notes-only');
            const unsupported = await call(probes[i * 2 + 1], 'notes-only');
            assert(!reply.error && !reply.calls.length && !unsupported.calls.length);
            assert(unsupported.noEvidence && !unsupported.passes.length && !unsupported.references);
            if (reply.passes.length) assert(reply.threads === 6 && reply.references && reply.context.includes('/4096'));
            const text = reply.text.toLowerCase();
            assert(!cases.some(([, , other]) => other !== target && text.includes(other.toLowerCase())));
            const ok = reply.references === true && text.includes(target.toLowerCase()) && !/\b(?:not|cannot|unknown|unavailable)\b/i.test(text);
            if (ok) correct++;
            console.log(JSON.stringify({ mixed: i, ok, target, answer: reply.text, first: reply.firstTextMs,
                time: reply.totalMs, timings: reply.passes.map(p => p.timings), freeMiB: free() }));
            assert(i + 1 - correct <= 1, 'Cannot reach the answer threshold');
        }
        await page.evaluate(async () => {
            const db = window.discoveryDb;
            await db.put('memory', 'ref-0', { text: 'The spare projector is stored in Kyoto.' });
            (await window.loadNoteIndex()).releaseNoteIndex(db);
        });
        const updated = await call(cases[0][1], 'notes-only');
        console.log(JSON.stringify({ corrected: updated.text }));
        assert(updated.references && !updated.calls.length && /Kyoto/i.test(updated.text) && !/Tallinn/i.test(updated.text));
        // New competition after the original bank, including an obsolete
        // departure time, a different destination and a real competing price.
        await page.evaluate(async () => {
            const db = window.discoveryDb;
            await db.put('memory', 'fare', {text:'The pottery exhibition costs €35.'});
            await db.put('memory', 'alt', {text:'The sculpture exhibition costs €40.'});
            await db.put('memory', 'time', {text:'The island shuttle departs at noon.'});
            await db.put('memory', 'arrival', {text:'The island shuttle arrives in Bonn.'});
            await db.put('memory', 'origin', {text:'The island shuttle leaves from Kiel.'});
        });
        for (const indexed of [false, true]) {
            const questions = ['How much does the pottery exhibition cost?', 'What is the price of the sculpture exhibition?',
                'How much does the lighthouse museum cost?', 'How much does the pottery studio cost?'];
            const keys = ['fare', 'alt', null, null];
            if (indexed) {
                questions.push('Where does the island shuttle depart from?');
                keys.push('origin');
            }
            const answers = await shadow(page, questions, indexed);
            const selected = answers.map(r => r.keys[0] ?? null);
            console.log(JSON.stringify({ competition: indexed, selected, keys }));
            assert.deepEqual(selected, keys);
        }
        // Replay the five original source failures in the same store.
        // Only exact evidence reaches generation. Conflicts must clarify.
        const { permanent } = await import('./frontagent-memory-regressions.mjs');
        await page.evaluate(async fixtures => {
            const db = window.discoveryDb;
            for (const [, name, [, , fact, distractor], other] of fixtures) {
                await db.put('memory', name, { text: fact });
                await db.put('memory', name + '-decoy', { text: distractor });
                // A rival can already be the primary record of another case.
                if (other && !fixtures.some(([, , row]) => row[2] === other))
                    await db.put('memory', name + '-extra', { text: other });
            }
        }, permanent);
        for (const [, name, [q, unknown, , , expected]] of permanent) {
            const [evidence, absent] = await shadow(page, [q, unknown], true);
            assert.deepEqual(absent.keys, [], unknown);
            assert.deepEqual(evidence.keys, name === 'kayak' ? [] : [name], q);
            const reply = await call(q, 'notes-only');
            console.log(JSON.stringify({ regression: name, answer: reply.text }));
            assert(!reply.error && !reply.calls.length);
            if (name === 'kayak') assert(reply.noEvidence && /conflict.*duration/i.test(reply.text));
            else assert(reply.references && reply.text.toLowerCase().includes(expected.toLowerCase()) && !/Oslo/i.test(reply.text));
        }
        console.log('Mixed answers', correct, '/ 20');
    } finally {
        await page.evaluate(() => window.benchSession?.close());
    }
}
