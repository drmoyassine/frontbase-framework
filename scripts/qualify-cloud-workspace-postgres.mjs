// Start only a throwaway PG17 with a random password and a loopback-only random port.
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const password=randomBytes(32).toString('hex');
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:45000,
    env:{...process.env,POSTGRES_PASSWORD:password}}).trim();
const id=docker('run','--rm','--pull=never','-d','--publish','127.0.0.1::5432',
    '--cpus','1','--memory','256m','--memory-swap','256m','--tmpfs','/var/lib/postgresql/data:size=100m',
    '-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=pilot_test','postgres:17.12-bookworm',
    '-c','shared_buffers=16MB','-c','max_connections=15');
assert.match(id,/^[0-9a-f]{64}$/);
try{
    const host=docker('port',id,'5432/tcp');
    assert.match(host,/^127\.0\.0\.1:\d+$/);
    for(let i=0;i<60;i++){
        await wait(800);
        try{docker('exec',id,'pg_isready','-h','127.0.0.1','-U','postgres','-d','pilot_test');break;}
        catch(e){if(i===59)throw e;}
    }
    process.env.FRONTBASE_PILOT_DISPOSABLE_PG='postgresql://postgres:'+password+'@'+host+'/pilot_test';
    await import('../packages/backend/test/cloud-workspace-hosts.mjs');
    console.log('PASS disposable PostgreSQL 17 Cloud workspace conformance');
}finally{
    delete process.env.FRONTBASE_PILOT_DISPOSABLE_PG;
    docker('stop','--time','3',id);
}
