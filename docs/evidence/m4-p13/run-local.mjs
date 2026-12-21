// Run on a local Desktop Linux Docker engine. Snapshot only tracked files.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const root = process.argv[2];
const mode = process.argv[3];
const refs = {
  A: 'c3405c009f1eaa5d43bc9716f7a0b9fbcc030df9',
  B: '17a000c882af68bfae2e1cec7bfea075605909c4',
};
const label = 'fb-p13-261221';
const builder = 'fb-p13-261221';
const tag = (id) => label + '-' + id.toLowerCase() + ':bench';
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...options }).trim();
const docker = (...args) => run('docker', args);
const out = (name, value) => fs.appendFileSync(path.join(root, name), JSON.stringify(value) + '\n');
assert.equal(docker('context', 'show'), 'desktop-linux');
if (mode === 'build') {
  for (const id of process.argv.slice(4)) {
    assert(refs[id]);
    assert.equal(docker('image', 'ls', '--format', '{{.ID}}', tag(id)), '');
    const tar = path.join(root, id + '.tar');
    run('git', ['archive', '--format=tar', '-o', tar, refs[id]]);
    const fd = fs.openSync(path.join(root, id + '-docker.log'), 'w');
    const ctx = path.join(root, 'src-' + id);
    fs.mkdirSync(ctx);
    run('tar', ['-xf', tar, '-C', ctx]);
    const begin = performance.now();
    const result = spawnSync(
      'docker',
      [
        'buildx',
        'build',
        '--platform',
        'linux/amd64',
        '--builder',
        builder,
        '--progress=plain',
        '--load',
        '--provenance=false',
        '-t',
        tag(id),
        ctx,
      ],
      { stdio: ['ignore', fd, fd], windowsHide: true },
    );
    const seconds = Number(((performance.now() - begin) / 1000).toFixed(2));
    fs.closeSync(fd);
    if (result.status !== 0) {
      console.log(id, 'build failed', result.status);
      process.exit(1);
    }
    const info = docker('image', 'inspect', tag(id), '--format', '{{.Id}} {{.Size}} {{.Config.User}}');
    console.log({ id, seconds, info });
    out('images.jsonl', { id, seconds, info });
  }
} else {
  const script = fs.readFileSync(
    path.join(root, mode === 'imports' ? 'imports.mjs' : 'probe.mjs'),
    'utf8',
  );
  const samples =
    mode === 'trial'
      ? ['A', 'B']
      : mode === 'imports'
        ? ['AB', 'BA', 'BA', 'AB']
        : ['AB', 'BA', 'BA', 'AB', 'AB', 'BA'];
  for (const [j, ids] of samples.entries()) {
    for (const id of ids) {
      const common = [
        'run',
        '--rm',
        '--pull=never',
        '--network',
        'none',
        '--read-only',
        '--no-healthcheck',
        '--tmpfs',
        '/tmp:rw,noexec,nosuid,size=16m',
        '-i',
        tag(id),
        'node',
        '--input-type=module',
        '-',
      ];
      const args =
        mode === 'imports'
          ? [id, j % 2 ? 'backend' : 'normal', String(j + 1)]
          : ['/data', id, String(j + 1), mode === 'trial' ? 'trace' : mode];
      const result = run('docker', [...common, ...args], { input: script, timeout: 165000 });
      const rows = result.split(/\r?\n/).map((line) => JSON.parse(line));
      assert.equal(rows.length, mode === 'imports' ? 1 : 2);
      for (const row of rows) out(mode + '.jsonl', row);
      console.log(
        mode,
        id,
        j + 1,
        rows.map((x) => x.healthyMs ?? x.n),
      );
    }
  }
}
