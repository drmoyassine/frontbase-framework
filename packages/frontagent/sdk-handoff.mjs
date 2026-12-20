// A build-local handoff, outside both distributions. Only the standalone build
// produces it. Console can also run first or by itself in a filtered workspace.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

function fingerprint(root, paths, files) {
    const hash = createHash('sha256');
    function visit(name) {
        const path = join(root, name);
        const stat = lstatSync(path);
        if (stat.isDirectory()) {
            for (const child of readdirSync(path).sort()) visit(name + '/' + child);
        } else if (stat.isFile()) {
            const data = readFileSync(path);
            hash.update(JSON.stringify([name, data.length])).update(data);
            files?.set(name, data);
        } else {
            throw new Error('Expected ordinary SDK inputs and outputs');
        }
    }
    for (const name of paths) visit(name);
    return hash.digest('hex');
}

export function sdkHandoff(root) {
    const receipt = join(root, '.tmp/sdk.sha256');
    const dist = join(root, 'dist');
    // Use the frozen workspace's dependency graph. Decline reuse for custom
    // Vite environments, missing inputs and non-regular files.
    const env = ['.env', '.env.local', '.env.production', '.env.production.local'];
    if (env.some(name => existsSync(join(root, name))) ||
        Object.keys(process.env).some(key => key.startsWith('VITE_'))) return;
    let inputs;
    try {
        inputs = fingerprint(root, [
            'build.mjs', 'sdk-handoff.mjs', 'package.json', 'visitor.html', 'src', 'THIRD-PARTY-NOTICES.txt',
            '../console/package.json', '../console/src', '../console/wllama', '../agent/package.json', '../agent/dist',
            '../../pnpm-lock.yaml', '../../tsconfig.base.json',
            ...readdirSync(join(root, '../console')).filter(name => /^tsconfig.*\.json$/.test(name)).sort()
                .map(name => '../console/' + name),
        ]);
    } catch {
        return;
    }
    const key = JSON.stringify([process.version, process.platform, process.arch, process.env.NODE_ENV, inputs]);
    return {
        record() {
            mkdirSync(dirname(receipt), { recursive: true });
            writeFileSync(receipt, key + '\n' + fingerprint(dist, ['.']));
        },
        read() {
            try {
                const [prior, expected] = readFileSync(receipt, 'utf8').split('\n');
                if (key !== prior) return;
                // Stage exactly the bytes checked here, even if another build
                // replaces dist before Console finishes writing its copy.
                const files = new Map();
                if (fingerprint(dist, ['.'], files) === expected) return files;
            } catch {
                // A missing, partial or invalid handoff takes the normal Vite path.
            }
        },
    };
}
