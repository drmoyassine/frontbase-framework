// Run with the two cold build directories A and B and their timestamped pnpm logs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const root = path.resolve(process.argv[2]);
const read = (p) => fs.readFileSync(p, 'utf8');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
let csv = 'revision,phase,project,startSeconds,endSeconds,wallSeconds\n';
let artifacts = 'revision,output,raw,gzip9,sha256\n';
for (const rev of ['A', 'B']) {
  const dir = path.join(root, rev);
  for (const phase of ['build', 'check']) {
    const starts = new Map();
    for (const line of read(path.join(root, rev + '-' + phase + '.log')).split(/\r?\n/)) {
      const match = line.match(/^(\d+\.\d+) (\S+) (build|check)(\$ |: Done$)/);
      if (!match) continue;
      const [, time, key, action, kind] = match;
      assert.equal(action, phase);
      if (kind.startsWith('$')) starts.set(key, Number(time));
      else {
        const t = starts.get(key);
        assert(t > 0, key);
        csv += [rev, phase, key, t, time, (+time - t).toFixed(3)].join(',') + '\n';
        starts.delete(key);
      }
    }
    assert.equal(starts.size, 0);
  }
  const cf = path.join(dir, 'examples/cf-full');
  for (const file of [
    'dist/node.mjs',
    'dist/worker.mjs',
    'dist/pg-worker.mjs',
    'dist/deno.mjs',
    'dist/vercel.mjs',
    'console-dist/react/hydrate.js',
  ]) {
    const data = fs.readFileSync(path.join(cf, file));
    artifacts +=
      [rev, file, data.length, gzipSync(data, { level: 9 }).length, sha(data)].join(',') + '\n';
  }
  assert.equal(
    sha(fs.readFileSync(path.join(cf, 'dist/vercel.mjs'))),
    sha(fs.readFileSync(path.join(cf, 'api/cms.mjs'))),
  );
  assert.equal(
    sha(fs.readFileSync(path.join(cf, 'console-dist/react/hydrate.js'))),
    sha(fs.readFileSync(path.join(dir, 'packages/hydrate/dist/hydrate.js'))),
  );
  const run = (file, cwd = dir) =>
    execFileSync(process.execPath, [file], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  console.log(rev, run('scripts/docker-gate.mjs').trim().slice(-105));
  const bd = path.join(dir, 'packages/builder');
  if (rev === 'A') {
    try {
      run('test/no-leak.mjs', bd);
    } catch (e) {
      assert.match(String(e.stderr), /ENOENT.*Canvas\.tsx/);
      console.log('A historical check references deleted Canvas.tsx');
    }
    const cur = path.join(bd, 'test/p13-merged-check.mjs');
    const body = read(path.join(root, 'B/packages/builder/test/no-leak.mjs'));
    if (!fs.existsSync(cur)) fs.writeFileSync(cur, body, { flag: 'wx' });
    assert.equal(read(cur), body);
    console.log(rev, run(cur, bd).trim().split('\n').pop());
  } else console.log(rev, run('test/no-leak.mjs', bd).trim().split('\n').pop());
}
fs.writeFileSync(path.join(root, 'packages.csv'), csv);
fs.writeFileSync(path.join(root, 'assets.csv'), artifacts);
