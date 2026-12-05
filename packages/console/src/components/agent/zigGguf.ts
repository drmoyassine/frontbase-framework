// GGUF v3 reader for the pinned Qwen3.5 text model. All offsets are validated
// before they can be passed to a pointer-taking WASM export.
type MetaValue = number | string | Array<number | string>;
export interface TensorInfo {
    name: string;
    dims: number[];
    type: number;
    offset: number;
    bytes: number;
}

const globalSlots = ['token_embd.weight', 'output_norm.weight', 'output.weight'];
const layerSlots = [
    'attn_norm.weight', 'post_attention_norm.weight', 'ffn_gate.weight', 'ffn_up.weight', 'ffn_down.weight',
    'attn_q.weight', 'attn_k.weight', 'attn_v.weight', 'attn_output.weight', 'attn_q_norm.weight',
    'attn_k_norm.weight', 'attn_qkv.weight', 'attn_gate.weight', 'ssm_alpha.weight', 'ssm_beta.weight',
    'ssm_conv1d.weight', 'ssm_a', 'ssm_dt.bias', 'ssm_norm.weight', 'ssm_out.weight',
];
export function tensorBinding(name: string): [number, number] | null {
    const match = /^blk\.(\d+)\.(.+)$/.exec(name);
    const layer = match ? Number(match[1]) : 24;
    const slot = match ? layerSlots.indexOf(match[2]) : globalSlots.indexOf(name);
    return slot < 0 || (match && layer >= 24) ? null : [layer, slot];
}

export function readGguf(header: Uint8Array, fileSize: number) {
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let pos = 0;
    function take(length: number) {
        if (!Number.isSafeInteger(length) || length < 0 || length > header.byteLength - pos) {
            throw new Error('Invalid or incomplete GGUF header.');
        }
        const start = pos;
        pos += length;
        return start;
    }
    const u32 = () => view.getUint32(take(4), true);
    const u64 = () => {
        const value = Number(view.getBigUint64(take(8), true));
        if (!Number.isSafeInteger(value)) throw new Error('GGUF offset exceeds browser limits.');
        return value;
    };
    function string() {
        const length = u64();
        return decoder.decode(header.subarray(take(length), pos));
    }
    function scalar(type: number): number | string {
        switch (type) {
            case 0: case 7: return view.getUint8(take(1));
            case 1: return view.getInt8(take(1));
            case 2: return view.getUint16(take(2), true);
            case 3: return view.getInt16(take(2), true);
            case 4: return u32();
            case 5: return view.getInt32(take(4), true);
            case 6: return view.getFloat32(take(4), true);
            case 8: return string();
            case 10: return u64();
            case 11: return Number(view.getBigInt64(take(8), true));
            case 12: return view.getFloat64(take(8), true);
            default: throw new Error('Unsupported GGUF metadata type ' + type);
        }
    }
    if (u32() !== 0x46554747 || u32() !== 3) throw new Error('Expected a GGUF v3 model.');
    const tensorsCount = u64();
    const metaCount = u64();
    if (tensorsCount > 4096 || metaCount > 4096) throw new Error('Invalid GGUF header counts.');
    const metadata = new Map<string, MetaValue>();
    for (let i = 0; i < metaCount; i++) {
        const key = string();
        const type = u32();
        if (type === 9) {
            const itemType = u32();
            const count = u64();
            if (count > 1_000_000) throw new Error('Invalid GGUF metadata array.');
            metadata.set(key, Array.from({ length: count }, () => scalar(itemType)));
        } else {
            metadata.set(key, scalar(type));
        }
    }
    const tensors: TensorInfo[] = [];
    const blockSizes: Record<number, [number, number]> = {
        0: [1, 4], 1: [1, 2], 8: [32, 34], 12: [256, 144], 13: [256, 176], 14: [256, 210],
    };
    for (let i = 0; i < tensorsCount; i++) {
        const name = string();
        const rank = u32();
        if (rank < 1 || rank > 4) throw new Error('Invalid GGUF tensor rank.');
        const dims = Array.from({ length: rank }, u64);
        const type = u32();
        const offset = u64();
        const block = blockSizes[type];
        if (!block || dims.some(dim => !dim) || dims[0] % block[0]) throw new Error('Unsupported GGUF tensor: ' + name + ' (type ' + type + ').');
        const bytes = dims.reduce((a, b) => a * b) / block[0] * block[1];
        tensors.push({ name, dims, type, bytes, offset });
    }
    const alignment = Number(metadata.get('general.alignment') ?? 32);
    if (!Number.isInteger(alignment) || alignment < 1 || alignment > 4096 || (alignment & (alignment - 1))) throw new Error('Invalid GGUF alignment.');
    const dataStart = Math.ceil(pos / alignment) * alignment;
    for (const t of tensors) {
        t.offset += dataStart;
        if (!Number.isSafeInteger(t.bytes + t.offset) || t.offset + t.bytes > fileSize) throw new Error('Truncated GGUF tensor: ' + t.name);
    }
    return { metadata, tensors, dataStart };
}
