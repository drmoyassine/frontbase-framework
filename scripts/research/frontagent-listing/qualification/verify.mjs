import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync,copyFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const src=fileURLToPath(new URL('.',import.meta.url));
const dir=resolve(process.argv[2]??'.');
const archived=name=>resolve(src,'results',name);
const local=name=>resolve(dir,name);
assert(!existsSync(dir),'Specify a new directory for verification');
const env={...process.env,SOURCE_ROOT:process.cwd(),Q_LAB:dir,TZ:'Asia/Kuwait'};
const args=(entry,...rest)=>['--max-old-space-size=150',resolve(src,entry+'.mjs'),...rest];
const options={env,stdio:'inherit',windowsHide:true};
execFileSync(process.execPath,args('qualify'),options);
const lock=JSON.parse(readFileSync(archived('frozen.json')));
assert.deepEqual(JSON.parse(readFileSync(local('frozen.json'))),lock);
const policy=execFileSync(process.execPath,args('policy'),{env,encoding:'utf8',windowsHide:true});
assert.equal(policy.trim(),readFileSync(archived('policy.txt'),'utf8').replaceAll('\r','').trim());
console.log(policy.trim());
if(process.argv.includes('--policy-only'))process.exit(0);
for(const model of lock.models){
    const f=model+'.jsonl.gz';
    copyFileSync(archived(f),local(f));
}
const status=spawnSync(process.execPath,args('screen-report','--save'),options);
assert.ok([0,1].includes(status.status));
const audit=spawnSync(process.execPath,args('audit','--save'),options);
assert.ok([0,1].includes(audit.status));
for(const script of ['review','coverage'])execFileSync(process.execPath,args(script,'--save'),options);
for(const file of ['categories.csv','paths.csv','audit.json','coverage.csv','review.json']){
    const csv=p=>readFileSync(p,'utf8').replaceAll('\r','');
    assert.equal(csv(local(file)),csv(archived(file)),file);
}
console.log('Manifest and reported tables reproduced. Check per-category quality separately.');
process.exitCode=status.status||audit.status;
