// Two independent Node heaps share only the database checkpoint. The observer
// has no provider and cannot use the producer's in-memory abort controller.
import assert from 'node:assert/strict';
import {fork,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {sqliteRunner,postgresStateRunner} from '@frontbase/edge-infra';
import {KeyValueStore} from '../dist/api/store.js';
import {migrateUp} from '../dist/db/migrations.js';
import {workspaceRun} from '../dist/api/routes/workspace-run.js';

const tag='7'.repeat(64);
const targets=[{source:'account:demo',model:'test-model'}];
let clock=Date.now();
function context(db){
    return {
        store:new KeyValueStore(db,'demo'),owner:'profile:test',now:()=>new Date(clock).toISOString(),
        grant:async()=>({tag,loop:{handoff:'ask',fallbackModels:targets}}),
    };
}

function connect(url){
    if(url!=='postgres-test')return sqliteRunner(url);
    const connectionString=process.env.TEST_RUN_STORE;
    assert(/^postgres:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/.test(connectionString));
    return postgresStateRunner({connectionString});
}
if(process.send){
    const db=connect(process.argv[2]);
    let sends=0;
    // Keep the process alive while waiting for commands, but never orphan it.
    process.on('disconnect',()=>process.exit(1));
    process.send('ready');
    for(;;){
        const [command]=await once(process,'message');
        let task;
        const result=await workspaceRun(command,{
            ...context(db),defer:job=>{task=job},
            async dispatch(target,text,attempt){
                await attempt.beforeSend();
                assert.deepEqual(target,targets[0]);
                assert.equal(text,'approved');
                sends++;
                const release=once(process,'message');
                process.send({sends});
                const [action]=await release;
                if(action==='stop')process.exit(0); // Host lost after dispatch.
                return new Response('data: {"type":"text-delta","delta":"OK"}\n\ndata: {"type":"finish"}\n\n');
            },
        });
        assert.equal(result.status,200);
        await task;
        process.send('finished');
    }
}else if(process.argv[2]!=='observer'){
    // Windows may keep a native libSQL mapping open even after db.close().
    // Own the temporary directory outside both database processes.
    const dir=await mkdtemp(join(tmpdir(),'workspace-run-'));
    const pg=process.argv.includes('--postgres')?await (await import('./workspace-run-postgres.mjs')).openPostgres():null;
    const url=pg?'postgres-test':'file:'+join(dir,'runs.db').replaceAll('\\','/');
    try{
        const child=spawnSync(process.execPath,[process.argv[1],'observer',url],{stdio:'inherit',windowsHide:true,timeout:120000,env:{...process.env,TEST_RUN_STORE:pg?.connectionString}});
        assert.ifError(child.error);
        assert.equal(child.status,0);
    }finally{
        pg?.close();
        await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:500});
    }
}else{
    const url=process.argv[3];
    const db=connect(url);
    let child;
    try{
        await migrateUp(db);
        if(db.dialect==='postgres'){
            const store=new KeyValueStore(db,'race');
            for(let i=0;i<20;i++){
                const key='slot-'+i;
                const attempt=expected=>Promise.all(['A','B'].map(source=>store.compareJson(key,expected,{source},new Date().toISOString())));
                assert.equal((await attempt(null)).filter(Boolean).length,1);
                const raw=(await store.readJson(key)).raw;
                const updates=await Promise.all(['clear','cancel'].map(state=>store.compareJson(key,raw,{state},new Date().toISOString())));
                assert.equal(updates.filter(Boolean).length,1);
            }
            console.log('PASS PostgreSQL competing starts and terminal transitions, 20 each');
        }
        child=fork(new URL(import.meta.url),[url],{windowsHide:true});
        const exited=once(child,'exit');
        const read=async()=>Promise.race([once(child,'message').then(([value])=>value),
            exited.then(()=>{throw Error('Producer exited early')})]);
        const wait=setTimeout(()=>child.kill(),45000);
        wait.unref();
        assert.equal(await read(),'ready');
        let unexpected=0;
        async function submit(command){
            const result=await workspaceRun(command,{...context(db),defer:()=>{},
                dispatch:async()=>{unexpected++;throw Error('Duplicate send')}});
            assert.equal(result.status,200);
            return (await result.json()).run;
        }
        let after=null;
        for(let i=0;i<=40;i++){
            const id=crypto.randomUUID();
            const cmd={hybrid:'start',mode:'handoff',id,after,targets,tag,text:'approved'};
            child.send(cmd);
            assert.deepEqual(await read(),{sends:i+1});
            assert.equal((await submit(cmd)).state,'running');
            if(i===40){
                child.send('stop');
                assert.equal((await exited)[0],0);
                clearTimeout(wait);
                clock+=3600000;
                assert.equal((await submit({hybrid:'status'})).state,'interrupted');
                assert.equal((await submit(cmd)).state,'interrupted');
                break;
            }
            const cancel=i%2===0;
            if(cancel)assert.equal((await submit({hybrid:'cancel',id})).state,'cancelled');
            child.send('complete');
            assert.equal(await read(),'finished');
            const final=await submit(cmd);
            assert.equal(final.state,cancel?'cancelled':'completed');
            assert.equal(final.reply,cancel?undefined:'OK');
            assert.deepEqual(final.destination,targets[0]);
            after=id;
        }
        assert.equal(unexpected,0);
        console.log('PASS two processes. 20 completions, 20 late answers suppressed, 1 producer loss. Zero repeat sends.');
    }finally{
        if(child && child.exitCode===null && child.signalCode===null){
            const closed=once(child,'exit');
            child.kill();
            await closed;
        }
        db.close?.();
    }
}
