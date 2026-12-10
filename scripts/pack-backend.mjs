/** Build a self-contained backend archive containing the licensed declaration-only Drizzle correction.
 * No mutation of an installed dependency/store, source links, install scripts, or publication. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,cpSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {drizzleNotice, stageVerifiedDrizzle} from './stage-verified-drizzle.mjs';
if(process.argv.includes('--require-release-packer'))throw Error('Use pnpm --filter @frontbase/backend pack:release --pack-destination <directory>; publish only its verified tarball. Raw packing would lose the corrected bundled dependency.');
const root=fileURLToPath(new URL('../',import.meta.url)),backend=join(root,'packages/backend');
const manifest=JSON.parse(readFileSync(join(backend,'package.json'),'utf8'));
const destination=resolve(process.argv[process.argv.indexOf('--pack-destination')+1]||process.cwd());
assert.ok(process.argv.includes('--pack-destination'),'An explicit --pack-destination is required');
const cli=process.env.npm_execpath;assert.ok(cli?.endsWith('pnpm.cjs'),'Run through pinned pnpm exec');
const stage=mkdtempSync(join(tmpdir(),'frontbase-backend-pack-'));
cpSync(join(backend,'dist'),join(stage,'dist'),{recursive:true});
const files=stageVerifiedDrizzle(root,stage);
const packed={...manifest,bundledDependencies:['drizzle-orm']};
delete packed.scripts;delete packed.devDependencies;delete packed.publishConfig;delete packed.pnpm;
for(const [name,spec]of Object.entries(packed.peerDependencies??{}))if(spec.startsWith('workspace:')){
 const sibling=JSON.parse(readFileSync(join(root,'packages',name.split('/')[1],'package.json'),'utf8'));
 packed.peerDependencies[name]=sibling.version;
}
writeFileSync(join(stage,'package.json'),JSON.stringify(packed,null,2)+'\n');
cpSync(join(root,'LICENSE'),join(stage,'LICENSE'));
writeFileSync(join(stage,'NOTICE'),drizzleNotice+' mysql2 supplies upstream declaration types.\n');
packed.files=[...manifest.files,'LICENSE','NOTICE'];writeFileSync(join(stage,'package.json'),JSON.stringify(packed,null,2)+'\n');
const result=spawnSync(process.execPath,[cli,'--config.node-linker=hoisted','pack','--pack-destination',destination],{cwd:stage,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024,timeout:120000});
assert.equal(result.status,0,result.stderr||result.stdout);
writeFileSync(join(destination,'backend-bundled-dependency-evidence.json'),JSON.stringify({version:1,stage,dependency:'drizzle-orm@0.36.4',declarationOnlyPatch:'patches/drizzle-orm@0.36.4.patch',runtimeUnmodified:true,files},null,2));
console.log(join(destination,`frontbase-backend-${manifest.version}.tgz`));console.log('Backend archive staged with real corrected upstream declarations; no consumer patch/override required.');
