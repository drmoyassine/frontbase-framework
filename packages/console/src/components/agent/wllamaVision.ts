import type { Wllama } from '../../../wllama/index.mjs';

// LFM2.5-VL-450M Q4_K_M v1 stores tokenizer.chat_template at this byte offset.
// Reading just the field from OPFS keeps the model usable offline. A change to
// the pinned GGUF must revalidate the field before the template can be used.
async function liquidVisionTemplate(decoder: Blob) {
    const offset = 2_375_056;
    const length = 3_836;
    const field = await decoder.slice(offset, offset + 35 + length).arrayBuffer();
    const text = new TextDecoder('utf-8', { fatal: true });
    const view = new DataView(field);
    if (field.byteLength !== 35 + length || text.decode(field.slice(0, 23)) !== 'tokenizer.chat_template'
        || view.getUint32(23, true) !== 8 || view.getBigUint64(27, true) !== BigInt(length))
        throw new Error('Unexpected FrontAgent Vision model. Check the pinned GGUF version.');
    const template = text.decode(field.slice(35));
    if (!template.includes('List of tools: ') || !template.includes('<|tool_call_start|>'))
        throw new Error('Unsupported FrontAgent Vision tool template.');
    // llama.cpp b12637 detects Liquid's parser by a literal missing from the
    // VL variant. The Jinja comment selects the parser without adding tokens.
    return '{# LFM2.5 tool syntax: List of tools: [ #}' + template;
}

export async function loadLiquidVision(runtime: Wllama, url: string, projector: string | undefined,
    params: NonNullable<Parameters<Wllama['loadModelFromUrl']>[1]>) {
    // wllama keys each model by both URLs. Cache the files independently so
    // sending the first image after a text turn downloads only the projector.
    const open = async (url: string) => {
        const model = await runtime.modelManager.getModelOrDownload({ url }, params);
        params.signal?.throwIfAborted();
        const files = await model.open();
        if (files.length !== 1) throw new Error('Expected one GGUF file per FrontAgent Vision asset.');
        return files[0]!;
    };
    const decoder = await open(url);
    const chat_template = await liquidVisionTemplate(decoder);
    params.signal?.throwIfAborted();
    const files = projector ? [decoder, await open(projector)] : [decoder];
    params.signal?.throwIfAborted();
    await runtime.loadModel(files, { ...params, chat_template });
}
