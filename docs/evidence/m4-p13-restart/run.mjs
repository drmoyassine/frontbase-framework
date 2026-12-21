import {execFileSync} from 'node:child_process';
import {readFileSync,appendFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const [root, mode, count]=process.argv.slice(2);
const tag='fb-p13-restart-261221:local';
assert.equal(execFileSync('docker',['context','show'],{encoding:'utf8'}).trim(),'desktop-linux');
assert(['plain','trace','smoke'].includes(mode));
const target=join(root,mode+'.jsonl');
assert(!existsSync(target));
const data=execFileSync('docker',['run','--pull=never','--rm','-i','--read-only','--network','none',
  '--no-healthcheck','--tmpfs','/tmp:rw,noexec,nosuid,size=16m',tag,'node','--input-type=module','-',mode,count],
  {input:readFileSync(new URL('./probe.mjs',import.meta.url)),windowsHide:true,encoding:'utf8',timeout:600000});
const lines=data.trim().split(/\r?\n/).map(x=>JSON.parse(x));
assert.equal(lines.length,1+Number(count)*(mode==='plain'?4:3));
assert.equal(lines[0].mode,mode);
for(const row of lines.slice(1))assert(Object.values(row).every(x=>Number.isFinite(x)||['B','C','D'].includes(x)));
appendFileSync(target,data);
console.log(mode,lines.length-1,lines[0].node);
