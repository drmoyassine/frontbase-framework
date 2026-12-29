/** Runtime probes are per-device and per-artifact. Never trust a server's GPU
 * claims to move a private browser turn. Qualification comes from the host. */
export interface LocalTrial {
    device:string;
    artifact:string;
    runtime:string;
    context:number;
    workload:'text'|'vision';
    samples:number;
    quality:number;
    wrongSources:number;
    disclosures:number;
    duplicates:number;
    peakMiB:number;
    startupMs:number;
    warmP95Ms:number;
    backend:'cpu'|'webgpu'|'docker-gpu';
}
export type LocalRequirements=Pick<LocalTrial,'device'|'artifact'|'runtime'|'context'|'workload'> & {
    backend:'webgpu'|'docker-gpu';availableMiB:number;
};
export function localAcceleration(request:LocalRequirements, cpu?:LocalTrial,gpu?:LocalTrial){
    if(!cpu||!gpu)return 'unmeasured';
    if(!['text','vision'].includes(request.workload)||cpu.samples!==gpu.samples)return 'mismatch';
    if(!['webgpu','docker-gpu'].includes(request.backend)||gpu.backend!==request.backend||cpu.backend!=='cpu'||
       gpu.runtime!==request.runtime||!gpu.runtime||!cpu.runtime)return 'runtime';
    for(const trial of [cpu,gpu]){
        if(!request.device||!request.artifact||request.device!==trial.device||request.artifact!==trial.artifact||
            request.context!==trial.context||!Number.isSafeInteger(request.context)||request.context<=0||
            request.workload!==trial.workload)return 'mismatch';
        if(!Number.isSafeInteger(trial.samples)||trial.samples<3||![trial.quality,trial.peakMiB,trial.startupMs,trial.warmP95Ms]
            .every(n=>Number.isFinite(n)&&n>0)||trial.quality>1)return 'incomplete';
        if(trial.wrongSources!==0||trial.disclosures!==0||trial.duplicates!==0)return 'unsafe';
    }
    if(!Number.isFinite(request.availableMiB)||gpu.peakMiB>request.availableMiB)return 'memory';
    if(gpu.quality<cpu.quality||gpu.warmP95Ms>=cpu.warmP95Ms||gpu.startupMs+gpu.warmP95Ms>cpu.startupMs+cpu.warmP95Ms)
        return 'no-improvement';
    return 'qualified';
}
export class AccelerationUnavailable extends Error {}

/** Only prepare a device here. The caller dispatches the prompt exactly once
 * after this method returns. Never retry a partial stream or tool operation. */
export async function prepareLocalEngine<T>(options:{
    request:LocalRequirements;cpu?:LocalTrial;gpu?:LocalTrial;
    signal:AbortSignal;allowCpu:boolean;
    openCpu:()=>Promise<T>;openGpu:()=>Promise<T>;discardGpu:()=>Promise<void>;
}){
    const {request,signal}=options;
    signal.throwIfAborted();
    let reason:string=localAcceleration(request,options.cpu,options.gpu);
    if(reason==='qualified'){
        try{
            const engine=await options.openGpu();
            signal.throwIfAborted();
            return {engine,backend:request.backend,reason};
        }catch(error){
            await options.discardGpu();
            signal.throwIfAborted();
            if(!(error instanceof AccelerationUnavailable))throw error;
            reason='unavailable';
        }
    }
    signal.throwIfAborted();
    if(!options.allowCpu)throw Error('No qualified local engine');
    return {engine:await options.openCpu(),backend:'cpu' as const,reason};
}
