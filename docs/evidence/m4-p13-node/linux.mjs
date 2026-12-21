// Use only the three local builds. Do not publish a port or supply credentials.
import {readFileSync,appendFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const [root,mode='linux']=process.argv.slice(2);
const input=readFileSync(new URL('./pair.mjs',import.meta.url),'utf8');
const target=join(root,mode+'.jsonl');
assert(!existsSync(target));
const docker=(...args)=>execFileSync('docker',args,{input,timeout:120000,windowsHide:true,encoding:'utf8'}).trim();
assert.equal(docker('context','show'),'desktop-linux');
const orders=mode==='trace'?['abc']:['abc','abc','cba','bac','cab','bca','acb'];
for(const [i,order] of orders.entries())for(const arm of order){
  const row=JSON.parse(docker('run','--pull=never','--rm','-i','--read-only','--network','none','--no-healthcheck',
    '--tmpfs','/tmp:rw,noexec,nosuid,size=16m','fb-p13-native-'+arm+':lab','node','--input-type=module','-','/data',mode,arm,String(i)));
  assert.equal(row.arm,arm);
  if(i||mode==='trace')appendFileSync(target,JSON.stringify(row)+'\n');
  console.log(i,arm,row.fresh,row.restart,row.freshFiles??'');
}
