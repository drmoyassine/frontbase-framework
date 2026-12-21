// Run from examples/cf-full in each isolated Node 22 build.
// node --input-type=module - <empty-directory> <tag> <pair> <plain|trace> < probe.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
const [root, revision, pair, mode] = process.argv.slice(2);
assert(['plain', 'trace'].includes(mode));
const db = path.join(root, 'state.db');
assert(!fs.existsSync(db));
assert(!process.getuid || process.getuid() !== 0);
const entry = path.resolve('dist/node.mjs');
const sha = createHash('sha256').update(fs.readFileSync(entry)).digest('hex');
const clock = () => Number(process.hrtime.bigint()) / 1e6;
function markers(registerHooks) {
  const clock = () => Number(process.hrtime.bigint()) / 1e6;
  const times = { preload: clock() };
  globalThis.__p13 = (phase) => {
    times[phase] = clock();
  };
  const log = console.log;
  console.log = (...args) => {
    if (String(args[0]).startsWith('[frontbase] CMS listening')) {
      times.listening = clock();
      log('p13=' + JSON.stringify(times));
    }
    log(...args);
  };
  registerHooks({
    load(url, ctx, next) {
      const src = next(url, ctx);
      if (!url.endsWith('/cf-full/dist/node.mjs')) return src;
      let source = Buffer.from(src.source).toString('utf8');
      const before = (needle, label) => {
        if (source.split(needle).length !== 2) throw new Error('marker: ' + label);
        source = source.replace(needle, 'globalThis.__p13("' + label + '");' + needle);
      };
      before('const stateDb2 = resolveStateDb(', 'state');
      before('if (compose?.bundledPostgres) await waitForComposePostgres(', 'stateEnd');
      before('const engine2 = await createCmsEngine(', 'configDone');
      before('await migrateUp(opts.runner, now);', 'migrate');
      source = source.replace(
        'await migrateUp(opts.runner, now);',
        'globalThis.__p13count((await migrateUp(globalThis.__p13runner(opts.runner), now)).length);',
      );
      before(
        'const sessionSecret = await resolveSessionSecret(opts.runner, opts.sessionSecret);',
        'seed',
      );
      before('const consoleApp = await createConsole(', 'console');
      before('const apiApp = await createApiApp(', 'api');
      before('const engine2 = createEngine(', 'engine');
      before('return app;\n}', 'engineDone');
      before('server = serve(\n', 'listen');
      globalThis.__p13count = (n) => {
        times.applied = n;
      };
      globalThis.__p13runner = (runner) => {
        Object.assign(times, {
          execCalls: 0,
          queryCalls: 0,
          batchCalls: 0,
          ledgerCalls: 0,
          ledgerMs: 0,
          driverMs: 0,
        });
        const measured = { ...runner };
        for (const [method, key] of [
          ['query', 'queryCalls'],
          ['exec', 'execCalls'],
          ['atomicWrite', 'batchCalls'],
        ]) {
          if (typeof runner[method] !== 'function') continue;
          measured[method] = async (...args) => {
            times[key]++;
            const ledger = method === 'exec' && args[0].startsWith('INSERT INTO _migrations ');
            const begin = clock();
            try {
              return await runner[method](...args);
            } finally {
              const elapsed = clock() - begin;
              times.driverMs += elapsed;
              if (ledger) {
                times.ledgerCalls++;
                times.ledgerMs += elapsed;
              }
            }
          };
        }
        return measured;
      };
      times.read = clock();
      // ESM dependencies execute before the first top-level statement.
      return { ...src, source: 'globalThis.__p13("importsDone");\n' + source };
    },
  });
}
const hook =
  'data:text/javascript;base64,' +
  Buffer.from(
    "import {registerHooks} from 'node:module';(" + markers.toString() + ')(registerHooks);',
  ).toString('base64');
const host = '127.0.0.1';
function request(port, path) {
  return new Promise((ok, bad) => {
    const req = http.get({ host, port, path, agent: false }, (res) => {
      res.resume();
      res.on('end', () => ok(res.statusCode));
    });
    req.on('error', bad);
    req.setTimeout(5000, () => req.destroy(new Error('Timeout')));
  });
}
for (const phase of ['fresh', 'restart']) {
  const reserve = net.createServer();
  reserve.listen(0, host);
  await once(reserve, 'listening');
  const port = reserve.address().port;
  reserve.close();
  await once(reserve, 'close');
  const env = {
    PORT: String(port),
    HOST: host,
    NODE_ENV: 'production',
    APP_DB_URL: 'file:' + db.replaceAll('\\', '/'),
  };
  for (const key of ['SystemRoot', 'PATH', 'HOME', 'TEMP', 'TMP', 'WINDIR'])
    if (process.env[key]) env[key] = process.env[key];
  const begin = clock();
  const child = spawn(
    process.execPath,
    [...(mode === 'trace' ? ['--import', hook] : []), 'dist/node.mjs'],
    { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  const ended = once(child, 'exit');
  let stdout = '',
    stderr = '';
  const timeout = setTimeout(() => child.kill('SIGKILL'), 60000);
  child.stderr.on('data', (buf) => {
    stderr += buf;
  });
  try {
    const listen = await new Promise((ok, bad) => {
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
        if (stdout.includes('CMS listening on')) ok(clock());
      });
      child.on('error', bad);
      child.on('exit', () =>
        bad(
          new Error(
            'boot failed ' +
              stderr
                .split('\n')
                .filter((s) => /Error|marker:|Exception/.test(s) && s.length < 240)
                .slice(-3)
                .join(' '),
          ),
        ),
      );
    });
    const health = await request(port, '/health');
    const end = clock();
    const auth = await request(port, '/api/pages/');
    assert.equal(health, 200);
    assert.equal(auth, 401);
    const row = {
      revision,
      pair: +pair,
      mode,
      phase,
      node: process.version,
      sha,
      listenMs: listen - begin,
      healthyMs: end - begin,
      requestMs: end - listen,
      health,
      auth,
    };
    if (mode === 'trace') {
      const p = JSON.parse(stdout.match(/^p13=(.+)$/m)[1]);
      const labels = [
        'preload',
        'read',
        'importsDone',
        'state',
        'stateEnd',
        'configDone',
        'migrate',
        'seed',
        'console',
        'api',
        'engine',
        'engineDone',
        'listen',
        'listening',
      ];
      const stages = [
        'processMs',
        'readMs',
        'importsMs',
        'initMs',
        'sqliteMs',
        'configMs',
        'cmsMs',
        'migrationMs',
        'seedMs',
        'consoleMs',
        'apiMs',
        'engineMs',
        'postMs',
        'bindMs',
      ];
      for (const [i, key] of labels.entries()) {
        row[stages[i]] = p[key] - (i ? p[labels[i - 1]] : begin);
        assert(row[stages[i]] >= 0, key);
      }
      for (const key of [
        'execCalls',
        'queryCalls',
        'batchCalls',
        'ledgerCalls',
        'ledgerMs',
        'driverMs',
        'applied',
      ])
        row[key] = p[key];
      assert(phase === 'fresh' ? row.applied > 0 : row.applied === 0);
    }
    assert(fs.statSync(db).size > 0);
    console.log(
      JSON.stringify(row, (key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)),
    );
  } finally {
    child.kill('SIGTERM');
    await ended;
    clearTimeout(timeout);
  }
}
