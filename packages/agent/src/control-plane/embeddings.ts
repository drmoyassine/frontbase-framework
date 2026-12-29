import {memoryBinding,type MemoryRecipient,type MemoryDestination} from './memory.ts';

/** The application owns inference. The generation provider never receives this interface. */
export interface EmbeddingAdapter {
    /** Include weights, tokenizer, preprocessing, pooling and execution variant. */
    readonly revision:string;
    readonly dimensions:number;
    /** Ordered, local batch. An unavailable encoder returns undefined, never zero similarities. */
    encode(texts:readonly string[],signal:AbortSignal):Promise<readonly Float32Array[]|undefined>;
}
export type EmbeddingLabel = {topic:string; revision:number; stamp:string; appliesWhen:string};
export type EmbeddingResult = {
    status:'ready'|'unavailable'|'invalid';
    hits:number;
    requested:number;
    scores?:readonly number[];
};

function unit(input:Float32Array,dimensions:number) {
    if (!(input instanceof Float32Array) || input.length!==dimensions) return null;
    const norm=Math.hypot(...input);
    if (!norm || !Number.isFinite(norm)) return null;
    return input.map(v=>v/norm);
}

async function key(parts:unknown[]) {
    const data=new TextEncoder().encode(JSON.stringify(parts));
    const bytes=await crypto.subtle.digest('SHA-256',data);
    return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

/**
 * One small, volatile index per host session. Only digests and normalized label
 * vectors survive a turn. Every call must follow the live catalog checks.
 */
export function createEmbeddingIndex(adapter:EmbeddingAdapter) {
    let vectors=new Map<string,Float32Array>();
    let epoch=0;
    function clear(){ epoch++; vectors.clear(); }
    function turn(recipient:MemoryRecipient,destination:MemoryDestination,signal:AbortSignal,onQuery?:(text:string,vector:Float32Array)=>void) {
        const binding=memoryBinding(recipient);
        const {revision,dimensions}=adapter;
        const version=epoch;
        let queryText:string|undefined,queryVector:Float32Array|undefined;
        let busy=false;
        function current(){
            return binding && binding===memoryBinding(recipient) && epoch===version &&
                revision===adapter.revision && dimensions===adapter.dimensions;
        }
        return async (query:string,labels:readonly EmbeddingLabel[],transient=false):Promise<EmbeddingResult>=>{
            signal.throwIfAborted();
            if (busy || !current() || !revision || !Number.isInteger(dimensions) || dimensions<1 || dimensions>4096 ||
                !query.trim() || query.length>2048 || (queryText!==undefined && queryText!==query) ||
                !labels.length || labels.length>24 || labels.some(c=>!c.stamp || !c.appliesWhen.trim() || c.appliesWhen.length>1024))
                throw Error('Invalid embedding turn');
            busy=true;
            try {
                // Snapshot the authorized text before hashing. A caller must not be
                // able to change the batch between a key lookup and encoding.
                const approved=labels.map(({topic,revision,stamp,appliesWhen})=>({topic,revision,stamp,appliesWhen}));
                const ids=await Promise.all(approved.map(c=>key([revision,dimensions,binding,destination,
                    c.topic,c.revision,c.stamp,c.appliesWhen])));
                signal.throwIfAborted();
                if(!current())throw Error('Embedding scope changed');
                const found=ids.map(id=>vectors.get(id));
                const texts=found.flatMap((v,i)=>v?[]:[approved[i].appliesWhen]);
                const hits=ids.length-texts.length;
                if(!queryVector)texts.unshift(query);
                const counts={hits,requested:texts.length};
                let rows:readonly Float32Array[]|undefined;
                try {rows=texts.length?await adapter.encode(texts,signal):[];}
                catch {rows=undefined;}
                signal.throwIfAborted();
                if(!current())throw Error('Embedding scope changed');
                if(!rows)return {...counts,status:'unavailable'};
                const batch=Array.from(rows,v=>unit(v,dimensions));
                if(batch.length!==texts.length || batch.some(v=>!v))return {...counts,status:'invalid'};
                queryText=query;
                const q=queryVector??=batch.shift()!;
                if(onQuery)onQuery(query,q.slice());
                let offset=0;
                const next=new Map<string,Float32Array>();
                const scores=ids.map((id,i)=>{
                    const v=found[i]??batch[offset++]!;
                    next.set(id,v);
                    return Math.min(1,Math.max(-1,v.reduce((sum,x,j)=>sum+x*q[j],0)));
                });
                if(!transient)vectors=next;
                return {status:'ready',scores,...counts};
            } finally {busy=false;}
        };
    }
    return {turn,clear};
}
export type EmbeddingIndex = ReturnType<typeof createEmbeddingIndex>;
