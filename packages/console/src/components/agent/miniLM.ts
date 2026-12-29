import { createEmbeddingIndex, type EmbeddingAdapter } from '@frontbase/agent/control-plane';
import { miniLMAssets, miniLMRevision, noteSourceDigest } from '@frontbase/agent/browser-models';
import type { WorkspaceAdvice } from './miniLMRanking';
import { onDeviceScopeRevoked } from './deviceScope';
import { loadMiniLMAsset, loadVisitorMiniLMAsset } from './miniLMAssets';
import workerUrl from './miniLMWorker.ts?worker&url';
import { currentWorkspaceOffline as activeStore } from '../../../../frontagent/src/offline/client';

export async function catalogDigest(category:string,entry:ToolCandidate){
    if(category==='private-note')return noteSourceDigest(entry.description);
    const bytes=new TextEncoder().encode(JSON.stringify(['v1',miniLMAssets.encoder.sha256,miniLMAssets.tokenizer.sha256,category,entry.name,entry.description]));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
// Pass the same runtime paths used by workspaceAttachments to the worker.
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

export type ToolCandidate = { name: string; description: string; contentOnly?: boolean };
// One object per dispatch. Reuse one query embedding across the granted
// catalog, skills and device references, never between users or turns.
export type TurnQuery = {text:string; vector?:Float32Array};
export type MiniLMJob = {
    queryVector?:Float32Array;
    ephemeral?:boolean;
    query: string;
    tools: ToolCandidate[];
    vectors?:(Float32Array|null)[];
    assets?: { encoder: ArrayBuffer; tokenizer: ArrayBuffer; wasmPaths: { mjs: string; wasm: string } };
};

let worker: Worker | undefined;
let active: AbortController | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;

export function disposeMiniLM() {
    knowledgeEmbeddings.clear();
    stopWorker();
}

// A failed download or timeout is an unavailable encoder. Keep it distinct
// from a revoked scope, which invalidates the entire in-flight turn.
function stopWorker(){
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

/** No execution here. Undefined means advice is unavailable. The caller chooses a fallback. */
export async function adviseWorkspaceTurn(query: string, tools: ToolCandidate[], signal: AbortSignal, category='tool', status?: (text: string) => void, turn?:TurnQuery, localProfileId?:string): Promise<WorkspaceAdvice | undefined> {
    const indexed = category==='private-index';
    const privateInput = category==='private' || indexed;
    // Avoid a second session, queueing another prompt, or partial input truncation.
    if (active || signal.aborted || typeof Worker === 'undefined' || !query.trim() || query.length > 2048 ||
        (!indexed && !tools.length) || tools.length > 80 || tools.some(t => !t.name || t.name.length > 180 ||
            typeof t.description !== 'string' || t.description.length > 1024)) return;
    const names = new Set(tools.map(t => t.name));
    if (names.size !== tools.length) return;

    const job: MiniLMJob = { query, tools: tools.map(({name, description, contentOnly}) => ({
        name, description, ...(privateInput && contentOnly ? {contentOnly: true} : {}),
    })) };
    if (turn?.text===query && turn.vector) job.queryVector=turn.vector;
    if (privateInput) job.ephemeral=true;
    // A null slot requests the encoded entry back for the store-scoped RAM index.
    // An empty batch requests just the current query vector.
    if (indexed) job.vectors = tools.map(()=>null);
    clearTimeout(idle);
    const operation = active = new AbortController();
    const visitor = category === 'visitor';
    let deadline = setTimeout(stopWorker, category === 'tool' && worker ? 4_000 : 30_000);
    signal.addEventListener('abort', disposeMiniLM, {once: true});
    try {
        // Only catalog entries persist. A query vector is used for this request alone.
        const db = visitor || privateInput ? undefined : activeStore();
        const keys=db ? await Promise.all(tools.map(tool=>catalogDigest(category,tool))) : [];
        const saved=await db?.vectors(keys).catch(()=>undefined);
        if(saved)job.vectors=keys.map(key=>saved[key]??null);
        if(operation.signal.aborted||signal.aborted)return;
        const advice = await new Promise<WorkspaceAdvice | undefined>((resolve, reject) => {
            operation.signal.addEventListener('abort', () => resolve(undefined), {once: true});
            async function run() {
                const transfer: ArrayBuffer[] = [];
                if (!worker) {
                    // A cold download can outlast an inference deadline. The asset
                    // loader bounds inactivity without timing out an active transfer.
                    clearTimeout(deadline);
                    const bytes = (key: keyof typeof miniLMAssets) => {
                        const file = miniLMAssets[key];
                        let last = -Infinity;
                        let percent = -1;
                        const progress: NonNullable<Parameters<typeof loadMiniLMAsset>[3]> = (phase, loaded) => {
                            if (!status || operation.signal.aborted || phase !== 'download') return;
                            const now = performance.now();
                            const next = Math.floor(loaded * 100 / file.bytes);
                            if (next === percent || (next < 100 && now - last < 200)) return;
                            last = now;
                            percent = next;
                            status('Downloading MiniLM ' + key + ' ' + percent + '%');
                        };
                        return visitor ? loadVisitorMiniLMAsset(key, operation.signal, false, progress, localProfileId)
                            : loadMiniLMAsset(file, operation.signal, false, progress);
                    };
                    const tokenizer = await bytes('tokenizer');
                    const encoder = await bytes('encoder');
                    operation.signal.throwIfAborted();
                    status?.('Starting MiniLM…');
                    job.assets = { encoder, tokenizer, wasmPaths: { mjs, wasm } };
                    transfer.push(encoder, tokenizer);
                    worker = new Worker(workerUrl, { type: 'module' });
                    deadline = setTimeout(stopWorker, 30_000);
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
        if (db && db !== activeStore()) return;
        const persisted=advice?.persisted;
        if(db && saved && persisted && persisted.entries.length===keys.length){
            const fresh=keys.flatMap((digest,i)=>saved[digest]?[]:[{digest,category,value:persisted.entries[i]}]);
            await db.indexVectors(fresh).catch(()=>{});
        }
        if (operation.signal.aborted || signal.aborted || (db && db !== activeStore())) return;
        if (turn?.text===query && advice?.queryVector?.length===384 && advice.queryVector.every(Number.isFinite))
            turn.vector=advice.queryVector;
        return advice;
    } catch {
        stopWorker();
        idle = setTimeout(disposeMiniLM, 60_000);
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

// Reuse the existing worker and its idle/abort controls. The private-index
// path returns the ordered batch without persisting text or vectors to PGlite.
export const browserMiniLM:EmbeddingAdapter={
    revision:miniLMRevision+':wasm',dimensions:384,
    async encode(texts,signal){
        if(!texts.length)return [];
        const [query,...labels]=texts;
        const choices=labels.map((description,i)=>({name:String(i),description,contentOnly:true}));
        const result=await adviseWorkspaceTurn(query,choices,signal,'private-index');
        if(result?.persisted)return [result.persisted.query,...result.persisted.entries];
    },
};
export const knowledgeEmbeddings=createEmbeddingIndex(browserMiniLM);

/** Use the private, ephemeral path. Never persist audience-specific search text. */
export const rankKnowledge:import('@frontbase/agent/control-plane').KnowledgeRanker=async(query,labels,signal)=>{
    const choices=labels.map((description,i)=>({name:String(i),description,contentOnly:true}));
    const result=await adviseWorkspaceTurn(query,choices,signal,'private');
    if (!result) return undefined;
    const scores=new Map(result.ranking.map(row=>[row.name,row.similarity]));
    return choices.map(row=>scores.get(row.name)??NaN);
};
