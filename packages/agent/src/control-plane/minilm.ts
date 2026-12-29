import {miniLMAssets,miniLMRevision,pooledEmbedding} from '../browser-models.ts';
import type {EmbeddingAdapter} from './embeddings.ts';

// Keep optional native bindings out of Worker and browser bundles. The host
// supplies its installed ONNX runtime, tokenizer and pinned local byte arrays.
type NativeRuntime<T> = {
    Tensor:new(type:'int64',data:BigInt64Array,shape:number[])=>T;
    InferenceSession:{create(bytes:Uint8Array,options:{
        executionProviders:string[]; intraOpNumThreads:number; interOpNumThreads:number;
    }):Promise<{
        outputNames:readonly string[];
        run(feeds:Record<string,T>):Promise<Record<string,{data:unknown}>>;
        release():Promise<void>;
    }>};
};

async function verify(bytes:Uint8Array,asset:{bytes:number;sha256:string}) {
    if(bytes.byteLength!==asset.bytes)throw Error('Wrong MiniLM asset size');
    const digest=await crypto.subtle.digest('SHA-256',bytes as Uint8Array<ArrayBuffer>);
    const hex=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    if(hex!==asset.sha256)throw Error('Wrong MiniLM asset revision');
}

/** Optional CPU service. Reuse one instance and release it when its host stops. */
export async function openNativeMiniLM<T>(options:{
    runtime:NativeRuntime<T>;
    Tokenizer:new(model:object,config:object)=>{encode(text:string,options:{add_special_tokens:boolean}):{ids:number[]}};
    encoder:Uint8Array;
    tokenizer:Uint8Array;
    threads?:number;
}):Promise<EmbeddingAdapter & {close():Promise<void>}>{
    const {runtime,Tokenizer,encoder,tokenizer,threads=1}=options;
    if(!Number.isInteger(threads)||threads<1||threads>64)throw Error('Invalid MiniLM CPU thread limit');
    await verify(encoder,miniLMAssets.encoder);
    await verify(tokenizer,miniLMAssets.tokenizer);
    const parser=new Tokenizer(JSON.parse(new TextDecoder().decode(tokenizer)),{});
    const session=await runtime.InferenceSession.create(encoder,{
        executionProviders:['cpu'],intraOpNumThreads:threads,interOpNumThreads:1,
    });
    let closed=false;
    let pending=Promise.resolve();
    return {
        revision:miniLMRevision+':cpu',dimensions:384,
        async encode(texts,signal){
            if(closed||texts.length>25)return;
            const work=pending.then(async()=>{
                const result:Float32Array[]=[];
                for(const text of texts){
                    signal.throwIfAborted();
                    if(closed || !text.trim() || text.length>2048)return;
                    const ids=parser.encode(text,{add_special_tokens:true}).ids;
                    if(!ids.length || ids.length>128)return;
                    const tensor=(data:BigInt64Array)=>new runtime.Tensor('int64',data,[1,ids.length]);
                    const output=await session.run({
                        input_ids:tensor(BigInt64Array.from(ids,BigInt)),
                        attention_mask:tensor(new BigInt64Array(ids.length).fill(1n)),
                        token_type_ids:tensor(new BigInt64Array(ids.length)),
                    });
                    signal.throwIfAborted();
                    const hidden=output[session.outputNames[0]]?.data;
                    if(closed || !(hidden instanceof Float32Array))return;
                    result.push(pooledEmbedding(hidden,ids.length));
                }
                return result;
            });
            pending=work.then(()=>{},()=>{});
            return work;
        },
        async close(){
            if(closed)return;
            closed=true;
            await pending;
            await session.release();
        },
    };
}
