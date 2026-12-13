import { miniLMAssets } from '@frontbase/agent/browser-models';
import { onDeviceScopeRevoked } from './deviceScope';
import { loadMiniLMAsset } from './miniLMAssets';
import workerUrl from './miniLMWorker.ts?worker&url';
// Resolve these in the console build alongside workspaceAttachments. Importing
// them in the worker build emits a second 13 MB copy under a different URL.
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

export type ToolCandidate = { name: string; description: string };
export type MiniLMJob = {
    query: string;
    tools: ToolCandidate[];
    assets?: { encoder: ArrayBuffer; tokenizer: ArrayBuffer; wasmPaths: { mjs: string; wasm: string } };
};

let worker: Worker | undefined;
let active: AbortController | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;

export function disposeMiniLM() {
    clearTimeout(idle);
    worker?.terminate();
    worker = undefined;
    active?.abort();
}

onDeviceScopeRevoked(disposeMiniLM);
if (typeof window !== 'undefined') window.addEventListener('pagehide', disposeMiniLM);

/** Rank only the currently authorized candidates. Empty means keep the complete
 * existing catalog. No tool execution, profile changes or model-generated grants. */
export async function rankWorkspaceTools(query: string, tools: ToolCandidate[], signal: AbortSignal): Promise<string[]> {
    // Avoid a second session, queueing another prompt, or partial input truncation.
    if (active || signal.aborted || typeof Worker === 'undefined' || !query.trim() || query.length > 2048 ||
        tools.length < 2 || tools.length > 80 || tools.some(t => !t.name || t.name.length > 180 ||
            typeof t.description !== 'string' || t.description.length > 1024)) return [];
    const names = new Set(tools.map(t => t.name));
    if (names.size !== tools.length) return [];

    const job: MiniLMJob = { query, tools: tools.map(({name, description}) => ({name, description})) };
    clearTimeout(idle);
    const operation = active = new AbortController();
    const deadline = setTimeout(disposeMiniLM, worker ? 4_000 : 30_000);
    signal.addEventListener('abort', disposeMiniLM, {once: true});
    try {
        return await new Promise<string[]>((resolve, reject) => {
            operation.signal.addEventListener('abort', () => resolve([]), {once: true});
            async function run() {
                const transfer: ArrayBuffer[] = [];
                if (!worker) {
                    const tokenizer = await loadMiniLMAsset(miniLMAssets.tokenizer, operation.signal);
                    const encoder = await loadMiniLMAsset(miniLMAssets.encoder, operation.signal);
                    operation.signal.throwIfAborted();
                    job.assets = { encoder, tokenizer, wasmPaths: { mjs, wasm } };
                    transfer.push(encoder, tokenizer);
                    worker = new Worker(workerUrl, { type: 'module' });
                }
                worker.onerror = worker.onmessageerror = () => reject(new Error('MiniLM worker unavailable'));
                worker.onmessage = ({ data }) => {
                    if (Array.isArray(data) && data.length === names.size && new Set(data).size === names.size &&
                        data.every(name => names.has(name))) resolve(data);
                    else reject(new Error('Invalid MiniLM response'));
                };
                worker.postMessage(job, transfer);
            }
            void run().catch(reject);
        });
    } catch {
        disposeMiniLM();
        return [];
    } finally {
        active = undefined;
        clearTimeout(deadline);
        signal.removeEventListener('abort', disposeMiniLM);
        if (worker) {
            worker.onmessage = worker.onerror = worker.onmessageerror = null;
            idle = setTimeout(disposeMiniLM, 60_000);
        }
    }
}
