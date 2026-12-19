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
const standaloneImports = new Map();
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
    // Both the edge-infra adapter and the application host use this client.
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

function mapExportTargets(value, map) {
    if (typeof value === 'string') return map(value);
    return Object.fromEntries(Object.entries(value).map(([key, target]) => [key, mapExportTargets(target, map)]));
}

function rebaseExport(value, name) {
    return mapExportTargets(value, file => {
        const target = './' + name + '/' + file.slice(2);
        if (!file.startsWith('./') || !existsSync(resolve(output, target))) {
            throw new Error('Missing release entry point ' + target);
        }
        return target;
    });
}

/** Rebase only module specifiers, including import types and import.meta.resolve. */
function isolateModuleImports(file, references) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('@frontbase/')) return;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const edits = [];
    function specifier(node) {
        if (!node || !ts.isStringLiteralLike(node) || !node.text.startsWith('@frontbase/')) return;
        const mapped = '#' + node.text.slice(1);
        if (!Object.hasOwn(imports, mapped)) throw new Error('Unstaged module ' + node.text + ' in ' + file);
        references.add(mapped);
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

function isolateTree(directory, references) {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
        const file = resolve(directory, item.name);
        if (item.isDirectory()) isolateTree(file, references);
        else if (['.js', '.mjs', '.cjs', '.ts', '.cts', '.mts'].includes(extname(file))) isolateModuleImports(file, references);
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
        // tsc leaves old output directories behind when upgrading a checkout.
        // Skip the retired router tree in both the framework and its standalone copy.
        const retired = name === 'backend' ? resolve(source, 'dist', 'compat') : undefined;
        cpSync(resolve(source, path), resolve(directory, path), {
            recursive: true,
            filter: retired ? file => file !== retired : undefined,
        });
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
for (const name of modules) {
    const references = new Set();
    isolateTree(resolve(output, name, 'dist'), references);
    standaloneImports.set(name, references);
}

const browserPackage = resolve(root, 'packages/frontagent');
const browserRuntime = resolve(output, 'agent/browser-runtime');
mkdirSync(browserRuntime);
for (const file of ['index.d.ts', 'LICENSE', 'THIRD-PARTY-NOTICES.txt']) {
    cpSync(resolve(browserPackage, file), resolve(browserRuntime, file), { recursive: true });
}
exports['./agent/browser-runtime'] = {
    types: './agent/browser-runtime/index.d.ts',
    // Reuse the self-contained SDK served by the console. The standalone archive ships its own copy.
    import: './app/console-dist/frontbase-admin/frontagent/frontagent.js',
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
for (const file of ['node.mjs', 'worker.mjs', 'pg-worker.mjs', 'vercel.mjs']) {
    cpSync(resolve(host, 'dist', file), resolve(output, 'app/dist', file));
}
isolateModuleImports(resolve(output, 'app/dist/node.mjs'), new Set());

// Ship the reviewed self-host files with both CLIs. npm omits some dotfiles,
// so carry them as text in a single manifest and restore their names at init.
const templates = {};
for (const path of [
    'docker-compose.yml', '.env.example',
    ...['compose-init.mjs', 'garage-state.mjs', 'install-secrets.mjs', 'init-env.mjs',
        'Garage.Dockerfile', 'garage.toml', 'FrontAgent.Dockerfile', 'start-frontagent.sh',
        'postgres-init.sql', 'tools-service.mjs', 'tools-execute.mjs'].map(file => 'scripts/self-host/' + file),
]) {
    templates[path === 'docker-compose.yml' ? 'compose.yaml' : path] =
        readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
}
const { env: nativeSetup, ...vercel } = JSON.parse(readFileSync(resolve(host, 'vercel.json'), 'utf8'));
templates['vercel.json'] = JSON.stringify({ ...vercel, buildCommand: '', installCommand: '' }, null, 2) + '\n';
writeFileSync(resolve(output, 'compiler/dist/cli/full-project.json'), JSON.stringify(templates));
// A Cloud deployment can leave a second, platform-only console beside
// frontbase-admin. Neither self-host package should ship that tree.
const consoleAssets = resolve(host, 'console-dist');
const cloudConsole = resolve(consoleAssets, 'admin');
cpSync(consoleAssets, resolve(output, 'app/console-dist'), {
    recursive: true, filter: path => path !== cloudConsole && !path.endsWith('.tgz'),
});
assert(existsSync(resolve(output, exports['./agent/browser-runtime'].import)), 'Missing console browser SDK');
assetExport('console', 'console', { assetsDirectory: '../app/console-dist/' });
assetExport('app', 'app', {
    nodeEntrypoint: './dist/node.mjs',
    vercelEntrypoint: './dist/vercel.mjs',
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
const { name, version, description, type, repository, license, engines, homepage, bugs, keywords } = release;
const { publishConfig } = release;
writeFileSync(resolve(output, 'package.json'), JSON.stringify({
    name, version, description, type, repository, license, engines, homepage, bugs, keywords, exports, imports,
    bin: { frontbase: './compiler/bin/frontbase.mjs' },
    dependencies, optionalDependencies, peerDependencies, peerDependenciesMeta,
    bundledDependencies: ['drizzle-orm', '@supabase/auth-js', '@supabase/supabase-js'],
    files: [...modules, 'console', 'app', 'LICENSE', 'LICENSE-SHEETJS', 'NOTICE', 'README.md'],
    publishConfig,
}, null, 2) + '\n');
console.log(name + '@' + version + ' staged with ' + Object.keys(exports).length + ' exports');

const standalonePackages = [...modules, 'console'];
const publicScope = name.split('/')[0];
const publicNameFor = module => publicScope + '/' + module;

function standaloneDependencies(source) {
    const result = {};
    mergeDependencies(result, source);
    for (const dependency of Object.keys(source ?? {})) {
        const module = dependency.split('/')[1];
        if (dependency === '@frontbase/' + module && standalonePackages.includes(module)) {
            result[publicNameFor(module)] = version;
        }
    }
    return result;
}

const consoleMetadata = {
    type: 'module', description: 'Compiled Frontbase admin console, first-admin setup, and frontend hydration assets.',
    repository: { ...repository, directory: 'packages/console' }, files: ['index.js', 'index.d.ts', 'console-dist'],
};

for (const module of standalonePackages) {
    const source = module === 'console' ? consoleMetadata
        : readManifest(resolve(root, 'packages', module));
    const moduleRepository = source.repository ?? { ...repository, directory: 'packages/' + module };
    const destination = resolve(output, 'standalone', module);
    cpSync(resolve(output, module), destination, { recursive: true });
    const readme = resolve(packageRoot, 'standalone', module + '.md');
    if (existsSync(readme)) {
        cpSync(readme, resolve(destination, 'README.md'));
    } else {
        const title = module.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
        const publicName = publicNameFor(module);
        const sourceLink = 'https://github.com/drmoyassine/frontbase-framework/tree/main/' + moduleRepository.directory;
        writeFileSync(resolve(destination, 'README.md'), [
            '# Frontbase ' + title, '', source.description, '',
            '> Standalone Developer Preview', '',
            '```sh', 'npm install ' + publicName, '```', '',
            'See the [Frontbase npm guide](https://github.com/drmoyassine/frontbase-framework/blob/main/packages/frontbase/README.md) for the full starter and supported deployment paths.',
            '[Package source](' + sourceLink + ')', '',
        ].join('\n'));
    }

    const prefix = './' + module;
    const publicExports = Object.fromEntries(Object.entries(exports)
        .filter(([entry]) => entry === prefix || entry.startsWith(prefix + '/'))
        .map(([entry, target]) => [
            '.' + entry.slice(prefix.length),
            mapExportTargets(target, file => './' + file.slice(prefix.length + 1)),
        ]));
    const runtimeDependencies = standaloneDependencies(source.dependencies);
    const standaloneOptional = standaloneDependencies(source.optionalDependencies);
    const standalonePeers = standaloneDependencies(source.peerDependencies);
    const standalonePeerMeta = Object.fromEntries(Object.entries(source.peerDependenciesMeta ?? {}).map(([dependency, meta]) => [
        dependency.startsWith('@frontbase/') ? publicNameFor(dependency.split('/')[1]) : dependency, meta,
    ]));
    const publicImports = {};
    for (const specifier of standaloneImports.get(module) ?? []) {
        const [, dependency, ...subpath] = specifier.split('/');
        const target = publicNameFor(dependency);
        publicImports[specifier] = [target, ...subpath].join('/');
        if (dependency !== module && !Object.hasOwn(standalonePeers, target)
            && !Object.hasOwn(standaloneOptional, target)) runtimeDependencies[target] = version;
    }

    const bundledDependencies = [];
    const files = new Set([...(source.files ?? ['dist']), 'README.md', 'LICENSE']);
    const licenseFile = resolve(destination, 'LICENSE');
    const notices = [];
    if (!existsSync(licenseFile)) cpSync(resolve(output, 'LICENSE'), licenseFile);
    if (module === 'agent') {
        cpSync(resolve(browserPackage, 'dist'), resolve(destination, 'browser-runtime/dist'), { recursive: true });
        publicExports['./browser-runtime'].import = './browser-runtime/dist/frontagent.js';
        for (const dependency of ['@supabase/auth-js', '@supabase/supabase-js']) {
            const staged = resolve(output, 'node_modules', dependency);
            cpSync(staged, resolve(destination, 'node_modules', dependency), { recursive: true });
            const manifest = readManifest(staged);
            runtimeDependencies[dependency] = manifest.version;
            mergeDependencies(runtimeDependencies, manifest.dependencies);
            bundledDependencies.push(dependency);
        }
        runtimeDependencies['@types/json-schema'] = dependencies['@types/json-schema'];
        cpSync(resolve(output, 'LICENSE'), resolve(destination, 'LICENSE-FRONTBASE'));
        files.add('browser-runtime').add('docker').add('LICENSE-FRONTBASE');
        notices.push('The bundled Supabase SDK retains its upstream JavaScript and license. The WebAuthn declaration contains the release compatibility correction.');
    }
    if (module === 'backend') {
        cpSync(resolve(output, 'node_modules/drizzle-orm'), resolve(destination, 'node_modules/drizzle-orm'), { recursive: true });
        bundledDependencies.push('drizzle-orm');
        notices.push(drizzleNotice);
    }
    if (module === 'console') {
        cpSync(resolve(output, 'app/console-dist'), resolve(destination, 'console-dist'), { recursive: true });
        const entry = resolve(destination, 'index.js');
        writeFileSync(entry, readFileSync(entry, 'utf8').replace('../app/console-dist/', './console-dist/'));
    }
    if (['liteparse', 'console'].includes(module)) {
        cpSync(resolve(output, 'LICENSE-SHEETJS'), resolve(destination, 'LICENSE-SHEETJS'));
        files.add('LICENSE-SHEETJS');
    }
    if (module === 'console') {
        for (const library of ['agent', 'liteparse']) {
            const filename = 'LICENSE-' + library.toUpperCase();
            cpSync(resolve(output, library, 'LICENSE'), resolve(destination, filename));
            files.add(filename);
        }
    }
    if (notices.length) {
        writeFileSync(resolve(destination, 'NOTICE'), notices.join('\n') + '\n');
        files.add('NOTICE');
    }
    for (const dependency of Object.keys(runtimeDependencies)) delete standaloneOptional[dependency];

    const publicName = publicNameFor(module);
    const standaloneLicense = ['agent', 'liteparse', 'console'].includes(module)
        ? 'MIT AND Apache-2.0' : source.license;
    writeFileSync(resolve(destination, 'package.json'), JSON.stringify({
        name: publicName, version, description: source.description, type: source.type,
        repository: moduleRepository, homepage, bugs, keywords: source.keywords ?? keywords,
        license: standaloneLicense, engines: source.engines ?? engines,
        main: source.main, module: source.module, types: source.types, bin: source.bin,
        files: [...files], exports: publicExports, imports: publicImports, dependencies: runtimeDependencies,
        optionalDependencies: standaloneOptional, peerDependencies: standalonePeers, peerDependenciesMeta: standalonePeerMeta,
        bundledDependencies, publishConfig,
    }, null, 2) + '\n');
    console.log(publicName + '@' + version + ' staged with ' + Object.keys(publicExports).length + ' exports');
}
