// Recreate the pinned experiment in a new directory. No Chrome or model weights.
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {copyFileSync,readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
const src=fileURLToPath(new URL('.',import.meta.url));
const dir=resolve(process.argv[2]??'.');
assert(!existsSync(dir),'Supply a new, empty destination path outside the repository.');
const env={...process.env,SOURCE_ROOT:process.cwd(),Q_LAB:dir,TZ:'Asia/Kuwait',FB_TYPED_READS:'0',FB_CONVERSATION_CONTROL:'0',FB_CHECK_REPLIES:'0'};
const run=(f,...args)=>execFileSync(process.execPath,['--max-old-space-size=184',join(src,f),...args],{env,stdio:'inherit',windowsHide:true});
const file=f=>join(src,'results',f);
run('prepare.mjs','final');
const manifest=JSON.parse(readFileSync(file('frozen.json')));
assert.deepEqual(JSON.parse(readFileSync(join(dir,'frozen.json'))),manifest);
for(const model of manifest.models){
 const f=model+'.jsonl.gz';
 copyFileSync(file(f),join(dir,f));
}
run('test.mjs');
// Reproducing the archive and passing every historical control are distinct.
// The unmodified strict scorer must still reject the unfinished baseline runs.
const result=spawnSync(process.execPath,['--max-old-space-size=184',join(src,'summarize.mjs'),...manifest.models,'--save'],{env,stdio:'inherit',windowsHide:true});
assert.equal(result.status,1);
const [header,...scores]=readFileSync(join(dir,'results.csv'),'utf8').trim().split('\n');
const ix=header.split(',');
let failures=0;
for(const s of scores){
 const get=k=>s.split(',')[ix.indexOf(k)];
 for(const flag of manifest.requireZero)assert.equal(get(flag),'0',s);
 if(+get('error')){
    assert.equal(get('model'),'qwen');
    assert(['smart','prior'].includes(get('arm')));
    failures+=Number(get('error'));
 }
}
assert.equal(failures,2);
console.log('Retained',failures,'known comparator errors. No candidate errors.');
for(const f of ['trace.mjs','replay.mjs','answers.mjs'])run(f,...manifest.models,'--save');
for(const f of ['results.csv','replay.csv','latencies.csv','words.csv']){
 const csv=p=>readFileSync(p,'utf8').replaceAll('\r','');
 assert.equal(csv(join(dir,f)),csv(file(f)),f);
}
console.log('Verified frozen overlays, source checks, clocks, traces and tables');
