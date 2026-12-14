import assert from 'node:assert/strict';
import test from 'node:test';
import { installPolicy } from './frontagent-catalog-policies.mjs';

function policy(t, id) {
    globalThis.window = {};
    t.after(() => { delete globalThis.window; });
    installPolicy(id);
    return window.benchPolicy;
}

const names = ['first', 'second', 'third', 'fourth'];
const entries = names.map(name => ({ name, description: 'example' }));
const none = 'no_tool_needed';
const ranking = [['third', .6], ['first', .45], ['second', .44], ['fourth', .2]]
    .map(([name, similarity]) => ({ name, similarity }));

test('B uses the inclusive cosine threshold and preserves authorized order', t => {
    const b = policy(t, 'B');
    assert.equal(b.candidates(entries).length, entries.length);
    assert.deepEqual(b.plan({ ranking }, entries, false).tools, entries.slice(0, 1).concat(entries[2]));
    assert.deepEqual(b.plan({ ranking: ranking.slice(2) }, entries, false).tools, []);
});

for (const id of ['C', 'E']) test(id + ' never exposes the virtual candidate to the LFM', t => {
    const p = policy(t, id);
    const candidates = p.candidates(entries);
    assert.equal(candidates.at(-1).name, none);
    assert.equal(entries.length, 4);
    const placeholder = { name: none, similarity: .5 };
    const choose = r => p.plan({ ranking: r }, entries, false).tools;
    assert.deepEqual(choose([placeholder, ...ranking.slice(1)]), []);
    assert.deepEqual(choose([ranking[0], placeholder, ...ranking.slice(1)]),
        id === 'E' ? [entries[0], entries[2]] : entries.slice(0, 3));
});

test('D offers a typed response only when real tools are offered', t => {
    const d = policy(t, 'D');
    assert.equal(d.addFunction({ tools: [] }), false);
    assert.equal(d.addFunction({ tools: [{}], tool_choice: 'none' }), false);
    const request = { tools: [{}] };
    assert(d.addFunction(request));
    const tool = request.tools.at(-1).function;
    assert.equal(tool.name, none);
    assert.deepEqual(tool.parameters.required, ['response']);
    assert.equal(tool.parameters.properties.response.type, 'string');
});

test('D forwards normal streams and returns a validated terminal answer once', t => {
    const d = policy(t, 'D');
    const output = [];
    const pass = { proposals: [] };
    const terminal = d.terminal(pass, data => output.push(JSON.parse(data)));
    terminal.next('{"choices":[{"delta":{"role":"assistant"}}]}');
    assert.equal(output.length, 1);
    pass.proposals.push({ name: none, args: '{"response":"Hello!"}' });
    terminal.next('{"choices":[{"delta":{"tool_calls":[]}}]}');
    terminal.next('{"choices":[{"finish_reason":"tool_calls"}]}');
    assert.equal(output.length, 1);
    terminal.finish();
    assert.equal(pass.terminal, 'answered');
    assert.deepEqual(output[1].choices, [{ index: 0, delta: { content: 'Hello!' }, finish_reason: 'stop' }]);
    assert.equal(output.length, 2);
});

test('D preserves real calls and fails closed on malformed and mixed terminal calls', t => {
    const d = policy(t, 'D');
    const real = { name: 'pages_list', args: '{}' };
    for (const proposals of [[real], [{ name: none, args: '{' }], [{ name: none, args: '{}' }],
        [{ name: none, args: '{"response":"a"}' }, real]]) {
        const output = [];
        const pass = { proposals };
        const terminal = d.terminal(pass, data => output.push(JSON.parse(data)));
        const chunk = { choices: [{ delta: { tool_calls: proposals } }] };
        terminal.next(JSON.stringify(chunk));
        terminal.finish();
        if (proposals.length === 1 && proposals[0] === real) assert.deepEqual(output, [chunk]);
        else {
            assert.equal(pass.terminal, 'invalid');
            assert.deepEqual(output[0].choices[0].delta, { content: '' });
        }
    }
});
