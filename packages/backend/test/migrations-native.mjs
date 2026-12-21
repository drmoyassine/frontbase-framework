// Exercise the actual native driver in separate processes, including loss of
// the process between writing a migration batch and committing it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sqliteRunner } from '@frontbase/edge-infra';
import { appliedVersions, MIGRATIONS, migrateUp } from '../dist/db/migrations.js';

const [, script, phase, url] = process.argv;
const versions = MIGRATIONS.map(m => m.version);
const probe = { version: versions.at(-1) + 1, name: 'probe', up: ['CREATE TABLE probe(id INTEGER)'], down: [] };
if (!phase) {
    const root = mkdtempSync(join(tmpdir(), 'frontbase-migrations-'));
    const file = 'file:' + join(root, 'state.db').replaceAll('\\', '/');
    const start = async mode => {
        const child = spawn(process.execPath, [script, mode, file], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
        let output = '';
        child.stdout.on('data', data => { output += data; });
        const [code] = await once(child, 'close');
        assert.equal(code, mode === 'interrupt' ? 77 : 0, mode);
        return output;
    };
    try {
        const results = await Promise.all([start('install'), start('install')]);
        assert.deepEqual(results.map(x => JSON.parse(x).length).sort((a,b) => a-b), [0, versions.length]);
        await start('contend');
        await start('fail');
        await start('interrupt');
        await start('restart');
        console.log('PASS native file migration batching, concurrent installation, rollback, interruption and restart');
    } finally {
        rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
} else {
    const db = sqliteRunner(url);
    assert.equal(db.transaction, undefined, 'ordinary writes retain the existing runner contract');
    assert.equal(typeof db.sqliteMigrationTransaction, 'function');
    let batches = 0;
    const runner = { ...db, sqliteMigrationTransaction: work => db.sqliteMigrationTransaction(tx => work({
        ...tx, atomicWrite: async statements => {
            batches++;
            await tx.atomicWrite(statements);
            if (phase === 'interrupt') process.exit(77);
        },
    })) };
    try {
        if (phase === 'contend') {
            // Force a failed BEGIN before the winning writer commits. The contender
            // must see the committed ledger and be able to finish its own transaction.
            const contender = sqliteRunner(url);
            try {
                await db.sqliteMigrationTransaction(async tx => {
                    await tx.exec('CREATE TABLE lock_winner(id INTEGER)');
                    await assert.rejects(contender.sqliteMigrationTransaction(async () => {
                        assert.fail('second writer entered while locked');
                    }), { code: 'SQLITE_BUSY' });
                });
                assert.deepEqual(await migrateUp(contender), []);
                assert.deepEqual(await appliedVersions(contender), versions);
                await contender.exec('DROP TABLE lock_winner');
            } finally {
                contender.close();
            }
        } else if (phase === 'install') {
            const applied = await migrateUp(runner);
            assert.equal(batches, applied.length ? 1 : 0);
            assert.deepEqual(await appliedVersions(db), versions);
            console.log(JSON.stringify(applied));
        } else if (phase === 'interrupt') {
            await migrateUp(runner, undefined, [probe]);
            assert.fail('interrupt hook was skipped');
        } else {
            if (phase === 'fail') {
                const bad = { ...probe, version: probe.version + 1, up: ['INSERT INTO missing_table VALUES (1)'] };
                await assert.rejects(migrateUp(runner, undefined, [probe, bad]), /missing_table/);
                assert.equal(batches, 1);
            }
            assert.deepEqual(await appliedVersions(db), versions);
            assert.deepEqual(await db.query("SELECT name FROM sqlite_master WHERE name='probe'"), []);
            if (phase === 'restart') {
                assert.deepEqual(await migrateUp(runner), []);
                assert.equal(batches, 0);
                assert.deepEqual(await migrateUp(runner, undefined, [probe]), [probe.version]);
                assert.deepEqual(await appliedVersions(db), [...versions, probe.version]);
                for (const memory of [':memory:', 'file::memory:']) {
                    const mem = sqliteRunner(memory);
                    try {
                        assert.equal(mem.sqliteMigrationTransaction, undefined);
                        await migrateUp(mem, undefined, [probe]);
                        assert.deepEqual(await appliedVersions(mem), [probe.version]);
                    } finally { mem.close(); }
                }
            }
        }
    } finally { db.close(); }
}
