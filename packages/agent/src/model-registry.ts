import {browserModels, miniLMAssets, miniLMRevision, type BrowserModel} from './browser-models.ts';

/** A registry entry describes bytes and a runtime contract. It grants no data access. */
export type StockProfile = BrowserModel['id'];
export type CatalogId = StockProfile | 'minilm';
export const catalogVersion = 1 as const;
const hashes = {
    nano: '7bbd90384d3deffe4c646ec9643b212802d32d4ce417c90a1ec9282100650062',
    mini: '7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4',
    vision: '1093f1331319199bbcacdbd7ecc9aa6e5678db6b55073948d0f508be90c8ab68',
    'vision-projector': 'ebfc428baa37efad8bae93864f914b2634a09009f91ad59f974fe1a1565d8561',
    qwen: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517',
    'qwen-projector': '56e4c6cfe73b0c82e3e82bc518d7591997e61d81f723fc41a586f4fa69ea2453',
} as const;


export interface ModelArtifact {
    readonly key: string;
    readonly name: string;
    readonly upstreamUrl: string;
    readonly bytes: number;
    readonly sha256: string;
}
function artifact(key:string, source:{upstreamUrl:string;bytes:number},sha256:string): ModelArtifact {
    const {bytes,upstreamUrl}=source;
    const name=upstreamUrl.slice(upstreamUrl.lastIndexOf('/')+1);
    return Object.freeze({key,name,upstreamUrl,bytes,sha256});
}
export const pinnedArtifacts=Object.freeze([
    ...Object.entries(miniLMAssets).map(([key,file])=>artifact(key,file,file.sha256)),
    ...browserModels.flatMap(model=>{
        const out=[artifact(model.id,model,hashes[model.id])];
        if(model.projectorUpstreamUrl && model.projectorBytes && (model.id==='qwen'||model.id==='vision')){
            const key=`${model.id}-projector` as const;
            out.push(artifact(key,{bytes:model.projectorBytes,upstreamUrl:model.projectorUpstreamUrl},hashes[key]));
        }
        return out;
    }),
]);

const aliases = {
    nano:'lfm2.5-230m',mini:'lfm2.5-350m',vision:'lfm2.5-vl-450m',qwen:'qwen3.5-0.8b',
} as const;
const engines=Object.freeze({browser:'wllama@4.0.0/llama.cpp@0b51bb2',
    docker:'llama.cpp@sha256:9e7c030bddeb9cbaff272a4998bae7ddc6fb27fe218046d32be994beb87fe167'});
export const generationProfiles=Object.freeze(browserModels.map(model=>{
    const qwen=model.id==='qwen';
    const decoder=pinnedArtifacts.find(a=>a.key===model.id)!;
    const projector=pinnedArtifacts.find(a=>a.key===model.id+'-projector');
    return Object.freeze({
        version:catalogVersion, role:'generation' as const, id:model.id, model:model.model,
        alias:aliases[model.id], family:qwen?'qwen3.5':'lfm2.5', license:qwen?'Apache-2.0':'Liquid LFM',
        notice:qwen?'https://huggingface.co/Qwen/Qwen3.5-0.8B':'https://www.liquid.ai/lfm-license',
        format:'GGUF',quantization:'Q4_K_M',tokenizer:'embedded',template:'embedded-jinja',
        tools:qwen?'qwen':'liquid',sampling:'published-profile',engines,
        decoder,...(projector && {projector}), referenceContext:4096, referenceThreads:6,
        // File bytes are a lower bound, never a working-set or device-capacity estimate.
        minimumFileBytes:decoder.bytes, evidence:'docs/evidence/frontagent-10.md',
    });
}));
export const decisionProfile=Object.freeze({
    version:catalogVersion,id:'minilm' as const,role:'embedding' as const,family:'all-MiniLM-L6-v2',
    revision:miniLMRevision,license:'Apache-2.0',format:'ONNX',quantization:'int8',dimensions:384,
    tokenizer:pinnedArtifacts.find(a=>a.key==='tokenizer')!,encoder:pinnedArtifacts.find(a=>a.key==='encoder')!,
    maximumTokens:128,engine:'onnxruntime@1.27.0',
});
export function stockProfile(id:unknown) {
    const result=generationProfiles.find(p=>p.id===id);
    if(!result)throw Error('Unknown FrontAgent profile');
    return result;
}

/** Import only complete, pinned JSON data. Resolve to a local immutable copy.
 * A serialized selection cannot override a URL, hash, capability or template. */
function matches(value:unknown,expected:unknown):boolean {
    if(value===expected)return true;
    if(!value||!expected||typeof value!=='object'||typeof expected!=='object'||Array.isArray(value))return false;
    const keys=Object.keys(expected);
    return keys.length===Object.keys(value).length && keys.every(key=>Object.hasOwn(value,key)
        && matches((value as Record<string,unknown>)[key],(expected as Record<string,unknown>)[key]));
}
export function importStockManifest(json:string){
    if(typeof json!=='string'||json.length>16384)throw Error('Invalid model manifest');
    const value:unknown=JSON.parse(json);
    const pinned=[...generationProfiles,decisionProfile].find(p=>matches(value,p));
    if(!pinned)throw Error('Model manifest does not match a pinned version');
    return pinned;
}
