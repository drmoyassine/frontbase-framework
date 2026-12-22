// Isolated, temporary PostgreSQL for the shared checkpoint tests. Never open
// an existing service or use credentials from the caller's environment.
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:45000}).trim();
export async function openPostgres(){
    const password=randomBytes(24).toString('hex');
    const id=docker('run','--rm','-d','--pull=never','--publish','127.0.0.1::5432',
        '--cpus','1','--memory','320m','--memory-swap','320m','--read-only',
        '--tmpfs','/tmp:size=128m,mode=1777','--user','postgres','--env','TEST_PASSWORD='+password,
        '--entrypoint','/bin/sh','public.ecr.aws/supabase/postgres:15.20.0.006','-ec',
        'umask 077; echo "$TEST_PASSWORD" >/tmp/pw; unset TEST_PASSWORD; '+
        'initdb -D /tmp/checkpoint --no-locale -E UTF8 -A scram-sha-256 --pwfile=/tmp/pw >/dev/null; '+
        'echo "host postgres postgres samenet scram-sha-256" >> /tmp/checkpoint/pg_hba.conf; '+
        'exec postgres -D /tmp/checkpoint -c listen_addresses=* -k /tmp -c shared_buffers=12MB -c max_connections=16');
    assert.match(id,/^[0-9a-f]{64}$/);
    const close=()=>{if(docker('ps','-q','--filter','id='+id))docker('stop','--time','3',id)};
    try{
        const addr=docker('port',id,'5432/tcp');
        assert.match(addr,/^127\.0\.0\.1:\d+$/);
        for(let i=0;i<35;i++){
            if(docker('exec',id,'sh','-c','pg_isready -h 127.0.0.1 -q && echo up || echo waiting')==='up')
                return {connectionString:'postgres://postgres:'+password+'@'+addr+'/postgres',close};
            await wait(400);
        }
        throw Error('PostgreSQL did not start');
    }catch(err){close();throw err}
}
