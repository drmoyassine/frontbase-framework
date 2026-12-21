import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Loading the read layer must never register or load administrative sync routes.
// Use a fresh process so the ESM module cache cannot hide a back-edge.
const route = new URL('../dist/api/routes/sync.js', import.meta.url).href;
const guard = registerHooks({
    load(url, context, next) {
        assert.notEqual(url, route, 'Query consumers must not depend on the administrative sync module');
        return next(url, context);
    },
});
try {
    for (const file of [
        'query/inspection', 'query/filters', 'saved-view-query', 'localized-saved-view',
        'record-fields', 'published-live-access', 'single-table-rpc', 'view-aggregate',
        'form-record-write', 'form-view-choices', 'frontend-records', 'routes/database', 'routes/data-execute',
    ]) await import('../dist/api/' + file + '.js');
} finally {
    guard.deregister();
}

const { inspectTable, listRelationships } = await import('../dist/api/query/inspection.js');
const { parseFilterList, buildWhere } = await import('../dist/api/query/filters.js');
const legacy = await import(route);
for (const [name, fn] of Object.entries({inspectTable, listRelationships, parseFilterList, buildWhere})) {
    assert.equal(legacy[name], fn, 'Compatibility export must forward ' + name);
}
assert.equal((await import('../dist/index.js')).inspectTable, inspectTable);

const columns = [
    { name: 'id', type: 'integer' },
    { name: 'title', type: 'text' },
    { name: 'data', type: 'blob' },
];
const filters = [
    { column: 'id', op: 'in', value: [22, 23] },
    { field: 'data', value: { key: 'value' } },
    { field: 'title', operator: 'not_null' },
];
assert.deepEqual(parseFilterList(JSON.stringify([null, [], ...filters])), filters);
assert.throws(() => parseFilterList({}), /filters_must_be_an_array/);
assert.throws(() => parseFilterList(Array(51).fill(filters[0])), /too_many_filters/);
for (const dialect of ['sqlite','postgres']) {
    const pg = dialect === 'postgres';
    const like = pg ? 'CAST("title" AS TEXT) ILIKE $4' : 'LOWER(CAST("title" AS TEXT)) LIKE LOWER(?)';
    assert.deepEqual(buildWhere(dialect, columns, filters, '大学', ['title']), {
        sql: ' WHERE "id" IN (' + (pg ? '$1, $2' : '?, ?') + ') AND "data" = ' +
            (pg ? '$3' : '?') + ' AND "title" IS NOT NULL AND (' + like + ')',
        params: [22, 23, '{"key":"value"}', '%大学%'],
    });
    assert.deepEqual(buildWhere(dialect, columns, [{field:'id',operator:'gte',value:0}], null, null, 'items'),
        {sql:' WHERE "items"."id" >= ' + (pg ? '$1' : '?'),params:[0]});
    assert.throws(() => buildWhere(dialect, columns, [{field:'missing'}]), /invalid_identifier:missing/);
    assert.throws(() => buildWhere(dialect, columns, [], 'a', ['missing']), /invalid_identifier:missing/);
    assert.throws(() => buildWhere(dialect, columns, [{field:'id',operator:'in',value:[]}]), /invalid_in_filter/);
    assert.throws(() => buildWhere(dialect, columns, [{field:'id',operator:'unsupported'}]), /invalid_filter_operator/);

    const calls = [];
    const runner = { async query(sql, values) {
        calls.push([sql, values]);
        if (sql.includes('sqlite_master') || sql.includes('information_schema.tables')) return [{name:'items'}];
        if (sql.includes('PRAGMA table_info')) return [{name:'id',type:'integer',pk:1,notnull:1}];
        if (sql.includes('information_schema.columns')) {
            assert.deepEqual(values, ['items']);
            return [{column_name:'id',data_type:'integer',primary_key:true,is_nullable:'NO'}];
        }
        if (sql.includes('PRAGMA foreign_key_list')) return [
            {id:1,from:'org',table:'orgs',to:'id'}, {id:2,from:'a'}, {id:2,from:'b'},
        ];
        if (sql.includes('COUNT(*) OVER')) return [
            {source_table:'items',source_column:'org',target_table:'orgs',target_column:'id',key_count:1},
            {key_count:2},
        ];
        throw Error('unexpected query: ' + sql);
    }};
    await assert.rejects(inspectTable(runner,dialect,'missing'),/invalid_identifier:missing/);
    assert.equal(calls.length,1);
    calls.length = 0;
    assert.deepEqual(await inspectTable(runner,dialect,'items',{foreignKeys:false}), {
        table:'items',columns:[{name:'id',type:'integer',primary_key:true,nullable:false,default_value:null}],foreignKeys:[],
    });
    assert.equal(calls.length,2);
    calls.length = 0;
    assert.deepEqual(await listRelationships(runner,dialect), [
        {source_table:'items',source_column:'org',target_table:'orgs',target_column:'id'},
    ]);
    assert.equal(calls.length,pg ? 1 : 2);
}
console.log('Query primitives PASS: SQLite and PostgreSQL metadata, relationship scope, search, filters and parameter order');
