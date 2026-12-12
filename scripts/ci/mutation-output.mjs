import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Hash the actual output tree, including filenames, maps and declarations.
export function fingerprint(root) {
    const runtime = createHash('sha256');
    const types = createHash('sha256');
    let files = 0;
    for (const path of readdirSync(root, {recursive:true}).sort()) {
        const absolute = join(root, path);
        if (!statSync(absolute).isFile()) continue;
        const hash = path.endsWith('.d.ts') ? types : runtime;
        hash.update(path).update('\0').update(createHash('sha256').update(readFileSync(absolute)).digest());
        files++;
    }
    assert.ok(files, 'Missing compiler output in '+root);
    return {runtime:runtime.digest('hex'), types:types.digest('hex')};
}

export function verifyRestored(root, baseline, rebuild) {
    const current = fingerprint(root);
    // Never hide a leaked executable change with a rebuild.
    assert.equal(current.runtime, baseline.runtime, 'Mutation changed runtime output in '+root);
    if (current.types !== baseline.types) {
        // Incremental TypeScript can reorder members in inferred declarations.
        // Repeat the original build and require every byte to match.
        rebuild();
        assert.deepEqual(fingerprint(root), baseline, 'Mutation left a different build in '+root);
    }
}
