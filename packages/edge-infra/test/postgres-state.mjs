import assert from 'node:assert/strict';
import { postgresPlaceholders, postgresStateRunner } from '../dist/index.js';

assert.equal(
    postgresPlaceholders('SELECT * FROM users WHERE email = ? AND tenant_slug = ?'),
    'SELECT * FROM users WHERE email = $1 AND tenant_slug = $2',
);
assert.throws(
    () => postgresStateRunner({ connectionString: 'postgres://example.invalid/db', schema: 'public;drop schema public' }),
    /invalid_postgres_state_schema/,
);
assert.equal(
    postgresPlaceholders("SELECT '?', \"?\", ? -- ?\n/* ? */ WHERE body = $$?$$ AND id = ?"),
    "SELECT '?', \"?\", $1 -- ?\n/* ? */ WHERE body = $$?$$ AND id = $2",
);
assert.equal(
    postgresPlaceholders("SELECT 'it''s ?' AS value, $body$?$body$, ?"),
    "SELECT 'it''s ?' AS value, $body$?$body$, $1",
);

console.log('postgres state placeholder tests: PASS');

import { Client } from 'pg';
import { mock } from 'node:test';

// Simulate a transaction pool that never preserves session settings between queries.
const calls = [];
mock.method(Client.prototype, 'connect', async () => {});
mock.method(Client.prototype, 'end', async () => {});
mock.method(Client.prototype, 'query', async function (sql, params) {
    calls.push(sql);
    if (sql === 'BEGIN') this.inTx = true;
    else if (sql === 'COMMIT' || sql === 'ROLLBACK') this.inTx = this.scoped = false;
    else if (sql === 'SELECT set_config($1, $2, true)') {
        assert.ok(this.inTx);
        assert.deepEqual(params, ['search_path', 'frontbase_cloud']);
        this.scoped = true;
    } else if (!sql.startsWith('CREATE SCHEMA')) {
        assert.ok(this.inTx && this.scoped);
        if (sql === 'fail') throw Error('fixture failure');
    }
    return { rows: [], rowCount: 1 };
});
try {
    const db = postgresStateRunner({ connectionString: 'postgres://example.invalid/db', schema: 'frontbase_cloud' });
    await Promise.all([db.query('SELECT 1'), db.exec('UPDATE sample SET value = ?', [1])]);
    await db.transaction(async tx => { await tx.query('SELECT 2'); await tx.exec('SELECT 3'); });
    await assert.rejects(db.query('fail'), /fixture failure/);
    assert.equal(calls.filter(x => x === 'BEGIN').length, 4);
    assert.equal(calls.filter(x => x === 'COMMIT').length, 3);
    assert.equal(calls.at(-1), 'ROLLBACK');
    // Hyperdrive can finish the SQL and never signal socket close. A completed
    // transaction must not depend on that event. Direct pg still awaits end().
    const closed = [];
    mock.method(Client.prototype, 'end', () => new Promise(resolve => closed.push(resolve)));
    const edge = postgresStateRunner({connectionString:'postgres://example.invalid/db', schema:'frontbase_cloud', hyperdrive:true});
    const direct = db.query('SELECT direct');
    let directDone = false;
    direct.then(() => { directDone = true; });
    try {
        const read = edge.query('SELECT edge');
        const failure = assert.rejects(edge.query('fail'), /fixture failure/);
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(closed.length, 3);
        assert.equal(directDone, false);
        assert.equal(await Promise.race([Promise.all([read, failure]).then(() => 'done'), new Promise(resolve => setImmediate(() => resolve('pending')))]), 'done');
        assert.equal(calls.at(-1), 'ROLLBACK');
    } finally {
        for (const finish of closed) finish();
        await direct;
    }
    console.log('transaction-scoped PostgreSQL schema, rollback and Hyperdrive close: PASS');
} finally {
    mock.restoreAll();
}
