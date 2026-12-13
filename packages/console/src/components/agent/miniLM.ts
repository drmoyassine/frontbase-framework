import { miniLMAssets } from '@frontbase/agent/browser-models';
import type { WorkspaceAdvice } from './miniLMRanking';
import { onDeviceScopeRevoked } from './deviceScope';
import { loadMiniLMAsset } from './miniLMAssets';
import workerUrl from './miniLMWorker.ts?worker&url';
// Pass the same runtime paths used by workspaceAttachments to the worker.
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

function validAdvice(data: WorkspaceAdvice, names: Set<string>) {
    const ranking = data?.ranking;
    const vote = data?.decision;
    if (!Array.isArray(ranking) || ranking.length !== names.size ||
        !ranking.every((row, i) => names.has(row?.name) && Number.isFinite(row.similarity) &&
            Math.abs(row.similarity) <= 1.00001 && Number.isFinite(row.score) &&
            row.score >= row.similarity && row.score - row.similarity <= 0.20001 &&
            (!i || ranking[i - 1].score >= row.score)) ||
        new Set(ranking.map(row => row.name)).size !== names.size) return false;
    return typeof vote?.intent === 'string' &&
        [vote.can, vote.clarify, vote.blocked].every(v => typeof v === 'boolean') &&
        [vote.confidence, vote.ask, vote.support].every(v => Number.isFinite(v) && v >= 0 && v <= 1) &&
        [0, 1, 2].includes(vote.complexity);
}

/** Ranking-only view for callers that do not need the English decision scores. */
export async function rankWorkspaceTools(query: string, tools: ToolCandidate[], signal: AbortSignal): Promise<string[]> {
    if (tools.length < 2) return [];
    return (await adviseWorkspaceTurn(query, tools, signal))?.ranking.map(row => row.name) ?? [];
}

/** No execution here. Undefined means keep the existing authorized catalog. */
export async function adviseWorkspaceTurn(query: string, tools: ToolCandidate[], signal: AbortSignal): Promise<WorkspaceAdvice | undefined> {
    // Avoid a second session, queueing another prompt, or partial input truncation.
    if (active || signal.aborted || typeof Worker === 'undefined' || !query.trim() || query.length > 2048 ||
        !tools.length || tools.length > 80 || tools.some(t => !t.name || t.name.length > 180 ||
            typeof t.description !== 'string' || t.description.length > 1024)) return;
    const names = new Set(tools.map(t => t.name));
    if (names.size !== tools.length) return;

    const job: MiniLMJob = { query, tools: tools.map(({name, description}) => ({name, description})) };
    clearTimeout(idle);
    const operation = active = new AbortController();
    const deadline = setTimeout(disposeMiniLM, worker ? 4_000 : 30_000);
    signal.addEventListener('abort', disposeMiniLM, {once: true});
    try {
        return await new Promise<WorkspaceAdvice | undefined>((resolve, reject) => {
            operation.signal.addEventListener('abort', () => resolve(undefined), {once: true});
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
                    if (validAdvice(data, names)) resolve(data);
                    else reject(new Error('Invalid MiniLM response'));
                };
                worker.postMessage(job, transfer);
            }
            void run().catch(reject);
        });
    } catch {
        disposeMiniLM();
        return;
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
