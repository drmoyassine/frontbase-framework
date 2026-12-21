import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
const root = process.argv[2];
const read = (f) =>
  fs
    .readFileSync(path.join(root, f + '.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((l) => JSON.parse(l));
const csv = (name, rows) => {
  const keys = Object.keys(rows[0]);
  fs.writeFileSync(
    path.join(root, name + '.csv'),
    [keys.join(','), ...rows.map((r) => keys.map((k) => r[k]).join(','))].join('\n') + '\n',
  );
};
const median = (xs) => {
  const a = [...xs].sort((a, b) => a - b);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
};
const num = (x) => Number(x.toFixed(1));
const plain = read('plain'),
  trace = read('trace');
const labels = [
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
for (const [mode, list] of [
  ['plain', plain],
  ['trace', trace],
]) {
  assert.equal(list.length, 24);
  assert.equal(new Set(list.map((r) => [r.pair, r.revision, r.phase].join())).size, 24);
  assert.equal(new Set(list.map((r) => r.node)).size, 1);
  for (const row of list) {
    assert.equal(row.mode, mode);
    assert.equal(row.health, 200);
    assert.equal(row.auth, 401);
    if (mode === 'trace') {
      assert(row.phase === 'restart' ? row.applied === 0 : row.applied > 0);
      assert(Math.abs(labels.reduce((sum, k) => sum + row[k], 0) - row.listenMs) < 250);
    }
  }
  csv(mode, list);
  for (const phase of ['fresh', 'restart']) {
    const sets = list.filter((r) => r.phase === phase);
    const m = (a, k) => num(median(a.map((r) => r[k])));
    const a = sets.filter((r) => r.revision === 'A'),
      b = sets.filter((r) => r.revision === 'B');
    const changes = b.map((r) => r.healthyMs - a.find((s) => s.pair === r.pair).healthyMs);
    const same = sets.flatMap((x, i) =>
      sets[i - 1]?.revision === x.revision ? [Math.abs(x.healthyMs - sets[i - 1].healthyMs)] : [],
    );
    console.log(
      mode,
      phase,
      'A, B median, delta, wins, adjacent same-build gaps',
      m(a, 'healthyMs'),
      m(b, 'healthyMs'),
      num(median(changes)),
      changes.filter((v) => v < 0).length,
      same.map(num),
    );
    for (const x of [a, b]) {
      console.log(
        mode,
        phase,
        x[0].revision,
        'min, max, listen, first HTTP',
        [
          Math.min(...x.map((r) => r.healthyMs)),
          Math.max(...x.map((r) => r.healthyMs)),
          m(x, 'listenMs'),
          m(x, 'requestMs'),
        ].map(num),
      );
      if (mode === 'trace') {
        console.log(
          labels.join(','),
          labels.map((k) => m(x, k)).join(','),
          'med import %',
          num(median(x.map((r) => (r.importsMs / r.healthyMs) * 100))),
        );
      }
    }
  }
}
const imports = read('imports');
assert.equal(imports.length, 8);
const flat = [];
for (const x of imports) {
  const { order, revision, rep, costs, n } = x;
  assert.equal(
    costs.reduce((n, c) => n + c.loads, 0),
    n,
  );
  for (const [idx, c] of costs.entries()) flat.push({ revision, order, rep, idx, ...c });
  console.log(
    revision,
    order,
    n,
    'load',
    num(x.read),
    'resolve',
    num(x.resolve),
    'total',
    num(costs.reduce((n, c) => n + c.ms, 0)),
    costs.slice(0, 2).map((c) => [c.id, c.loads, num(c.ms)]),
  );
}
csv('imports', flat);
csv(
  'graph',
  imports.flatMap((r) =>
    r.groups.map((g) => ({ revision: r.revision, order: r.order, rep: r.rep, ...g })),
  ),
);
