/** Stable model names are persisted in workspace settings. Change the path version
 * whenever a pinned file changes, since browsers keep immutable OPFS copies. */
export type BrowserModel = Readonly<{
    id: 'nano' | 'mini' | 'vision' | 'qwen';
    model: string;
    label: string;
    path: string;
    bytes: number;
    upstreamUrl: string;
    projectorPath?: string;
    projectorBytes?: number;
    projectorUpstreamUrl?: string;
}>;

const weights = '/api/edge-workspace-models/weights/';
const liquid = 'https://huggingface.co/LiquidAI/';
const visionHub = liquid + 'LFM2.5-VL-450M-GGUF/resolve/1abed04b6fe71314d8c446a1371c03d7c332266d/';
const qwenHub = 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/';

// Stock Xenova/all-MiniLM-L6-v2 (Apache-2.0). Only the public encoder and
// tokenizer are persistent. These are not selectable generative models.
const miniLMHub = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/';
export const miniLMAssets = Object.freeze({
    encoder: Object.freeze({
        path: weights + 'minilm-l6-v2-int8-v1.onnx',
        upstreamUrl: miniLMHub + 'onnx/model_int8.onnx',
        bytes: 22_972_370,
        sha256: 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
    }),
    tokenizer: Object.freeze({
        path: weights + 'minilm-l6-v2-tokenizer-v1.json',
        upstreamUrl: miniLMHub + 'tokenizer.json',
        bytes: 711_661,
        sha256: 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
    }),
});

/** The runtime and tokenization policy form part of a vector's identity. */
export const miniLMRevision = 'minilm-l6:untruncated128:mean-l2-v1:' +
    miniLMAssets.encoder.sha256 + ':' + miniLMAssets.tokenizer.sha256;

/** One unpadded sequence. L2 normalization cancels the mean-pooling divisor. */
export function pooledEmbedding(hidden:Float32Array,tokens:number) {
    if (!tokens || hidden.length!==tokens*384) throw Error('Unexpected MiniLM shape');
    const sum=new Float32Array(384);
    for(let i=0;i<hidden.length;i++)sum[i%384]+=hidden[i];
    const norm=Math.hypot(...sum);
    if(!norm || !Number.isFinite(norm))throw Error('Invalid MiniLM embedding');
    return sum.map(x=>x/norm);
}

export const nanoModel = Object.freeze({
    id: 'nano',
    model: 'LFM2.5-230M Q4_K_M',
    label: 'FrontAgent Nano · LFM2.5-230M',
    path: weights + 'lfm25-230m-q4km-v1.gguf',
    bytes: 153_406_304,
    upstreamUrl: liquid + 'LFM2.5-230M-GGUF/resolve/03502067c64ce32ac4fe87b0cec0310a1a13d3e9/LFM2.5-230M-Q4_K_M.gguf',
} satisfies BrowserModel);

export const miniModel = Object.freeze({
    id: 'mini',
    model: 'LFM2.5-350M Q4_K_M',
    label: 'FrontAgent Mini · LFM2.5-350M',
    path: weights + 'lfm25-350m-q4km-v1.gguf',
    bytes: 229_312_224,
    upstreamUrl: liquid + 'LFM2.5-350M-GGUF/resolve/657e078c94084481950a2d555a941481f715536b/LFM2.5-350M-Q4_K_M.gguf',
} satisfies BrowserModel);

export const visionModel = Object.freeze({
    id: 'vision',
    model: 'LFM2.5-VL-450M Q4_K_M',
    label: 'FrontAgent Vision · LFM2.5-VL-450M',
    path: weights + 'lfm25-vl-450m-q4km-v1.gguf',
    bytes: 229_313_568,
    upstreamUrl: visionHub + 'LFM2.5-VL-450M-Q4_K_M.gguf',
    projectorPath: weights + 'lfm25-vl-450m-mmproj-q8-v1.gguf',
    projectorBytes: 102_815_168,
    projectorUpstreamUrl: visionHub + 'mmproj-LFM2.5-VL-450m-Q8_0.gguf',
} satisfies BrowserModel);

