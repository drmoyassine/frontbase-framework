import {endpointModel,connectCustomModel,type HostConnection,type CustomModel} from './custom-model.ts';
import type {Resource,Workload,ComputeGrant} from './placement.ts';
import {selectCompute} from './placement.ts';

type Target=ReturnType<typeof selectCompute>;
export type Lease = {
    connection:HostConnection;
    attest:(model:Readonly<CustomModel>,signal:AbortSignal)=>Promise<boolean>;
    ready:(signal:AbortSignal)=>Promise<boolean>;
    /** Idempotent, including after an expired or cancelled reservation. */
    stop:()=>Promise<void>;
};
export interface ComputeProvider {
    /** The trusted provider must atomically enforce quota and the whole-lease
     * spend cap, expire idle reservations, and clean up failed allocations. */
    reserve:(request:{target:Target;maxMicros:number;ttlMs:number;signal:AbortSignal})=>Promise<Lease>;
}
export interface Job {
    grant:ComputeGrant;work:Workload;resource:Resource;
    authorize:(target:Target,signal:AbortSignal)=>Promise<boolean>;
    // The host binds one reviewed remote resource before gathering any context.
    manifest:string;ttlMs:number;idleMs:number;readyMs:number;allowPaid?:boolean;
}
const duration=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=900000;

async function untilAbort<T>(operation:Promise<T>,signal:AbortSignal):Promise<T>{
    let cancel:()=>void;
    const cancelled=new Promise<never>((_,reject)=>{
        cancel=()=>reject(signal.reason);
        if(signal.aborted)cancel();
        else signal.addEventListener('abort',cancel,{once:true});
    });
    try{return await Promise.race([operation,cancelled]);}
    finally{signal.removeEventListener('abort',cancel!);}
}

/** One managed endpoint per turn. Never switch provider under assembled context.
 * The owner connects either an existing machine or an expiring GPU allocation.
 * The stream must be consumed within use(). All exits release the reservation. */
export async function withCompute<T>(job:Job,provider:ComputeProvider,signal:AbortSignal,
    use:(binding:Awaited<ReturnType<typeof connectCustomModel>>,signal:AbortSignal)=>Promise<T>){
    const {resource,grant,idleMs,ttlMs,readyMs,manifest,authorize}=job;
    const work=Object.freeze({...job.work});
    const target=selectCompute(grant,work,[resource]);
    if(target.destination!=='remote'||work.vision||![ttlMs,idleMs,readyMs].every(duration)||
        idleMs>ttlMs||readyMs>ttlMs||(target.resource.costMicros>0&&job.allowPaid!==true))
        throw Error('Invalid or unauthorized compute lease');
    const bound=endpointModel(manifest);
    if(bound.id!==target.resource.model||bound.sha256!==target.resource.revision||
        bound.context<work.window||(work.tools&&!bound.tools))throw Error('Model and grant mismatch');
    const expiry=new AbortController();
    const lifetime=AbortSignal.any([signal,expiry.signal,AbortSignal.timeout(ttlMs)]);
    const startup=AbortSignal.any([lifetime,AbortSignal.timeout(readyMs)]);
    const permit=async(s:AbortSignal)=>{
        s.throwIfAborted();
        if(!await untilAbort(authorize(target,s),s))throw Error('Compute access revoked');
        s.throwIfAborted();
    };
    await permit(startup);
    const reservation=provider.reserve({target,maxMicros:target.resource.costMicros,ttlMs,signal:startup});
    let lease:Lease;
    try{
        lease=await untilAbort(reservation,startup);
    }catch(error){
        // If cancellation races acquisition, release even a late success.
        expiry.abort();
        void reservation.then(late=>late.stop()).catch(()=>{});
        throw error;
    }
    let idle:ReturnType<typeof setTimeout>|undefined;
    function touch(){clearTimeout(idle);idle=setTimeout(()=>expiry.abort(),idleMs);}
    try{
        await permit(startup);
        if(!await untilAbort(lease.ready(startup),startup))throw Error('Resource not ready');
        const connection:HostConnection={
            async authorized(s){
                const linked=AbortSignal.any([s,lifetime]);
                await permit(linked);
                const allowed=await lease.connection.authorized(linked);
                linked.throwIfAborted();
                if(allowed)touch();
                return allowed;
            },
            send:(path,init)=>lease.connection.send(path,{...init,
                signal:init.signal?AbortSignal.any([init.signal,lifetime]):lifetime}),
        };
        const binding=await untilAbort(connectCustomModel(manifest,connection,async(pin,s)=>{
            if(pin.id!==target.resource.model||pin.sha256!==target.resource.revision||
               pin.context<work.window||(work.tools&&!pin.tools))return false;
            return lease.attest(pin,s);
        },startup),startup);
        await permit(lifetime);
        let sent=false;
        const scoped={...binding,contextWindow:work.window,run:(model:string,input:Parameters<typeof binding.run>[1],s?:AbortSignal)=>{
            if(sent||(!work.tools&&(input.tools?.length||input.tool_choice))||input.max_tokens>=work.window)
                throw Error('Turn exceeds its grant');
            sent=true;
            return binding.run(model,input,s?AbortSignal.any([s,lifetime]):lifetime);
        }};
        const result=await untilAbort(use(scoped,lifetime),lifetime);
        lifetime.throwIfAborted();
        return result;
    }finally{
        clearTimeout(idle);
        expiry.abort();
        await lease.stop();
    }
}
