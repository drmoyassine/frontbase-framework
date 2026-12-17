// Exercise the real Linux out-of-space path without exhausting the user's disk.
// Only disposable tmpfs mounts are writable. No images are pulled.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { freemem } from 'node:os';
import { execFileSync } from 'node:child_process';

assert(process.argv[2],'Supply verified Nano and MiniLM media');
assert(freemem()>=2900*1048576,'Insufficient free RAM');
const mount=(path,target)=>['--mount','type=bind,source='+resolve(path)+',target='+target+',readonly'];
const script=String.raw`
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { mediaFiles } from './scripts/self-host/model-media.mjs';
const inputs=mediaFiles.filter(p=>['nano','tokenizer','encoder'].includes(p.key));
const install=out=>spawnSync(process.execPath,['scripts/self-host/prepare-models.mjs',out,
    ...inputs.map(p=>p.key+'=/media/'+p.name)],{encoding:'utf8'});
const failure=install('/short/stage');
assert.notEqual(failure.status,0);
assert.match(failure.stderr,/ENOSPC/);
assert.deepEqual(readdirSync('/short/stage'),[]);
const retry=install('/retry/models');
assert.equal(retry.status,0,retry.stderr);
assert.deepEqual(readdirSync('/retry/models').sort(),inputs.map(p=>p.name).sort());
assert.notEqual(install('/retry/models').status,0);
console.log('PASS real ENOSPC during model copy, no partial assets, verified retry, no overwrite');
`;
console.log(execFileSync('docker',['run','--rm','--network','none','--pull=never','--memory=384m',
    '--memory-swap=384m','--tmpfs','/short:size=26m,mode=1777','--tmpfs','/retry:size=184m,mode=1777',
    '--user','node','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges',
    ...mount(process.argv[2],'/media'),...mount('scripts/self-host','/app/scripts/self-host'),
    ...mount('packages/agent/dist','/app/packages/agent/dist'),
    '--workdir','/app','-i','node:22-slim','node','--input-type=module'],
    {input:script,encoding:'utf8',windowsHide:true,timeout:150000}).trim());
