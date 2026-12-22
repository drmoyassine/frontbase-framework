import { createRequire } from 'node:module';
import { sdkHandoff } from './sdk-handoff.mjs';
import { dirname, resolve } from 'node:path';
import { chmod, copyFile, cp, mkdir, writeFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const requireConsole = createRequire(new URL('../console/package.json', import.meta.url));
const forConsole = process.argv.includes('--console');
const outDir = forConsole ? resolve(root, '../console/dist/frontagent') : resolve(root, 'dist');
// --console replaces the SDK subtree. Verify all inference assets already referenced
// by the console are reproduced with the same path and bytes by the visitor build.
const sharedAssets = resolve(outDir, 'assets');
const previous = forConsole ? await readdir(sharedAssets).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return [];
}) : [];
const hash = async name => createHash('sha256').update(await readFile(resolve(sharedAssets, name))).digest('hex');
const shared = new Map();
for (const name of previous) {
    if (/^(?:ort-wasm-simd-threaded|wllama)-[\w-]+\.(?:wasm|mjs)$/.test(name)) shared.set(name, await hash(name));
}
const handoff = sdkHandoff(root);
const sdk = forConsole && handoff?.read();
if (sdk) {
    await rm(outDir, { recursive: true, force: true });
    for (const [name, data] of sdk) {
        const path = resolve(outDir, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, data);
    }
    console.log('Reused verified FrontAgent SDK');
} else {
    const { build } = await import(pathToFileURL(resolve(requireConsole.resolve('vite/package.json'), '../dist/node/index.js')));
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
    // A standalone Console build copies this notice directly. The SDK handoff
    // writes it afresh, so keep both archive paths at the same file mode.
    await chmod(resolve(outDir, 'THIRD-PARTY-NOTICES.txt'), 0o644);
    if (!forConsole) handoff?.record();
}
for (const [name, expected] of shared) {
    if (await hash(name) !== expected) throw Error('Different inference assets in workspace and visitor builds: ' + name);
}
if (forConsole) {
    const stage = await mkdtemp(resolve(tmpdir(), 'frontagent-pack-'));
    try {
        await cp(outDir, resolve(stage, 'dist'), {recursive:true});
        for (const file of ['package.json','index.d.ts','README.md','LICENSE','THIRD-PARTY-NOTICES.txt']) {
            const target = resolve(stage, file);
            await copyFile(resolve(root, file), target);
            // Docker build contexts from Windows can mark these documents executable.
            // npm pack preserves that bit. Normalize only the private staging copy.
            await chmod(target, 0o644);
        }
        const filename = execSync('npm pack --ignore-scripts --offline --silent', {cwd:stage, encoding:'utf8'}).trim();
        if (!/^frontbase-frontagent-[\d.]+\.tgz$/.test(filename)) throw new Error('Unexpected npm tarball name');
        await copyFile(resolve(stage,filename),resolve(outDir,filename));
    } finally {
        await rm(stage,{recursive:true,force:true});
    }
}

// The database and its WASM binaries are static, same-origin assets. They are
// never downloaded on a normal visit or included in the portable chat SDK.
if (forConsole) {
    const { relative } = await import('node:path');
    const here = createRequire(import.meta.url);
    const offline = resolve(outDir, 'offline-db');
    await mkdir(offline,{recursive:true});
    await copyFile(resolve(root,'src/offline/records.html'),resolve(outDir,'records.html'));
    // Every import below this directory, including relative WASM/data URLs,
    // changes address when any byte of the database runtime changes.
    const source = resolve(root,'src/offline');
    const parts = new Map();
    const add = async (file,path) => parts.set(file,await readFile(path));
    for(const file of ['browser-storage.js','list-settings.js','list-store.js','db-worker.js'])
        await add(file,resolve(source,file));
    const pg = dirname(here.resolve('@electric-sql/pglite'));
    const vec = dirname(here.resolve('@electric-sql/pglite-pgvector'));
    for(const file of (await readdir(pg)).sort()) {
        if (/^(index\.js|chunk-[\w-]+\.js|pglite\.(wasm|data)|initdb\.(js|wasm))$/.test(file))
            await add('pg/'+file,resolve(pg,file));
    }
    await add('pg/worker/index.js',resolve(pg,'worker/index.js'));
    for(const file of ['index.js','vector.tar.gz'])await add('vector/'+file,resolve(vec,file));
    const digest=createHash('sha256');
    for(const [file,data] of parts)digest.update(JSON.stringify([file,data.length])).update(data);
    const runtime='runtime-'+digest.digest('hex').slice(0,32);
    for(const [file,data] of parts){
        const target=resolve(offline,runtime,file);
        await mkdir(dirname(target),{recursive:true});
        await writeFile(target,data);
    }
    // The online-only observer needs just the preference keys until first use.
    const {build}=requireConsole('esbuild');
    const tracker=await build({bundle:true,format:'esm',write:false,external:['./runtime/*'],
        absWorkingDir:source,entryPoints:['public-lists.js']});
    await writeFile(resolve(offline,'public-lists.js'),tracker.outputFiles[0].text.replace('./runtime/', './'+runtime+'/'));
    await writeFile(resolve(offline,'db-worker.js'),"import './"+runtime+"/db-worker.js'\n");
    await writeFile(resolve(offline,'records-view.js'),(await readFile(resolve(source,'records-view.js'),'utf8'))
        .replace('./runtime/', './'+runtime+'/'));
    for(const [source,target] of [[pg,'pg'],[vec,'vector']]){
        await mkdir(resolve(offline,target),{recursive:true});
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
                if(file==='offline-db/public-lists.js')continue;
                if(!/\.(?:js|mjs|wasm|data|css|woff2?|ttf|otf|svg|png|ico)$/.test(file) &&
                    file!=='offline-db/'+runtime+'/vector/vector.tar.gz' &&
                    !['device-inference.html','visitor.html','records.html'].includes(file))continue;
                version.update(file).update(await readFile(path));
                assets.push(file);
            }
        }
        await walk(folder);
        await writeFile(resolve(folder,'offline-assets.json'),JSON.stringify({version:version.digest('hex').slice(0,24),assets}));
    }
}
