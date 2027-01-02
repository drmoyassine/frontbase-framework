import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import ts from 'typescript';

// Only generated schema tables point back to generated sources that are absent
// from the npm package. Keep the development build and authored source maps intact.
export function stageBackendDist(root, destination) {
    const dist = resolve(root, 'dist');
    const include = backendOutputFilter(root);
    const generated = ['community-spec.js', 'zod.gen.js'];
    const skip = new Set(generated.map(name => resolve(dist, 'api', name + '.map')));
    cpSync(dist, destination, {
        recursive: true,
        filter: file => include(file) && !skip.has(resolve(file)),
    });
    for (const name of generated) {
        const file = resolve(destination, 'api', name);
        const text = readFileSync(file, 'utf8').trimEnd();
        const suffix = '//# sourceMappingURL=' + name + '.map';
        if (!text.endsWith(suffix)) throw new Error('Unexpected generated schema trailer in ' + name);
        writeFileSync(file, text.slice(0, -suffix.length));
    }
}

// Incremental tsc builds leave emitted files for deleted sources in dist.
// Both npm distributions must contain exactly the outputs of the current sources.
export function backendOutputFilter(root) {
    const dist = resolve(root, 'dist');
    const diagnostic = error => { throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n')); };
    const config = ts.getParsedCommandLineOfConfigFile(resolve(root, 'tsconfig.json'), {}, {
        ...ts.sys, onUnRecoverableConfigFileDiagnostic: diagnostic,
    });
    config.errors.forEach(diagnostic);
    const include = new Set([dist]);
    for (const source of config.fileNames) {
        for (const output of ts.getOutputFileNames(config, source, !ts.sys.useCaseSensitiveFileNames)) {
            const file = resolve(output);
            if (!file.startsWith(dist + sep) || !existsSync(file)) {
                throw new Error('Expected backend build output in dist: ' + output);
            }
            for (let path = file; !include.has(path); path = dirname(path)) include.add(path);
        }
    }
    return file => include.has(resolve(file));
}
