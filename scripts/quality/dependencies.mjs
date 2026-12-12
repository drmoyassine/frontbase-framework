import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const packageOf = spec => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

export function references(source) {
    const imports = ts.preProcessFile(source, true, true);
    return [...imports.importedFiles, ...imports.typeReferenceDirectives]
        .map(({ fileName }) => packageOf(fileName));
}

export function declarations(manifest) {
    const names = ['dependencies', 'devDependencies', 'optionalDependencies']
        .flatMap(kind => Object.keys(manifest[kind] ?? {}));
    const duplicates = names.filter((name, i) => names.indexOf(name) !== i);
    if (duplicates.length) throw Error(manifest.name + ' repeats direct dependencies: ' + duplicates.join(', '));
    return names;
}

export function inventory() {
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 16 << 20 })
        .toString().split('\0').filter(Boolean);
    // Follow the two workspace globs. Reject new layouts until explicitly supported.
    const globs = readFileSync(resolve(root, 'pnpm-workspace.yaml'), 'utf8')
        .match(/^  - .+$/gm)?.map(line => line.slice(4).trim()).sort();
    if (globs?.join(',') !== 'examples/*,packages/*') throw Error('Review workspace discovery for the new pnpm layout');
    const projects = new Map();
    for (const file of files.filter(f => /^(?:(?:examples|packages)\/[^/]+\/)?package\.json$/.test(f))) {
        const dir = file.split('/').slice(0,-1).join('/') || '.';
        const manifest = json(resolve(root, file));
        projects.set(dir, { manifest, used: new Set() });
    }
    for (const file of files) {
        if (!/\.[cm]?[jt]sx?$/.test(file) || /^(?:docs\/|examples\/cf-full\/api\/cms\.mjs$)/.test(file)) continue;
        const project = projects.get(file.split('/').slice(0,2).join('/')) ?? projects.get('.');
        for (const name of references(readFileSync(resolve(root, file), 'utf8'))) project.used.add(name);
    }
    const rows = [];
    for (const [dir, { manifest, used }] of projects) {
        const scripts = Object.values(manifest.scripts ?? {}).join(' ').split(/[\s;&|]+/);
        for (const name of declarations(manifest)) {
            const file = resolve(root, dir, 'node_modules', name, 'package.json');
            if (!existsSync(file)) {
                if (manifest.optionalDependencies?.[name]) continue;
                throw Error(dir + ' missing ' + name + '. Run pnpm install --frozen-lockfile');
            }
            const { version, bin } = json(file);
            const commands = typeof bin === 'string' ? [name.split('/').at(-1)] : Object.keys(bin ?? {});
            const imported = used.has(name) || commands.some(cmd => scripts.includes(cmd))
                || (name.startsWith('@types/') && used.has(name.slice(7).replace('__', '/')));
            rows.push({ dir, name, version, imported });
        }
    }
    return rows;
}

export function audit(rows, policy) {
    const issues = [];
    const resolutions = new Map();
    const remaining = new Set();
    for (const { dir, names, reason } of policy.indirect) {
        if (!reason.trim() || !names.length) throw Error('Document each indirect dependency group');
        for (const name of names) remaining.add(dir + ' ' + name);
    }
    for (const { dir, name, version, imported } of rows) {
        if (!resolutions.has(name)) resolutions.set(name, new Map());
        resolutions.get(name).set(dir, version);
        if (!imported && !remaining.delete(dir + ' ' + name)) {
            issues.push(dir + ': no static import or script for ' + name + '. Check config, peers and dynamic loading.');
        }
    }
    for (const key of remaining) issues.push('Remove stale indirect exception: ' + key);
    for (const name of new Set([...resolutions.keys(), ...Object.keys(policy.splits)])) {
        const actual = resolutions.get(name) ?? new Map();
        const split = policy.splits[name];
        if (new Set(actual.values()).size < 2) {
            if (split) issues.push('Remove stale version split: ' + name);
            continue;
        }
        const allowed = new Map();
        if (split?.reason?.trim()) {
            for (const [version, dirs] of Object.entries(split.versions)) {
                for (const dir of dirs) allowed.set(dir, version);
            }
        }
        if (actual.size !== allowed.size || [...actual].some(([dir, version]) => allowed.get(dir) !== version)) {
            issues.push(name + ' has a new resolution split: ' + JSON.stringify(Object.fromEntries(actual)));
        }
    }
    return issues;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const rows = inventory();
    const issues = audit(rows, json(new URL('./dependency-policy.json', import.meta.url)));
    console.log(rows.length + ' direct declarations, ' + new Set(rows.map(row => row.name)).size + ' unique names');
    for (const issue of issues) console.error(issue);
    if (issues.length) process.exitCode = 1;
}
