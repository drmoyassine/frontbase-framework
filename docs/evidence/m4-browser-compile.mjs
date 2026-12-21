// Run in a frozen, built workspace at 17a000c8. Use a new scratch directory.
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, symlinkSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const root = process.cwd(),
  out = resolve(process.argv[2]);
const exec = (exe, args, cwd = root) => execFileSync(exe, args, { cwd, stdio: 'inherit' });
for (const [name, ref] of [
  ['base', 'c3405c00'],
  ['main', '17a000c8'],
]) {
  const dir = join(out, name);
  mkdirSync(dir);
  const tar = join(out, name + '.tar');
  exec('git', [
    'archive',
    '-o',
    tar,
    ref,
    'packages/hydrate',
    'packages/console/packages',
    'packages/edge-core',
    'packages/frontagent/src',
    'packages/console/package.json',
    'tsconfig.base.json',
    'package.json',
  ]);
  exec('tar', ['-xf', tar, '-C', dir]);
  // Share pinned external packages. Use the revision's own edge-core build.
  const pkg = join(dir, 'packages'),
    hydrate = join(pkg, 'hydrate');
  for (const p of [
    '',
    'packages/edge-core',
    'packages/console',
    'packages/frontagent',
    'packages/hydrate',
  ]) {
    const from = join(root, p, 'node_modules'),
      to = join(dir, p, 'node_modules');
    if (!existsSync(from)) continue;
    if (p === '') {
      symlinkSync(from, to, 'junction');
      continue;
    }
    mkdirSync(to, { recursive: true });
    for (const key of readdirSync(from)) {
      if (key.startsWith('.')) continue;
      if (key === '@frontbase') {
        mkdirSync(join(to, key));
        for (const sub of readdirSync(join(from, key)))
          symlinkSync(
            sub === 'edge-core' ? join(pkg, 'edge-core') : join(from, key, sub),
            join(to, key, sub),
            'junction',
          );
      } else symlinkSync(join(from, key), join(to, key), 'junction');
    }
  }
  exec(
    process.execPath,
    [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'],
    join(pkg, 'edge-core'),
  );
  const vite = join(root, 'packages/hydrate/node_modules/vite/bin/vite.js');
  exec(process.execPath, [vite, 'build', '--outDir', join(out, name + '-dist')], hydrate);
  if (name !== 'main') continue;
  const entry = join(hydrate, 'src/entry.tsx');
  const source = readFileSync(entry, 'utf8');
  const split = source
    .replace(
      "import { Chart } from './wrappers/Chart';",
      "let pendingChart: Promise<typeof import('./wrappers/Chart')> | undefined;",
    )
    .replace(/    Chart,\s+chart: Chart,/, '')
    .replace(
      'if (!Component) {',
      `if (!Component && componentName.toLowerCase() === 'chart') {
            pendingChart ??= import('./wrappers/Chart');
            pendingChart.then(({Chart}) => {
                if (components.Chart) return;
                components.chart = components.Chart = Chart;
                hydrateReactComponents();
            });
            return;
        }
        if (!Component) {`,
    );
  assert(split.includes('pendingChart ??=') && !split.includes('chart: Chart,'));
  writeFileSync(entry, split);
  exec(process.execPath, [vite, 'build', '--outDir', join(out, 'split-dist')], hydrate);
}
