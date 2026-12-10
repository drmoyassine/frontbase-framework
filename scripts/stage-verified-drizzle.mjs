import assert from 'node:assert/strict';
import { cpSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

export const drizzleNotice = 'Bundled drizzle-orm 0.36.4, Copyright Drizzle Team, Apache-2.0. Original LICENSE is retained in node_modules/drizzle-orm/LICENSE. Frontbase corrects declaration signatures only; upstream JavaScript is unchanged. See patches/drizzle-orm@0.36.4.patch in the source repository.';

export function stageVerifiedDrizzle(root, destination) {
    const upstream = realpathSync(join(root, 'packages/backend/node_modules/drizzle-orm'));
    assert.equal(JSON.parse(readFileSync(join(upstream, 'package.json'), 'utf8')).version, '0.36.4');
    assert.match(readFileSync(join(upstream, 'sqlite-core/query-builders/query.d.ts'), 'utf8'), /getSQL\(\): SQL;/);
    assert.match(readFileSync(join(upstream, 'mysql-core/query-builders/delete.d.ts'), 'utf8'), /getSQL\(\): SQL;/);
    assert.doesNotMatch(readFileSync(join(upstream, 'sqlite-core/query-builders/select.types.d.ts'), 'utf8'), /ExcludedMethods\s*=\s*'config'/);

    mkdirSync(join(destination, 'node_modules'), { recursive: true });
    const target = join(destination, 'node_modules/drizzle-orm');
    cpSync(upstream, target, { recursive: true, dereference: true });
    const files = [];
    function inventory(directory, prefix = '') {
        for (const item of readdirSync(directory, { withFileTypes: true })) {
            const path = join(directory, item.name);
            const name = prefix + item.name;
            assert.ok(!lstatSync(path).isSymbolicLink());
            if (item.isDirectory()) inventory(path, name + '/');
            else files.push({ path: name, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') });
        }
    }
    inventory(target);
    const expected = JSON.parse(readFileSync(join(root, 'scripts/release-evidence/drizzle-runtime.json'), 'utf8'));
    const runtime = files.filter(file => /\.(?:js|cjs)(?:\.map)?$/.test(file.path))
        .map(file => [file.path, file.sha256]).sort((a, b) => a[0].localeCompare(b[0]));
    assert.equal(runtime.length, expected.files);
    assert.equal(createHash('sha256').update(JSON.stringify(runtime)).digest('hex'), expected.sha256, 'Upstream runtime bytes changed');
    return files;
}
