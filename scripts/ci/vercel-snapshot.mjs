import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Build overwrites the working API entry. Compare the neutral CI build with
// the committed upload input, even if both generated files now agree.
export function verifyVercelSnapshot(root) {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    const entry = 'examples/cf-full/api/cms.mjs';
    const bundle = 'examples/cf-full/dist/vercel.mjs';
    const committed = git('rev-parse', '--verify', 'HEAD:' + entry);
    const rebuilt = git('hash-object', '--no-filters', bundle);
    if (git('hash-object', '--no-filters', entry) !== rebuilt) {
        throw new Error('Vercel staging failed. api/cms.mjs differs from dist/vercel.mjs.');
    }
    if (committed !== rebuilt) {
        throw new Error(`Stale Vercel snapshot. Run pnpm build --target vercel with no provider overrides and commit ${entry}.`);
    }
    console.log('Vercel Git entry, staged function and build agree at', rebuilt);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    verifyVercelSnapshot(fileURLToPath(new URL('../../', import.meta.url)));
}
