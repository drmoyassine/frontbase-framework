import assert from 'node:assert/strict';
import { directProvider } from '@frontbase/edge-core';
import { asDataProvider, createSqlDataProvider } from '../dist/providers/base.js';
import { copyRows, requireTenant } from '../dist/providers/helpers.js';
import { d1RunnerFromBinding, d1RunnerFromRest, sqliteRunner, supabaseRunner } from '../dist/providers/runners.js';
import { manifestFor, seed } from './_harness.mjs';

// Force reuse. Independent SQL requests can otherwise hide a shallow copy.
const nested = () => ({
    list: [{ labels: ['title', 'العنوان'], nullable: null }],
    timestamp: new Date(2020, 0, 1),
    bytes: Buffer.from([4, 5]),
    view: new Uint16Array([7, 8]),
    binary: new Uint8Array([3]).buffer,
    large: 9007199254740993n,
    ...JSON.parse('{"__proto__":{"tag":"own"}}'),
});
for (const kind of ['sql', 'direct']) {
    const shared = nested();
    const rows = [{ id: 1, value: shared }, { id: 2, value: shared }];
    const manifest = { queries: {
        baked: { rows },
        executed: { async execute() { return rows; } },
    } };
    const provider = kind === 'sql'
        ? asDataProvider(createSqlDataProvider({kind, manifest, db: {}}))
        : directProvider(manifest);
    for (const query of ['baked','executed']) {
        const first = await provider.query(query);
        const second = await provider.query(query);
        assert.notEqual(first, rows);
        assert.notEqual(first[0], rows[0]);
        const { value } = first[0];
        first[0].id = 99;
        value.list[0].labels.push('mutation');
        value.timestamp.setTime(0);
        value.bytes[0] = 12;
        value.view[1] = 12;
        new Uint8Array(value.binary)[0] = 12;
        value.__proto__.tag = 'mutation';
        assert.deepEqual(first[1].value, nested(), kind + ' ' + query + ' sibling');
        assert.deepEqual(shared, nested());
        assert.deepEqual(second, rows);
        assert.deepEqual(await provider.query(query), rows);
        assert.equal(rows[0].id, 1);
    }
}
const loop = { title: 'row' };
loop.self = loop;
const [copy] = copyRows([loop]);
assert.equal(copy.self, copy);
assert.notEqual(copy, loop);
assert.deepEqual(copyRows([]), []);

// A registered query can share a driver-owned JSON value across distinct tenant results.
const shared = { labels: ['standard'] };
const sql = 'SELECT id, title, tenant FROM docs WHERE tenant = ?';
const source = sqliteRunner(':memory:');
await seed(source);
const calls = { binding: [], rest: [] };
const execute = async (kind, statement, params) => {
    calls[kind].push([statement,params]);
    return source.query(statement,params);
};
const binding = d1RunnerFromBinding({
    prepare(statement) {
        const make = params => ({
            bind: (...args) => make(args),
            async all() { return {results: await execute('binding',statement,params)}; },
        });
        return make([]);
    },
});
const rest = d1RunnerFromRest({
    accountId:'fixture',databaseId:'fixture',apiToken:'fixture',
    async fetchImpl(url,init) {
        const {sql,params} = JSON.parse(init.body);
        return Response.json({success:true,result:[{results:await execute('rest',sql,params)}]});
    },
});
try {
    const manifest = manifestFor();
    manifest.queries.labels = {
        scope:'tenant',
        async execute(_params,ctx) {
            const rows = await ctx.db.query(sql,[requireTenant(ctx)]);
            return rows.map(row=>({...row, extra:shared}));
        },
    };
    const results = [];
    for (const [kind,db] of Object.entries({source,binding,rest})) {
        const provider = asDataProvider(createSqlDataProvider({kind,manifest,db}));
        const read = tenant => provider.query('labels',{tenant:'tenant-B'}, {tenant,db:rest});
        const [a,b] = await Promise.all([read('tenant-A'),read('tenant-B')]);
        assert.deepEqual(a.map(r=>r.id).sort(),['a1','a2']);
        assert.deepEqual(b.map(r=>r.id).sort(),['b1','b2']);
        a[0].extra.labels.push('private');
        assert.deepEqual(b[0].extra.labels,['standard']);
        assert.deepEqual(await read('tenant-A'),a.map(r=>({...r,extra:{labels:['standard']}})));
        assert.deepEqual(await read('unassigned'),[]);
        assert.deepEqual(await provider.query('docs.public'),await source.query('SELECT id, title FROM docs'));
        await assert.rejects(read(undefined),/^Error: query_execution_failed$/);
        results.push(b);
    }
    assert.deepEqual(results[1],results[0]);
    assert.deepEqual(results[2],results[0]);
    assert.deepEqual(calls.binding,calls.rest);
    assert.deepEqual(calls.binding,[
        [sql,['tenant-A']], [sql,['tenant-B']], [sql,['tenant-A']], [sql,['unassigned']],
        ['SELECT id, title FROM docs',[]],
    ]);
} finally { source.close(); }

