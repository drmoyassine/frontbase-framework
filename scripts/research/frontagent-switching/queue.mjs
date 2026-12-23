// Sprint 3E. Keep model availability, job lifetime and conversation identity separate.
// Host code owns the grant and the current turn. The generator never selects a source.
export function localQueue({ready,execute,drop}) {
    let tail=Promise.resolve(),closed=false;
    const life=new AbortController();
    return {
        submit(request,owner){
            const signal=AbortSignal.any([life.signal,owner.signal]);
            const guard=()=>{
                signal.throwIfAborted();
                if(closed||!owner.current())throw new DOMException('Expired turn','AbortError');
            };
            const job=tail.then(async()=>{
                guard();
                // Do not evict a working generator to try a missing replacement.
                const installed=await ready(request.id);
                guard();
                if(!installed)return {status:'unavailable',message:'Model unavailable on this device. Use a prepared model or retry after installation.'};
                let loading=false;
                const state={signal,guard,loading(value){loading=value;},
                    emit(text){if(!signal.aborted&&!closed&&owner.current())owner.emit(text);}};
                try{
                    const response=await execute(request,state);
                    guard();
                    return response;
                }catch(e){
                    if(loading)await drop();
                    throw e;
                }
            });
            tail=job.then(()=>{},()=>{});
            return job;
        },
        async close(){closed=true;life.abort();await tail;await drop();}
    };
}
