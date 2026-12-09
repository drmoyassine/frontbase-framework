import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(packageRoot, 'dist');
const readManifest = directory => JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8'));
const release = readManifest(packageRoot);
const modules = [
  { name: 'agent', source: resolve(packageRoot, '../agent') },
  { name: 'liteparse', source: resolve(packageRoot, '../liteparse') },
];
const exports = {};
const dependencies = {};
const peerDependencies = {};
const peerDependenciesMeta = {};

function mergeDependencies(destination, source) {
  for (const [name, version] of Object.entries(source ?? {})) {
    if (Object.hasOwn(destination, name) && destination[name] !== version) {
      throw new Error('Conflicting package metadata for ' + name);
    }
    destination[name] = version;
  }
}

function rebaseExport(value, name) {
  if (typeof value === 'string') {
    const target = './' + name + '/' + value.slice(2);
    if (!value.startsWith('./') || !existsSync(resolve(output, target))) {
      throw new Error('Missing release entry point ' + target);
    }
    return target;
  }
  return Object.fromEntries(Object.entries(value).map(([key, target]) => [key, rebaseExport(target, name)]));
}

if (existsSync(output)) {
  if (lstatSync(output).isSymbolicLink()) throw new Error('Release directory must not be a symlink');
  rmSync(output, { recursive: true });
}
mkdirSync(output);
for (const { name, source } of modules) {
  const manifest = readManifest(source);
  const directory = resolve(output, name);
  for (const path of manifest.files ?? ['dist', 'README.md', 'LICENSE']) {
    cpSync(resolve(source, path), resolve(directory, path), { recursive: true });
  }
  for (const [subpath, target] of Object.entries(manifest.exports)) {
    const key = subpath === '.' ? './' + name : './' + name + subpath.slice(1);
    exports[key] = rebaseExport(target, name);
  }
  mergeDependencies(dependencies, manifest.dependencies);
  mergeDependencies(peerDependencies, manifest.peerDependencies);
  Object.assign(peerDependenciesMeta, manifest.peerDependenciesMeta);
}

for (const name of new Set([...Object.keys(dependencies), ...Object.keys(release.dependencies)])) {
  if (dependencies[name] !== release.dependencies[name]) {
    throw new Error('Update the workspace distribution dependency ' + name + ' to match its source package');
  }
}
const browserPackage = resolve(packageRoot, '../frontagent');
const browserRuntime = resolve(output, 'agent/browser-runtime');
mkdirSync(browserRuntime);
for (const file of ['dist', 'index.d.ts', 'LICENSE', 'THIRD-PARTY-NOTICES.txt']) {
  cpSync(resolve(browserPackage, file), resolve(browserRuntime, file), { recursive: true });
}
exports['./agent/browser-runtime'] = {
  types: './agent/browser-runtime/index.d.ts',
  import: './agent/browser-runtime/dist/frontagent.js',
};

const dockerRuntime = resolve(output, 'agent/docker');
mkdirSync(resolve(dockerRuntime, 'scripts/self-host'), { recursive: true });
for (const file of ['FrontAgent.Dockerfile', 'start-frontagent.sh']) {
  cpSync(resolve(packageRoot, '../../scripts/self-host', file), resolve(dockerRuntime, 'scripts/self-host', file));
}
writeFileSync(resolve(dockerRuntime, 'index.js'),
  "export const buildContext = new URL('./scripts/self-host/', import.meta.url);\n" +
  "export const dockerfile = new URL('./scripts/self-host/FrontAgent.Dockerfile', import.meta.url);\n");
writeFileSync(resolve(dockerRuntime, 'index.d.ts'),
  'export declare const buildContext: URL;\nexport declare const dockerfile: URL;\n');
exports['./agent/docker'] = { types: './agent/docker/index.d.ts', import: './agent/docker/index.js' };
cpSync(resolve(packageRoot, 'README.md'), resolve(output, 'README.md'));
cpSync(resolve(output, 'agent/LICENSE'), resolve(output, 'LICENSE'));
cpSync(resolve(modules[1].source, 'node_modules/xlsx/LICENSE'), resolve(output, 'LICENSE-SHEETJS'));
const { name, version, description, type, repository, license, engines } = release;
writeFileSync(resolve(output, 'package.json'), JSON.stringify({
  name, version, description, type, repository, license, engines, exports,
  dependencies, peerDependencies, peerDependenciesMeta,
  files: ['agent', 'liteparse', 'LICENSE', 'LICENSE-SHEETJS', 'README.md'],
  publishConfig: { access: 'public' },
}, null, 2) + '\n');
console.log(name + '@' + version + ' staged with ' + Object.keys(exports).length + ' subpath exports');
