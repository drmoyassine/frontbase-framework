// Sprint 3F. The host binds a single read target before execution. This
// interface deliberately has no write callback and cannot retry a mutation.
export async function observe({target,read,current,signal,deadline,clock=performance.now.bind(performance),
    action=false,desired,receipt=false}){
    const key=Object.freeze({...target});
    const allowed=()=>!signal.aborted&&current(key)&&clock()<deadline;
    const empty=status=>({status});
    if(![key.scope,key.id,key.revision,key.field,key.unit].every(v=>typeof v==='string'&&v.length>0)
        ||!Number.isFinite(deadline)||!allowed())return empty('deny');
    // One verified observation after a write. At most one repeat of a pure,
    // idempotent lookup when the host explicitly reports a transient failure.
    for(let i=0;i<(action?1:2);i++){
        if(!allowed())return empty('deny');
        let row;
        const timeout=new AbortController();
        const abort=AbortSignal.any([signal,timeout.signal]);
        const timer=setTimeout(()=>timeout.abort(),Math.max(0,Math.ceil(deadline-clock())));
        const end=Promise.withResolvers();
        const cancel=()=>end.resolve(null);
        abort.addEventListener('abort',cancel,{once:true});
        try{
            row=await Promise.race([end.promise,read(key,abort,deadline)]);
        }catch{return empty(!abort.aborted&&allowed()?'unknown':'deny');}
        finally{clearTimeout(timer);abort.removeEventListener('abort',cancel);}
        if(abort.aborted)return empty('deny');
        if(!allowed())return empty('deny');
        if(row?.state==='transient'&&!action)continue;
        if(row?.state!=='ok')return empty('unknown');
        if(!['scope','id','revision','field','unit'].every(k=>row[k]===key[k]))return empty('conflict');
        if(typeof row.value!=='string'||!row.value.trim())return empty('unknown');
        if(action){
            if(row.value!==desired)return empty('mismatch');
            // A lost response cannot prove which actor caused the change.
            return empty(receipt===true?'confirmed':'state-matches');
        }
        return {status:'verified',source:key.id,value:row.value};
    }
    return empty('unknown');
}
