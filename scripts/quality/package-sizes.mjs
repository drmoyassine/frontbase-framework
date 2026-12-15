import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const cwd = fileURLToPath(new URL('../../packages/frontbase/', import.meta.url));
const json = path => JSON.parse(readFileSync(path, 'utf8'));

export function targets(script, standalone) {
    const paths = ['./dist', ...standalone.map(name => './dist/standalone/' + name)];
    if (!standalone.length || standalone.some(name => !/^[a-z0-9][a-z0-9-]*$/.test(name))) {
        throw Error('Invalid standalone package inventory');
    }
    const [npm, pack, ...args] = script.trim().split(/\s+/);
    const sorted = list => [...list].sort().join(' ');
    if (npm !== 'npm' || pack !== 'pack' || sorted(args) !== sorted(paths)) {
        throw Error('release:pack and the staged package inventory disagree');
    }
    return paths;
}

export function measure() {
    const manifest = json(resolve(cwd, 'package.json'));
    const standalones = readdirSync(resolve(cwd,'dist/standalone'), { withFileTypes: true })
        .filter(entry => entry.isDirectory()).map(entry => entry.name);
    const paths = targets(manifest.scripts['release:pack'], standalones);
    // Use the real npm file selection and gzip settings. No uploads or lifecycle hooks.
    const args = ['pack', '--dry-run', '--ignore-scripts', '--json', ...paths];
    const windows = process.platform === 'win32';
    // Do not forward pnpm-only options that newer npm versions reject.
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
        if (/^npm_config_(?:verify_deps_before_run|_jsr_registry)$/i.test(key)) delete env[key];
    }
    const output = execFileSync(windows ? 'cmd.exe' : 'npm',
        windows ? ['/d','/c','npm.cmd', ...args] : args,
        { cwd, env, encoding: 'utf8', maxBuffer: 64 << 20 });
    // npm 10 returns an array. npm 12 also supports a name-keyed object.
    const records = Object.values(JSON.parse(output));
    for (const path of paths) {
        const name = json(resolve(cwd, path, 'package.json')).name;
        if (records.filter(row => row.name === name).length !== 1) throw Error('Expected one archive for ' + name);
    }
    return records;
}

export function compare(records, baseline) {
    const errors = [];
    const seen = new Set();
    const lines = ['Package | Packed bytes | Limit | Unpacked bytes | Limit', '---|---:|---:|---:|---:'];
    for (const { name, size, unpackedSize, files = [] } of records) {
        if (seen.has(name)) errors.push('Duplicate archive ' + name);
        seen.add(name);
        if (files.some(file => /^(?:app\/)?console-dist\/admin\//.test(file.path))) {
            errors.push(name + ' includes the Cloud admin console');
        }
        const ref = baseline[name];
        if (!ref) {
            errors.push('Missing reviewed budget for ' + name);
            continue;
        }
        const fields = [name];
        for (const [metric, bytes, min] of [['packed',size,1024], ['unpacked',unpackedSize,4096]]) {
            const base = ref[metric];
            if (![base,bytes].every(n => Number.isSafeInteger(n) && n > 0)) {
                throw Error('Invalid ' + metric + ' size for ' + name);
            }
            const limit = base + Math.max(min, Math.ceil(base * 0.03));
            fields.push(bytes,limit);
            if (bytes > limit) errors.push(name + ' ' + metric + ' exceeds ' + limit + ' by ' + (bytes-limit) + ' bytes');
        }
        lines.push(fields.join(' | '));
    }
    for (const name of Object.keys(baseline)) if (!seen.has(name)) errors.push('Missing archive ' + name);
    if (!seen.size) errors.push('No packages measured');
    return { errors, report: lines.join('\n') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const { errors, report } = compare(measure(), json(new URL('./package-sizes.json', import.meta.url)));
    console.log(report);
    for (const error of errors) console.error(error);
    if (errors.length) process.exitCode = 1;
}
