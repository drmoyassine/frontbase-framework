import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { statSync, readFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

// Uses the local CPU image and the checkout's exact entrypoint. No build, pull,
// host ports, shared networks, named volumes, cloud tokens or published data.
assert(process.argv[2], 'Supply the path to the pinned Qwen GGUF');
const weights=resolve(process.argv[2]);
assert.equal(statSync(weights).size,532517120);
const image=process.env.FRONTBASE_AGENT_IMAGE || 'frontbase-frontagent:local';
const name='fb-offline-'+randomUUID();
const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',windowsHide:true,
    timeout:90000,stdio:['pipe','pipe','pipe']}).trim();
const read=(path,body)=>docker(['exec','-i',name,'curl','-fsSN','--noproxy','*','--max-time','60',
    ...(body ? ['-H','Content-Type: application/json','--data-binary','@-'] : []),'http://127.0.0.1:8080/'+path],
    body && JSON.stringify(body));
// With media given, put only these two throwaway services on an internal bridge.
const media=process.argv[3];
let net, cms, id, min=Infinity;
const headroom=()=>{
    min=Math.min(min,Math.floor(freemem()/1048576));
    assert(min>=2200,'Low free memory. Stopping this test.');
};
try {
    assert(freemem()>=3430*1048576,'Insufficient headroom for Docker');
    const bind=(src,dst)=>['--mount','type=bind,source='+resolve(src)+',target='+dst+',readonly'];
    if(media){
        net=docker(['network','create','--internal',name]);
        assert.match(net,/^[a-f0-9]{64}$/);
        assert.equal(docker(['network','inspect','--format','{{.Internal}}',net]),'true');
    }
    id=docker(['create','--pull=never','--name',name,'--network',net || 'none',
        ...(net?['--network-alias','frontagent']:[]),'--memory=1400m','--memory-swap=1400m',
        '--cap-drop=ALL','--security-opt=no-new-privileges','--read-only','--tmpfs','/tmp:size=64m',
        ...bind(weights,'/models/Qwen3.5-0.8B-Q4_K_M.gguf'),
        ...bind('scripts/self-host/start-frontagent.sh','/offline-start.sh'),
        '-e','FRONTAGENT_CONTEXT=4096','-e','FRONTAGENT_THREADS=6','--entrypoint','/bin/sh',image,'/offline-start.sh']);
    assert.match(id,/^[a-f0-9]{64}$/);
    const check=JSON.parse(docker(['inspect','--format','{{json .HostConfig.NetworkMode}}',id]));
    assert.equal(check,net||'none');
    console.log('Image',docker(['inspect','--format','{{.Image}}',id]),'network',check);
    docker(['start',id]);
    for(let i=0;i<90;i++){
        await wait(1000);headroom();
        if (docker(['inspect','--format','{{.State.Running}}',id])!=='true') {
            console.error(docker(['logs','--tail','5',id]));throw Error('Server stopped');
        }
        try { if(JSON.parse(read('health')).status==='ok')break; } catch {}
    }
    assert.equal(JSON.parse(read('health')).status,'ok');
    const model='qwen3.5-0.8b';
    assert(JSON.parse(read('v1/models')).data.some(r=>r.id===model));
    if (!media || !process.argv.includes('--integration-only')) {
        let hits=0;
        for(let i=0;i<20;i++) {
            headroom();
            const value=String(1800+137*i), old=String(7500+97*i);
            const source='Current identifier: '+value+'. Retired identifier: '+old+'.';
            const input=i%2 ? 'Retired identifier: '+old+'. Current identifier: '+value+'.' : source;
            const data=read('v1/chat/completions',{model,stream:true,temperature:0,max_tokens:32,
                chat_template_kwargs:{enable_thinking:false},messages:[
                    {role:'system',content:'Copy the current identifier as text. Return only its digits.'},
                    {role:'user',content:input+' What is the current identifier?'}]});
            assert(data.includes('data: [DONE]'),'Interrupted stream');
            const chunks=data.split(/\r?\n/).filter(s=>s.startsWith('data: {')).map(s=>JSON.parse(s.slice(6)).choices[0]?.delta?.content || '');
            const answer=chunks.join('').trim();
            assert(!answer.includes(old),'Selected a retired value');
            if(answer===value)hits++;
            console.log(i,JSON.stringify(answer),chunks.filter(Boolean).length,'chunks');
            assert(i+1-hits<=1,'Cannot meet the 95% threshold');
        }
        console.log('Isolated Qwen server',hits+'/20, no retired values. This probes model output only.');
    }
    if (media) {
        // Use the preloaded image for its Linux dependencies only. Both layouts
        // must load the candidate host, console and transitive workspace packages.
        const npmBase=process.argv.includes('--npm-base');
        const installed='/app/node_modules/@frontbase-framework/frontbase';
        const appDir=npmBase?installed+'/app':'/app/examples/cf-full';
        const packageDir=npmBase?installed+'/node_modules/@frontbase':'/app/packages';
        const mounts=['dist','console-dist'].flatMap(path=>bind('examples/cf-full/'+path,appDir+'/'+path));
        for(const pkg of ['agent','backend','compiler','edge-core','edge-infra','builder','translation']){
            for(const part of ['dist','package.json'])mounts.push(...bind('packages/'+pkg+'/'+part,packageDir+'/'+pkg+'/'+part));
        }
        headroom();
        const imageName=process.env.FRONTBASE_CMS_IMAGE || 'frontbase-cms:local';
        cms=docker(['create','--pull=never','--network',net,'--memory=480m','--memory-swap=480m',
            '--cap-drop=ALL','--security-opt=no-new-privileges','--read-only','--tmpfs','/tmp:size=64m,mode=1777',
            '--workdir',appDir,...mounts,...bind(media,'/opt/frontbase-models'),
            '-e','APP_DB_URL=file:/tmp/qa.db','-e','FRONTBASE_COMPOSE_STACK=1',
            '-e','FRONTBASE_OFFLINE_MODELS_DIR=/opt/frontbase-models','-e','FRONTBASE_POSTGRES_REPLICAS=0',
            '-e','FRONTBASE_GARAGE_REPLICAS=0','-e','FRONTBASE_REDIS_REPLICAS=0',
            '-e','FRONTBASE_AGENT_REPLICAS=1','-e','FRONTBASE_BOOTSTRAP=0','-e','HOST=127.0.0.1','-e','PORT=8787',
            '-e','ADMIN_EMAIL=operator@example.test','-e','ADMIN_PASSWORD='+randomUUID()+'aB1!',
            '-e','SESSION_SECRET='+randomUUID(),'-e','ADMIN_ROLE=master_admin','--entrypoint','node',imageName,'dist/node.mjs']);
        assert.match(cms,/^[a-f0-9]{64}$/);
        console.log('CMS',docker(['inspect','--format','{{.Image}}',cms]));
        docker(['start',cms]);
        let ready=false;
        // Cold read-only package mounts can be slow across the Windows VM boundary.
        const deadline=Date.now()+150_000;
        while(Date.now()<deadline){
            await wait(900);headroom();
            if(docker(['inspect','--format','{{.State.Running}}',cms])!=='true')break;
            if(docker(['logs','--tail','10',cms]).includes('CMS listening')){ready=true;break}
        }
        if(!ready){
            const logs=spawnSync('docker',['logs','--tail','15',cms],{encoding:'utf8',windowsHide:true});
            const state=docker(['inspect','--format','{{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}',cms]);
            console.error(logs.stderr?.slice(-950));throw Error('CMS failed to start: '+state);
        }
        const proof=spawnSync('docker',['exec','-i',cms,'node','--input-type=module'],
            {input:readFileSync(new URL('./self-host/offline-probe.mjs',import.meta.url)),windowsHide:true,timeout:180000,encoding:'utf8'});
        console.log(proof.stdout);
        if(proof.error)throw proof.error;
        if(proof.status!==0)throw Error(proof.stderr?.slice(-850));
        headroom();
    }
} finally {
    if (cms && /^[a-f0-9]{64}$/.test(cms)) docker(['rm','-fv',cms]);
    if (id && /^[a-f0-9]{64}$/.test(id)) docker(['rm','-fv',id]);
    if (net && /^[a-f0-9]{64}$/.test(net)) docker(['network','rm',net]);
    console.log('Lowest sampled free MiB',min);
}
