import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { drizzleNotice, stageVerifiedDrizzle } from '../../scripts/stage-verified-drizzle.mjs';

const packageRoot = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(packageRoot, '../..');
const output = resolve(packageRoot, 'dist');
const readManifest = directory => JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8'));
const release = readManifest(packageRoot);
const modules = ['agent', 'liteparse', 'builder', 'backend', 'compiler', 'edge-core', 'edge-infra', 'ui-components', 'translation'];
const exports = {};
const imports = {};
const dependencies = {};
const optionalDependencies = {};
const peerDependencies = {};
const peerDependenciesMeta = {};
// These overlapping workspace dependency ranges share the pins qualified in the release.
const unifiedPins = {
    hono: '4.12.28',
    liquidjs: '10.30.0',
    zod: '3.25.76',
    '@supabase/postgrest-js': '2.117.3',
    '@hono/node-server': '1.19.14',
    // The backend manifest also declares an older unused adapter dependency.
    // Every actual libSQL runtime import goes through edge-infra or the host.
    '@libsql/client': '0.17.4',
};

function mergeDependencies(destination, source) {
    for (const [name, sourceVersion] of Object.entries(source ?? {})) {
        if (modules.some(module => name === '@frontbase/' + module)) continue;
        if (sourceVersion.startsWith('workspace:')) throw new Error('Unstaged workspace dependency ' + name);
        const version = unifiedPins[name] ?? sourceVersion;
        if (Object.hasOwn(destination, name) && destination[name] !== version) {
            throw new Error('Conflicting package metadata for ' + name + ': ' + destination[name] + ' and ' + version);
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

/** Rebase only module specifiers, including import types and import.meta.resolve. */
function isolateModuleImports(file) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('@frontbase/')) return;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const edits = [];
    function specifier(node) {
        if (!node || !ts.isStringLiteralLike(node) || !node.text.startsWith('@frontbase/')) return;
        const mapped = '#' + node.text.slice(1);
        if (!Object.hasOwn(imports, mapped)) throw new Error('Unstaged module ' + node.text + ' in ' + file);
        edits.push(node.getStart(source) + 1);
    }
    function walk(node) {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier(node.moduleSpecifier);
        if (ts.isExternalModuleReference(node)) specifier(node.expression);
        if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) specifier(node.argument.literal);
        if (ts.isCallExpression(node)) {
            const expression = node.expression;
            const resolver = ts.isPropertyAccessExpression(expression)
                && expression.name.text === 'resolve' && expression.expression.getText(source) === 'import.meta';
            if (expression.kind === ts.SyntaxKind.ImportKeyword || resolver
                || (ts.isIdentifier(expression) && /^(?:__)?require\d*$/.test(expression.text))) {
                specifier(node.arguments[0]);
            }
        }
        ts.forEachChild(node, walk);
    }
    walk(source);
    let rewritten = text;
    for (const position of edits.sort((a, b) => b - a)) {
        rewritten = rewritten.slice(0, position) + '#' + rewritten.slice(position + 1);
    }
    if (rewritten !== text) writeFileSync(file, rewritten);
}

function isolateTree(directory) {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
        const file = resolve(directory, item.name);
        if (item.isDirectory()) isolateTree(file);
        else if (['.js', '.mjs', '.cjs', '.ts', '.cts', '.mts'].includes(extname(file))) isolateModuleImports(file);
    }
}

function assetExport(name, directory, links) {
    const module = Object.entries(links).map(([key, link]) =>
        'export const ' + key + ' = new URL(' + JSON.stringify(link) + ', import.meta.url);').join('\n');
    const types = Object.keys(links).map(key => 'export declare const ' + key + ': URL;').join('\n');
    mkdirSync(resolve(output, directory), { recursive: true });
    writeFileSync(resolve(output, directory, 'index.js'), module + '\n');
    writeFileSync(resolve(output, directory, 'index.d.ts'), types + '\n');
    exports['./' + name] = { types: './' + directory + '/index.d.ts', import: './' + directory + '/index.js' };
}

if (existsSync(output)) {
    if (lstatSync(output).isSymbolicLink()) throw new Error('Release directory must not be a symlink');
    rmSync(output, { recursive: true });
}
mkdirSync(output);
for (const name of modules) {
    const source = resolve(root, 'packages', name);
    const manifest = readManifest(source);
    const directory = resolve(output, name);
    for (const path of manifest.files ?? ['dist', 'README.md', 'LICENSE']) {
        cpSync(resolve(source, path), resolve(directory, path), { recursive: true });
    }
    for (const [subpath, target] of Object.entries(manifest.exports)) {
        const suffix = subpath === '.' ? name : name + subpath.slice(1);
        const entry = rebaseExport(target, name);
        exports['./' + suffix] = entry;
        imports['#frontbase/' + suffix] = entry;
    }
    mergeDependencies(dependencies, manifest.dependencies);
    mergeDependencies(optionalDependencies, manifest.optionalDependencies);
    mergeDependencies(peerDependencies, manifest.peerDependencies);
    for (const [key, value] of Object.entries(manifest.peerDependenciesMeta ?? {})) {
        if (Object.hasOwn(peerDependencies, key)) peerDependenciesMeta[key] = value;
    }
}
for (const name of modules) isolateTree(resolve(output, name, 'dist'));

