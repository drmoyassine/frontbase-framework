import fs from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const [root,...pairs]=process.argv.slice(2);
const run=(cmd,args,opt={})=>execFileSync(cmd,args,{encoding:'utf8',windowsHide:true,...opt}).trim();
assert.equal(run('docker',['context','show']),'desktop-linux');
for(const pair of pairs){
 const [id,ref]=pair.split('=');
 const tag='fb-p13-native-'+id+':lab';
 assert.equal(run('docker',['image','ls','--format','{{.ID}}',tag]),'');
 const tar=join(root,id+'.tar'),ctx=join(root,'src-'+id);
 run('git',['archive','--format=tar','-o',tar,ref]);
 fs.mkdirSync(ctx);
 run('tar',['-xf',tar,'-C',ctx]);
 const log=fs.openSync(join(root,id+'-docker.log'),'w');
 execFileSync('docker',['buildx','build','--platform','linux/amd64','--builder','fb-p13-native-lab','--progress=plain','--load','--provenance=false','-t',tag,ctx],{stdio:['ignore',log,log],windowsHide:true});
 fs.closeSync(log);
 console.log(id,run('docker',['image','inspect',tag,'--format','{{.Size}}']));
}
