import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {postgresStateRunner,sqliteRunner} from '@frontbase/edge-infra';

// One fresh schema per suite. Never run the integration suite against a remote tenant.
export async function offlineDatabase() {
    const connectionString = process.env.FRONTBASE_TEST_POSTGRES_URL;
    if (!connectionString) {
        const db = sqliteRunner(':memory:');
        return {db, reconnect: () => db, dispose: async () => {}};
    }
    const url = new URL(connectionString);
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(url.search, '');
    assert.equal(url.pathname, '/frontagent_test');
    const schema = 'offline_' + crypto.randomUUID().replaceAll('-', '');
    const reconnect = () => postgresStateRunner({connectionString, schema});
    const {Client} = createRequire(new URL('../../edge-infra/package.json',import.meta.url))('pg');
    return {db: reconnect(), reconnect, async dispose() {
        const admin = new Client({connectionString});
        await admin.connect();
        try { await admin.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
        finally { await admin.end(); }
    }};
}