const browserPackage = resolve(root, 'packages/frontagent');
const browserRuntime = resolve(output, 'agent/browser-runtime');
mkdirSync(browserRuntime);
for (const file of ['dist', 'index.d.ts', 'LICENSE', 'THIRD-PARTY-NOTICES.txt']) {
    cpSync(resolve(browserPackage, file), resolve(browserRuntime, file), { recursive: true });
}
exports['./agent/browser-runtime'] = {
    types: './agent/browser-runtime/index.d.ts',
    import: './agent/browser-runtime/dist/frontagent.js',
};

const dockerRuntime = resolve(output, 'agent/docker/scripts/self-host');
mkdirSync(dockerRuntime, { recursive: true });
for (const file of ['FrontAgent.Dockerfile', 'start-frontagent.sh']) {
    cpSync(resolve(root, 'scripts/self-host', file), resolve(dockerRuntime, file));
}
assetExport('agent/docker', 'agent/docker', {
    buildContext: './scripts/self-host/',
    dockerfile: './scripts/self-host/FrontAgent.Dockerfile',
});

const host = resolve(root, 'examples/cf-full');
// The host ships pre-built browser bundles and the existing full app entrypoints.
mkdirSync(resolve(output, 'app/dist'), { recursive: true });
for (const file of ['node.mjs', 'worker.mjs', 'pg-worker.mjs']) {
    cpSync(resolve(host, 'dist', file), resolve(output, 'app/dist', file));
}
isolateModuleImports(resolve(output, 'app/dist/node.mjs'));
cpSync(resolve(host, 'console-dist'), resolve(output, 'app/console-dist'), { recursive: true });
assetExport('console', 'console', { assetsDirectory: '../app/console-dist/' });
assetExport('app', 'app', {
    nodeEntrypoint: './dist/node.mjs',
    workerEntrypoint: './dist/worker.mjs',
    assetsDirectory: './console-dist/',
});
const hostManifest = readManifest(host);
const buildOnly = new Set(['@frontbase/admin-console', '@frontbase/console', '@frontbase/hydrate', '@vercel/functions']);
mergeDependencies(dependencies, Object.fromEntries(Object.entries(hostManifest.dependencies).filter(([name]) => !buildOnly.has(name))));
for (const [name, version] of Object.entries(optionalDependencies)) {
    if (!Object.hasOwn(dependencies, name)) continue;
    if (dependencies[name] !== version) throw new Error('Conflicting dependency and optional dependency ' + name);
    delete optionalDependencies[name];
}

// Retain upstream SDK runtime bytes. Its WebAuthn type intentionally supplies its own toJSON shape.
const authVersion = '2.117.3';
const agentRequire = createRequire(resolve(root, 'packages/agent/package.json'));
const sdkEntry = agentRequire.resolve('@supabase/supabase-js');
const sdkRoot = resolve(sdkEntry, '../..');
assert.equal(readManifest(sdkRoot).version, authVersion);
cpSync(sdkRoot, resolve(output, 'node_modules/@supabase/supabase-js'), { recursive: true, dereference: true });
const sdkRequire = createRequire(sdkEntry);
const authRoot = resolve(sdkRequire.resolve('@supabase/auth-js'), '../../..');
assert.equal(readManifest(authRoot).version, authVersion, 'Recheck the SDK declaration patch on auth-js upgrades');
const stagedAuth = resolve(output, 'node_modules/@supabase/auth-js');
cpSync(authRoot, stagedAuth, { recursive: true, dereference: true });
for (const mode of ['main', 'module']) {
    const declaration = resolve(stagedAuth, 'dist', mode, 'lib/webauthn.dom.d.ts');
    const contents = readFileSync(declaration, 'utf8');
    const base = 'extends PublicKeyCredential {';
    assert.equal(contents.split(base).length, 2, 'Supabase WebAuthn declaration changed');
    writeFileSync(declaration, contents.replace(base, "extends Omit<PublicKeyCredential, 'toJSON'> {"));
}
mergeDependencies(dependencies, readManifest(sdkRoot).dependencies);
mergeDependencies(dependencies, readManifest(authRoot).dependencies);
dependencies['@types/json-schema'] = '7.0.15';

stageVerifiedDrizzle(root, output);
cpSync(resolve(packageRoot, 'README.md'), resolve(output, 'README.md'));
cpSync(resolve(root, 'LICENSE'), resolve(output, 'LICENSE'));
cpSync(resolve(root, 'packages/liteparse/node_modules/xlsx/LICENSE'), resolve(output, 'LICENSE-SHEETJS'));
writeFileSync(resolve(output, 'NOTICE'), drizzleNotice + '\n'
    + 'Bundled @supabase/auth-js 2.117.3 with a declaration-only WebAuthn compatibility correction. The upstream license and JavaScript are retained.\n');
const { name, version, description, type, repository, license, engines } = release;
writeFileSync(resolve(output, 'package.json'), JSON.stringify({
    name, version, description, type, repository, license, engines, exports, imports,
    bin: { frontbase: './compiler/bin/frontbase.mjs' },
    dependencies, optionalDependencies, peerDependencies, peerDependenciesMeta,
    bundledDependencies: ['drizzle-orm', '@supabase/auth-js', '@supabase/supabase-js'],
    files: [...modules, 'console', 'app', 'LICENSE', 'LICENSE-SHEETJS', 'NOTICE', 'README.md'],
    publishConfig: { access: 'public', tag: 'next' },
}, null, 2) + '\n');
console.log(name + '@' + version + ' staged with ' + Object.keys(exports).length + ' subpath exports');
