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

// The database and its WASM binaries are static, same-origin assets. They are
// never downloaded on a normal visit or included in the portable chat SDK.
if (process.argv.includes('--console')) {
    const { createHash } = await import('node:crypto');
    const { mkdir, readFile, writeFile } = await import('node:fs/promises');
    const { dirname, relative } = await import('node:path');
    const here = createRequire(import.meta.url);
    const offline = resolve(outDir, 'offline-db');
    const pg = dirname(here.resolve('@electric-sql/pglite'));
    const vec = dirname(here.resolve('@electric-sql/pglite-pgvector'));
    await mkdir(resolve(offline,'pg/worker'), { recursive:true });
    await mkdir(resolve(offline,'vector'), { recursive:true });
    await copyFile(resolve(root,'src/offline/db-worker.js'),resolve(offline,'db-worker.js'));
    for(const file of await readdir(pg)) {
        if (/^(index\.js|chunk-[\w-]+\.js|pglite\.(wasm|data)|initdb\.(js|wasm))$/.test(file)) {
            await copyFile(resolve(pg,file),resolve(offline,'pg',file));
        }
    }
    await copyFile(resolve(pg,'worker/index.js'),resolve(offline,'pg/worker/index.js'));
    for(const file of ['index.js','vector.tar.gz'])await copyFile(resolve(vec,file),resolve(offline,'vector',file));
    for(const [source,target] of [[pg,'pg'],[vec,'vector']]){
        for(const name of ['LICENSE','LICENSE.md','NOTICE','NOTICE.md']) {
            if((await readdir(dirname(source))).includes(name))await copyFile(resolve(source,'..',name),resolve(offline,target,name));
        }
    }
    for(const folder of [outDir,dirname(outDir)]) {
        const version = createHash('sha256');
        const assets = [];
        async function walk(dir) {
            for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
                const path=resolve(dir,entry.name);
                if (entry.isDirectory()) {if(path!==outDir)await walk(path);continue;}
                const file=relative(folder,path).replaceAll('\\','/');
                if(!/\.(?:js|mjs|wasm|data|css|woff2?|ttf|otf|svg|png|ico)$/.test(file) &&
                    !['offline-db/vector/vector.tar.gz','device-inference.html','visitor.html'].includes(file))continue;
                version.update(file).update(await readFile(path));
                assets.push(file);
            }
        }
        await walk(folder);
        await writeFile(resolve(folder,'offline-assets.json'),JSON.stringify({version:version.digest('hex').slice(0,24),assets}));
    }
}
