import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { garageVolumeInitialized } from './self-host/garage-state.mjs';

test('Garage first boot can reuse an empty SQLite file without changing the volume', t => {
    const volume = mkdtempSync(join(realpathSync(tmpdir()), 'frontbase-garage-'));
    t.after(() => rmSync(volume, { recursive: true, force: true }));
    const meta = join(volume, 'meta');
    const data = join(volume, 'data');
    assert.equal(garageVolumeInitialized(volume), false);
    mkdirSync(meta);
    mkdirSync(data);
    const file = join(meta, 'db.sqlite');
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = WAL');
    db.close();
    assert.equal(garageVolumeInitialized(volume), false);
    assert.deepEqual(readdirSync(meta), ['db.sqlite']);

    const journal = file + '-wal';
    writeFileSync(journal, '');
    assert.equal(garageVolumeInitialized(volume), false);
    assert.deepEqual(readdirSync(meta).sort(), ['db.sqlite', 'db.sqlite-wal']);
    writeFileSync(journal, 'Potential uncheckpointed state');
    assert.equal(garageVolumeInitialized(volume), true);
    rmSync(journal);

    const marker = join(meta, 'node_key');
    writeFileSync(marker, 'identity');
    assert.equal(garageVolumeInitialized(volume), true);
    rmSync(marker);

    const object = join(data, 'persisted-object');
    writeFileSync(object, 'object');
    assert.equal(garageVolumeInitialized(volume), true);
    rmSync(object);

    const initialized = new DatabaseSync(file);
    initialized.exec('CREATE TABLE garage_state (value TEXT)');
    initialized.close();
    assert.equal(garageVolumeInitialized(volume), true);

    writeFileSync(file, 'Unreadable database');
    assert.equal(garageVolumeInitialized(volume), true);
});
