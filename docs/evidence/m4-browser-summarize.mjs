// Usage: node summarize.mjs path/to/paired.csv
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const [header, ...lines] = readFileSync(process.argv[2], 'utf8')
  .trim()
  .split(/\r?\n/)
  .map((line) => line.split(','));
const runs = lines.map((row) =>
  Object.fromEntries(
    header.map((h, i) => [h, row[i] !== '' && Number.isFinite(+row[i]) ? +row[i] : row[i]]),
  ),
);
assert.equal(runs.length, 224);
const key = (p) => [p.r, p.device, p.lang, p.kind].join('/');
const samples = new Map();
for (const p of runs) {
  const set = samples.get(key(p)) ?? {};
  assert(!set[p.variant]);
  set[p.variant] = p;
  samples.set(key(p), set);
  const late = p.kind === 'simple';
  const chart = p.kind === 'chart' || p.kind === 'mixed';
  const chunk = chart && (p.variant === 'split' || p.variant === 'hint');
  assert.equal(p.requests, chunk ? 2 : 1);
  assert.equal(
    p.gzip,
    { base: 391552, main: 391722, split: chart ? 392127 : 275472, hint: 392127 }[p.variant],
  );
  assert(p.readyMs >= p.firstMs && p.firstMs > 0 && p.lcpMs > 0 && p.scriptMs > 0);
  assert.equal(late, p.lateMs > 0);
  assert.equal(p.overflow, 0);
}
const med = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2;
};
const fmt = (v) => Math.round(v * 10) / 10;
const groups = [];
for (const d of ['desktop', 'mobile'])
  for (const l of ['en', 'ar']) {
    for (const k of ['simple', 'kpi', 'chart', 'mixed']) {
      const sets = [1, 2, 3, 4].map((r) => samples.get([r, d, l, k].join('/')));
      for (const x of sets)
        assert(x.base && x.main && x.split && !!x.hint === ['chart', 'mixed'].includes(k));
      for (const a of Object.keys(sets[0]).sort()) {
        const m = (field) => med(sets.map((x) => x[a][field]));
        groups.push(
          [
            d,
            l,
            k,
            a,
            ...['scriptMs', 'firstMs', 'readyMs', 'lcpMs', 'interactionMs', 'blockingMs'].map((f) =>
              fmt(m(f)),
            ),
            m('cls').toFixed(5),
            k === 'simple' ? fmt(m('lateMs')) : '',
          ].join(','),
        );
      }
    }
  }
console.log(
  [
    'device,lang,kind,variant,scriptMs,firstMs,readyMs,lcpMs,interactionMs,blockingMs,cls,lateMs',
    ...groups,
  ].join('\n'),
);
// Equal numbers of cold runs per fixture and language. Negative deltas favor the candidate.
function compare(name, sets, baseline, candidate, field = 'readyMs') {
  const diff = sets.map((s) => s[candidate][field] - s[baseline][field]);
  const stats = [baseline, candidate].map((v) => fmt(med(sets.map((s) => s[v][field]))));
  const mad = med(
    sets.map((s) => {
      const row = sets
        .filter((p) => p.main.kind === s.main.kind && p.main.lang === s.main.lang)
        .map((p) => p[baseline][field]);
      return Math.abs(s[baseline][field] - med(row));
    }),
  );
  console.error(
    [
      name,
      field,
      ...stats,
      fmt(med(diff)),
      diff.filter((x) => x < 0).length,
      diff.length,
      fmt(mad),
    ].join(','),
  );
}
console.error('group,metric,control,candidate,medianDelta,wins,total,controlWithinCellMAD');
for (const device of ['desktop', 'mobile']) {
  const sets = Array.from(samples.values()).filter((s) => s.main.device === device);
  for (const lang of ['en', 'ar']) {
    const group = sets.filter((s) => s.main.lang === lang);
    for (const field of ['readyMs', 'firstMs', 'scriptMs', 'lcpMs', 'interactionMs'])
      compare(device + ' ' + lang, group, 'base', 'main', field);
  }
  for (const field of ['readyMs', 'scriptMs', 'lcpMs', 'interactionMs'])
    compare(
      device + ' no chart',
      sets.filter((s) => !s.hint),
      'main',
      'split',
      field,
    );
  for (const v of ['split', 'hint']) {
    compare(
      device + ' ' + v + ' chart only',
      sets.filter((s) => s.main.kind === 'chart'),
      'main',
      v,
    );
    compare(
      device + ' ' + v + ' mixed',
      sets.filter((s) => s.main.kind === 'mixed'),
      'main',
      v,
    );
  }
  compare(
    device + ' insert',
    sets.filter((s) => s.main.kind === 'simple'),
    'main',
    'split',
    'lateMs',
  );
}
