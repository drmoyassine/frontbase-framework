import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function garageVolumeInitialized(volume) {
    const data = join(volume, 'data');
    if (existsSync(data) && readdirSync(data).length) return true;

    const meta = join(volume, 'meta');
    if (!existsSync(meta)) return false;
    const entries = readdirSync(meta, { withFileTypes: true });
    if (!entries.length) return false;
    if (entries.length !== 1 || entries[0].name !== 'db.sqlite' || !entries[0].isFile()) return true;

    // Garage opens SQLite before validating the RPC secret. An empty schema
    // can remain on disk even when the first startup failed before setup.
    const file = pathToFileURL(join(meta, 'db.sqlite'));
    file.searchParams.set('immutable', '1');
    let db;
    try {
        const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
        db = new DatabaseSync(file.href, { readOnly: true });
        return db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get() !== undefined;
    } catch {
        return true;
    } finally {
        db?.close();
    }
}
