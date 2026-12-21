import { existsSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import ts from 'typescript';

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
