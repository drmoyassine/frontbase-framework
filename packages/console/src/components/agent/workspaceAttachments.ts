import type { WorkspaceHarnessImage } from '@frontbase/agent/workspace-turn';
import type { OcrEngine, PdfLibrary, SttEngine } from '@frontbase/liteparse';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import { maxWorkspaceAttachments } from './workspaceModels';

const maxFileBytes = 10 * 1024 * 1024;
const imageFile = /\.(?:png|jpe?g|webp)$/i;
const audioFile = /\.(?:wav|mp3|ogg|m4a|flac)$/i;
const modelAssets = () => new URL(import.meta.env.BASE_URL + 'frontagent-assets/models/', location.origin);
const wasmPaths = { mjs, wasm };
export type WorkspaceAttachment = { name: string; text?: string; image?: WorkspaceHarnessImage; truncated?: boolean };

async function prepareImage(file: File, signal: AbortSignal): Promise<WorkspaceHarnessImage> {
    const bitmap = await createImageBitmap(file);
    try {
        signal.throwIfAborted();
        const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser cannot prepare the image.');
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        if (dataUrl.length > 750_000) throw new Error('The prepared image is too large.');
        return { name: file.name.slice(0, 180), dataUrl };
    } finally { bitmap.close(); }
}

let ocrEngine: OcrEngine | undefined;
let sttEngine: SttEngine | undefined;

export async function readWorkspaceAttachments(files: File[], vision: boolean, signal: AbortSignal): Promise<WorkspaceAttachment[]> {
    if (files.length > maxWorkspaceAttachments) throw new Error('Attach up to two files per message.');
    const attachments: WorkspaceAttachment[] = [];
    for (const file of files) {
        signal.throwIfAborted();
        if (file.size === 0 || file.size > maxFileBytes) throw new Error('Choose a non-empty file up to 10 MB.');
        if (vision && imageFile.test(file.name)) {
            attachments.push({ name: file.name, image: await prepareImage(file, signal) });
            continue;
        }
        const liteparse = await import('@frontbase/liteparse');
        const audio = audioFile.test(file.name);
        const pdf = /\.pdf$/i.test(file.name);
        let pdfjs: PdfLibrary | undefined;
        if (pdf) {
            const lib = await import('pdfjs-dist');
            lib.GlobalWorkerOptions.workerSrc = pdfWorker;
            pdfjs = lib as unknown as PdfLibrary;
        }
        if (audio) sttEngine ??= liteparse.createMoonshineSttEngine({
            modelOrigin: liteparse.createMoonshineModelOrigin(modelAssets()), wasmPaths,
            maxSeconds: 60, maxLoadedModels: 1, debug: false,
        });
        if (pdf || imageFile.test(file.name)) ocrEngine ??= liteparse.createRapidOcrEngine({
            runner: liteparse.createRapidOcrRunner({ modelOrigin: liteparse.createPublicModelOrigin(modelAssets()), wasmPaths, debug: false }),
        });
        const parsed = await liteparse.parseDocument(file, {
            filename: file.name, mime: file.type, signal, maxBytes: maxFileBytes,
            maxChars: 2800, maxPages: 4,
            pdfjs, ocrEngine, ...(audio && { sttEngine, sttLanguage: 'auto' }),
        });
        signal.throwIfAborted();
        if (!parsed.text.trim()) throw new Error('No readable text was found in ' + file.name + '.');
        attachments.push({ name: file.name, text: parsed.text, truncated: parsed.meta.truncated });
    }
    return attachments;
}
