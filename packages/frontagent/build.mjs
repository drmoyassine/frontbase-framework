import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { copyFile, cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const requireConsole = createRequire(new URL('../console/package.json', import.meta.url));
const { build } = await import(pathToFileURL(resolve(requireConsole.resolve('vite/package.json'), '../dist/node/index.js')));
const outDir = process.argv.includes('--console') ? resolve(root, '../console/dist/frontagent') : resolve(root, 'dist');
await build({
    configFile: false, root, base: './', publicDir: false,
    worker: { format: 'es' },
    build: {
        target: 'es2022', assetsInlineLimit: 0,
        outDir,
        emptyOutDir: true,
        rollupOptions: {
            input: { frontagent: resolve(root, 'src/index.ts'), visitor: resolve(root, 'visitor.html') },
            preserveEntrySignatures: 'strict',
            output: { entryFileNames: chunk => chunk.name === 'frontagent' ? 'frontagent.js' : 'assets/[name]-[hash].js' },
        },
    },
});
await copyFile(resolve(root,'THIRD-PARTY-NOTICES.txt'),resolve(outDir,'THIRD-PARTY-NOTICES.txt'));
if (process.argv.includes('--console')) {
    const stage = await mkdtemp(resolve(tmpdir(), 'frontagent-pack-'));
    try {
        await cp(outDir, resolve(stage, 'dist'), {recursive:true});
        for (const file of ['package.json','index.d.ts','README.md','LICENSE','THIRD-PARTY-NOTICES.txt']) {
            await copyFile(resolve(root,file),resolve(stage,file));
        }
        const filename = execSync('npm pack --ignore-scripts --offline --silent', {cwd:stage, encoding:'utf8'}).trim();
        if (!/^frontbase-frontagent-[\d.]+\.tgz$/.test(filename)) throw new Error('Unexpected npm tarball name');
        await copyFile(resolve(stage,filename),resolve(outDir,filename));
        // Keep install URLs from previous self-hosted releases usable.
        for (const archive of await readdir(resolve(root, 'releases'))) {
            await copyFile(resolve(root,'releases',archive),resolve(outDir,archive),constants.COPYFILE_EXCL);
        }
    } finally {
        await rm(stage,{recursive:true,force:true});
    }
}