// Exercise both the aggregate and per-row PostgREST shapes. Keep JSON nested.
for (const queryFunction of [undefined,'custom_query']) {
    const payload = { id: 1, details: { labels: ['العنوان'] }, price: null };
    const db = supabaseRunner({
        url:'https://rows.invalid',serviceKey:'fixture',queryFunction,
        async fetchImpl() { return Response.json([{result:queryFunction ? payload : [payload]}]); },
    });
    const manifest = {queries:{ list:{execute:(_,ctx)=>ctx.db.query('SELECT 1')} }};
    const data=asDataProvider(createSqlDataProvider({kind:'rpc',manifest,db}));
    const result=await data.query('list');
    assert.deepEqual(result,[payload]);
    result[0].details.labels.pop();
    assert.deepEqual(await data.query('list'),[payload]);
}

// A binding is allowed to hand the runner the same driver-owned rows twice.
// Only the provider boundary promises independent values.
const cached = [{ id: 1, attachments: [{ bytes: [4,5] }] }];
const reused = d1RunnerFromBinding({ prepare: () => ({ all: async () => ({ results:cached }) }) });
const list = { queries:{ list:{ execute:(_,ctx)=>ctx.db.query('SELECT 1') } } };
const data = asDataProvider(createSqlDataProvider({kind:'d1',manifest:list,db:reused}));
const result = await data.query('list');
result[0].attachments[0].bytes[0] = 99;
assert.equal(cached[0].attachments[0].bytes[0],4);
assert.deepEqual(await data.query('list'),cached);
await assert.rejects(data.query('unknown'),/^Error: unknown_query$/);

const bindingFailure = d1RunnerFromBinding({
    prepare: () => ({ async all() { throw Error('private-driver-detail'); } }),
});
const restFailure = d1RunnerFromRest({
    accountId:'fixture',databaseId:'fixture',apiToken:'fixture',
    async fetchImpl() { return Response.json({success:false,errors:[{message:'private-driver-detail'}]}); },
});

// Both execution failures and malformed returned data must stay opaque.
const logged = [];
const originalError = console.error;
try {
    console.error = (...args) => logged.push(args.join(' '));
    for (const execute of [
        () => bindingFailure.query('SELECT 1'),
        () => restFailure.query('SELECT 1'),
        async()=>{throw null;},
        async()=>[{get value(){throw Error('private-driver-detail');}}],
    ]) {
        const manifest = {queries:{bad:{execute}}};
        const provider = asDataProvider(createSqlDataProvider({kind:'fixture',manifest,db:{}}));
        await assert.rejects(provider.query('bad'),/^Error: query_execution_failed$/);
    }
} finally { console.error = originalError; }
assert.ok(!logged.some(message => message.includes('private-driver-detail')));
console.log('Provider row ownership, tenant isolation, SQLite/D1 parity, PostgREST shapes and opaque errors passed');
