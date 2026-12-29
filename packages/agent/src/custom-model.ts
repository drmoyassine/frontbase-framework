/** Only the administrator may enroll a model. An agent references its stable ID.
 * Raw weights, endpoint URLs and credentials never come from a chat or a manifest import. */
import {importStockManifest,stockProfile,type StockProfile} from './model-registry.ts';

export interface CustomModel {
    id:string;
    alias:string;
    revision:string;
    compatibleWith:StockProfile;
    license:string;
    sha256:string;
    bytes:number;
    context:number;
    template:'embedded-jinja';
    format:'GGUF';
    tools:boolean;
}
const identifier=/^[a-z0-9][a-z0-9._-]{0,62}$/;
const exactKeys=['alias','bytes','compatibleWith','context','format','id','license','revision','sha256','template','tools'];
export function customModel(json:string):Readonly<CustomModel> {
    if(typeof json!=='string'||json.length>2048)throw Error('Invalid model description');
    const meta:CustomModel=JSON.parse(json);
    if(!meta||Object.keys(meta).sort().join('|')!==exactKeys.join('|')||
        typeof meta.id!=='string'||!meta.id.startsWith('custom-')||!identifier.test(meta.id)||
        typeof meta.alias!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(meta.alias)||
        typeof meta.revision!=='string'||!/^[a-f0-9]{40,64}$/.test(meta.revision)||
        typeof meta.sha256!=='string'||!/^[a-f0-9]{64}$/.test(meta.sha256)||
        typeof meta.license!=='string'||!meta.license.trim()||meta.license.length>128||
        !Number.isSafeInteger(meta.bytes)||meta.bytes<8||
        !Number.isSafeInteger(meta.context)||meta.context<512||meta.context>65536||
        meta.format!=='GGUF'||typeof meta.tools!=='boolean'||
        !['nano','mini','vision','qwen'].includes(meta.compatibleWith)||
        meta.template!==stockProfile(meta.compatibleWith).template)throw Error('Unrecognized model contract');
    return Object.freeze(meta);
}

/** Accept either a validated custom contract or an exact stock registry pin.
 * Endpoints must independently attest the advertised bytes and capabilities. */
export function endpointModel(json:string):Readonly<CustomModel>{
    if(typeof json!=='string'||json.length>16384)throw Error('Invalid model description');
    if(JSON.parse(json)?.role!=='generation')return customModel(json);
    const pin=importStockManifest(json);
    if(pin.role!=='generation')throw Error('Expected a generator');
    const {sha256,bytes}=pin.decoder;
    return Object.freeze({id:pin.id,alias:pin.alias,revision:sha256,sha256,bytes,
        template:'embedded-jinja',license:pin.license,format:'GGUF',tools:true,
        compatibleWith:pin.id,context:pin.referenceContext});
}

export interface ModelInput {
    stream:true;
    messages:ReadonlyArray<{role:string;content:unknown}>;
    max_tokens:number;
    tools?:readonly unknown[];
    tool_choice?:unknown;
    temperature?:number;
    top_p?:number;
    system?:string;
}

export interface HostConnection {
    /** Resolve a server-side handle. The host enforces its destination allowlist,
     * DNS and redirect policy, authorization, credentials and revocation. */
    authorized:(signal:AbortSignal)=>Promise<boolean>;
    send:(path:'/models'|'/chat/completions',init:RequestInit)=>Promise<Response>;
}

/** OpenAI-compatible adapter for an owner-provisioned endpoint with a verified file.
 * Host capability testing is independent of the advertised list of models. */
export async function connectCustomModel(manifest:string,connection:HostConnection,
    attest:(pin:Readonly<CustomModel>,signal:AbortSignal)=>Promise<boolean>,signal:AbortSignal){
    const pin=endpointModel(manifest);
    async function permit(abort:AbortSignal) {
        abort.throwIfAborted();
        if(!await connection.authorized(abort))throw Error('Model connection revoked');
        abort.throwIfAborted();
    }
    await permit(signal);
    if(!await attest(pin,signal))throw Error('Model provenance or capabilities unverified');
    await permit(signal);
    const res=await connection.send('/models',{method:'GET',redirect:'error',signal});
    if(!res.ok||res.redirected||!res.headers.get('content-type')?.includes('application/json')){
        await res.body?.cancel();throw Error('Model catalog unavailable');
    }
    const reader=res.body!.getReader();
    let raw='',size=0;
    const decoder=new TextDecoder();
    try{
        for(;;){
            const {value,done}=await reader.read();
            if(done)break;
            if((size+=value.byteLength)>262144)throw Error('Oversized model catalog');
            raw+=decoder.decode(value,{stream:true});
        }
    }finally{await reader.cancel();}
    const models=JSON.parse(raw+decoder.decode()).data;
    if(!Array.isArray(models)||models.filter(m=>m?.id===pin.alias).length!==1)throw Error('Model unavailable');
    await permit(signal);
    return Object.freeze({model:pin.alias,label:pin.id,contextWindow:pin.context,vision:false,hosted:false,acceptsAbortSignal:true,
        async run(selected:string,input:ModelInput,abort=AbortSignal.timeout(45000)){
            if(selected!==pin.alias||input.stream!==true||!Number.isSafeInteger(input.max_tokens)||
                input.max_tokens<1||input.max_tokens>=pin.context||!input.messages.length||
                input.messages.some(m=>typeof m.content!=='string')||
                (!pin.tools&&(input.tools?.length||input.tool_choice)))throw Error('Unsupported model request');
            const {messages,max_tokens,temperature,top_p,system,tools,tool_choice}=input;
            const body=JSON.stringify({model:pin.alias,messages,max_tokens,temperature,top_p,system,tools,tool_choice,stream:true});
            if(body.length>262144)throw Error('Oversized model request');
            await permit(abort);
            const reply=await connection.send('/chat/completions',{method:'POST',signal:abort,
                headers:{'content-type':'application/json'},redirect:'error',body});
            if(!reply.ok||reply.redirected||!reply.body||!reply.headers.get('content-type')?.startsWith('text/event-stream')){
                await reply.body?.cancel();throw Error('No model stream');
            }
            const source=reply.body.getReader();
            return new ReadableStream<Uint8Array>({
                async pull(controller){
                    try{
                        const part=await source.read();
                        await permit(abort);
                        if(part.done)controller.close();else controller.enqueue(part.value);
                    }catch(error){await source.cancel().catch(()=>{});controller.error(error);}
                },
                cancel:reason=>source.cancel(reason),
            },{highWaterMark:0});
        },
    });
}
