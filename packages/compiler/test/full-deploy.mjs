import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { deployCommand } from '../dist/cli/deploy.js';

const cwd = mkdtempSync(join(tmpdir(), 'frontbase-full-'));
function write(file, contents) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), contents);
}
write('package.json', JSON.stringify({ frontbase: { full: 1 } }));
write('vercel.json', JSON.stringify({ outputDirectory: 'console-dist' }));
write('.env', 'SECRET=do-not-stage');
write('wrangler.jsonc', JSON.stringify({ d1_databases: [{ binding: 'DB' }] }));
write('node_modules/wrangler/bin/wrangler.js', `
    require('node:fs').writeFileSync('invocation.json', JSON.stringify(process.argv.slice(2)));
`);
const app = 'node_modules/@frontbase-framework/frontbase/app/';
write(app + 'dist/vercel.mjs', 'export default {fetch(){}}');
write(app + 'console-dist/frontbase-admin/index.html', '<title>Console</title>');
const run = (target, options = {}) => deployCommand(cwd, { target, ...options });
for (const [target, flags] of [
    ['docker', { prod: true }], ['cloudflare', { setupLink: true }], ['vercel', { d1DatabaseId: 'wrong' }],
    ['vercel', { secretsFile: '.env' }], ['docker', { interactive: true, dryRun: true }],
    ['cloudflare', { d1DatabaseId: 'wrong' }], ['other', {}],
]) assert.equal((await run(target, flags)).ok, false);
assert.ok(!existsSync(join(cwd, 'invocation.json')));
assert.ok((await run('vercel', { dryRun: true })).ok);
assert.ok(!existsSync(join(cwd, '.frontbase/vercel/.env')));
assert.match(readFileSync(join(cwd, '.frontbase/vercel/api/cms.mjs'), 'utf8'), /import handler from '\.\.\/function\.mjs'/);
assert.equal(readFileSync(join(cwd, '.frontbase/vercel/function.mjs'), 'utf8'), 'export default {fetch(){}}');
const id = '01234567-0123-0123-0123-0123456789ab';
const config = () => JSON.parse(readFileSync(join(cwd, 'wrangler.jsonc'))).d1_databases[0];
assert.ok((await run('cloudflare', { dryRun: true, d1DatabaseId: id })).ok);
assert.equal(config().database_id, undefined);
const args = () => JSON.parse(readFileSync(join(cwd, 'invocation.json')));
assert.ok(args().includes('--dry-run'));
assert.ok((await run('cloudflare', { d1DatabaseId: id, secretsFile: '.env' })).ok);
assert.equal(config().database_id, id);
assert.ok(args().includes('--keep-vars'));
assert.deepEqual(args().slice(-2), ['--secrets-file', join(cwd, '.env')]);
assert.equal((await run('cloudflare', { d1DatabaseId: id.replace('0123', 'dead') })).ok, false);
assert.equal(config().database_id, id);
console.log('Full app dispatch, isolation, D1 binding and incompatible flags passed');
