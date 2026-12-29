import assert from 'node:assert/strict';
import test from 'node:test';
import {localAcceleration,prepareLocalEngine,AccelerationUnavailable} from '../dist/acceleration.js';
const request={device:'local',artifact:'nano-a',runtime:'gpu1',context:4096,workload:'text',backend:'webgpu',availableMiB:1000};
const cpu={...request,runtime:'cpu1',backend:'cpu',peakMiB:800,warmP95Ms:700,samples:20,quality:0.97,wrongSources:0,disclosures:0,duplicates:0,startupMs:100};
const gpu={...cpu,runtime:'gpu1',backend:'webgpu',warmP95Ms:300};
test('require matched quality, safety, warm and cold performance before acceleration',()=>{
    assert.equal(localAcceleration(request,cpu,gpu),'qualified');
    assert.equal(localAcceleration(request,cpu),'unmeasured');
    for(const edit of [{wrongSources:1},{disclosures:1},{peakMiB:1001},{startupMs:600},{samples:2},{samples:21},{device:'other'},
        {runtime:'old'},{quality:.8},{quality:NaN},{workload:'vision'},{context:8192},{artifact:'other'}])
        assert.notEqual(localAcceleration(request,cpu,{...gpu,...edit}),'qualified');
});
test('adapter loss and OOM recover only before dispatch',async()=>{
    for(const backend of ['webgpu','docker-gpu']){
        for(const reason of ['device lost','out of memory','unavailable']){
            const trace=[];
            const args={request:{...request,backend},cpu,gpu:{...gpu,backend},allowCpu:true,
                signal:new AbortController().signal,openGpu:async()=>{trace.push('gpu');throw new AccelerationUnavailable(reason);},
                discardGpu:async()=>trace.push('release'),openCpu:async()=>trace.push('cpu')};
            assert.equal((await prepareLocalEngine(args)).backend,'cpu');
            assert.deepEqual(trace,['gpu','release','cpu']);
            await assert.rejects(prepareLocalEngine({...args,allowCpu:false}),/No qualified/);
            await assert.rejects(prepareLocalEngine({...args,openGpu:async()=>{throw Error('denied');}}),/denied/);
            await assert.rejects(prepareLocalEngine({...args,signal:AbortSignal.abort()}));
            assert.equal(trace.filter(t=>t==='cpu').length,1);
        }
    }
});
