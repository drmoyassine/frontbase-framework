// Run under Node 22 in examples/cf-full. Use a new process per order.
// node --input-type=module - <revision> <order> <rep> < imports.mjs
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
const [revision, order, rep] = process.argv.slice(2);
const bundle = readFileSync('dist/node.mjs', 'utf8');
const ids = [
  ...new Set(
    [...bundle.matchAll(/^import .* from "([^"]+)";/gm)]
      .map((m) => m[1])
      .filter((id) => !id.startsWith('node:')),
  ),
];
if (order === 'backend') ids.unshift(...ids.splice(ids.indexOf('@frontbase/backend'), 1));
assert(ids[0] === (order === 'backend' ? '@frontbase/backend' : '@frontbase/edge-infra'));
const groups = new Map();
const group = (url) => {
  let p = url.replaceAll('\\', '/').split('/node_modules/').pop();
  if (url.startsWith('node:')) return 'builtin';
  if (p.includes('/packages/')) return '@frontbase/' + p.split('/packages/').pop().split('/')[0];
  return p
    .split('/')
    .slice(0, p[0] === '@' ? 2 : 1)
    .join('/');
};
let n = 0,
  read = 0,
  resolve = 0;
registerHooks({
  resolve(spec, ctx, next) {
    const t = performance.now();
    try {
      return next(spec, ctx);
    } finally {
      resolve += performance.now() - t;
    }
  },
  load(url, ctx, next) {
    const t = performance.now();
    const r = next(url, ctx);
    const ms = performance.now() - t;
    if (!url.startsWith('node:')) {
      const key = group(url),
        g = groups.get(key) ?? { id: key, loads: 0, bytes: 0 };
      g.loads++;
      g.bytes += r.source ? Buffer.byteLength(r.source) : 0;
      groups.set(key, g);
      n++;
      read += ms;
    }
    return r;
  },
});
const costs = [];
for (const id of ids) {
  const before = [performance.now(), n, read, resolve];
  await import(id);
  costs.push({
    id,
    ms: performance.now() - before[0],
    loads: n - before[1],
    read: read - before[2],
    resolve: resolve - before[3],
  });
}
console.log(
  JSON.stringify(
    {
      revision,
      order,
      rep,
      n,
      read,
      resolve,
      costs,
      groups: [...groups.values()].sort((a, b) => b.loads - a.loads).slice(0, 20),
    },
    (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v),
  ),
);