export const qwenModel = Object.freeze({
    id: 'qwen',
    model: 'Qwen3.5-0.8B Q4_K_M',
    label: 'FrontAgent · Browser Hosted · Qwen3.5-0.8B',
    path: weights + 'qwen35-08b-q4km-v1.gguf',
    bytes: 532_517_120,
    upstreamUrl: qwenHub + 'Qwen3.5-0.8B-Q4_K_M.gguf',
    projectorPath: weights + 'qwen35-08b-mmproj-f16-v1.gguf',
    projectorBytes: 204_987_232,
    projectorUpstreamUrl: qwenHub + 'mmproj-F16.gguf',
} satisfies BrowserModel);

export const browserModels: readonly BrowserModel[] = Object.freeze([nanoModel, miniModel, visionModel, qwenModel]);

/** A public installation may select a published profile, never a custom source URL. */
export function visitorMediaPath(profileId: string, asset: Pick<BrowserModel, 'path'>): string {
    if (!/^[\da-f-]{36}$/i.test(profileId)) throw Error('Invalid visitor profile.');
    return '/api/frontagent/visitor/' + profileId + '/media/' + asset.path.slice(weights.length);
}

export function isBrowserModelId(value: unknown): value is BrowserModel['id'] {
    return browserModels.some(entry => entry.id === value);
}

export function browserModel(model: string): BrowserModel | undefined {
    return browserModels.find(entry => entry.model === model);
}

/** Accept only decoder paths. Projectors must belong to the selected decoder. */
export function browserModelByPath(pathname: string): BrowserModel | undefined {
    return browserModels.find(entry => entry.path === pathname);
}

// Version the exact private-note input pipeline independently of chat models.
// A model, vocabulary, preprocessing or representation change requires a rebuild.
export const noteVectorFormat = ['private-note-v1', 'body200', '384-f32le-unit',
    miniLMAssets.encoder.sha256, miniLMAssets.tokenizer.sha256].join(':');
export type PackedNoteVector = {digest:string; data:string};
export type NoteVectorItem = {op:string; embedding?:PackedNoteVector};
export type NoteVectorBatch = {format:string; items:NoteVectorItem[]};

export async function noteSourceDigest(text:string) {
    // Preserve the pre-sync MiniLM private-note identity byte for byte.
    // It also breaks ties when selecting the next notes to encode. Wire or
    // storage changes invalidate the envelope without reshuffling that queue.
    const input = new TextEncoder().encode(JSON.stringify([
        'v1',miniLMAssets.encoder.sha256,miniLMAssets.tokenizer.sha256,'private-note','',text,
    ]));
    const hash = await crypto.subtle.digest('SHA-256',input);
    return Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,'0')).join('');
}

function unitVector(v:Float32Array) {
    return v.length===384 && Math.abs(Math.hypot(...v)-1)<0.001;
}
export function packNoteVector(digest:string, v:Float32Array):PackedNoteVector {
    if (!/^[a-f0-9]{64}$/.test(digest) || !unitVector(v)) throw Error('Invalid private note vector.');
    const view = new DataView(new ArrayBuffer(384*4));
    v.forEach((value,i)=>view.setFloat32(i*4,value,true));
    return {digest,data:btoa(String.fromCharCode(...new Uint8Array(view.buffer)))};
}

export function unpackNoteVector(value:unknown):Float32Array|undefined {
    const v=value as Partial<PackedNoteVector>|undefined;
    if (typeof v?.digest!=='string' || !/^[a-f0-9]{64}$/.test(v.digest) ||
        typeof v.data!=='string' || !/^[A-Za-z0-9+/]{2048}$/.test(v.data)) return;
    const view = new DataView(Uint8Array.from(atob(v.data), c=>c.charCodeAt(0)).buffer);
    const vector = Float32Array.from({length:384}, (_,i)=>view.getFloat32(i*4,true));
    return unitVector(vector) ? vector : undefined;
}
