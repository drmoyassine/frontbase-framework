import { miniLMAssets, visitorMediaPath } from '@frontbase/agent/browser-models';

import { openModelCache } from './modelCache';

type Asset = (typeof miniLMAssets)[keyof typeof miniLMAssets];

async function verified(buffer: ArrayBuffer, asset: Asset) {
    if (buffer.byteLength !== asset.bytes) return false;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') === asset.sha256;
}

async function miniLMDirectory(create: boolean) {
    if (create && typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype.createWritable !== 'function')
        throw new Error('Writable file handles are unavailable.');
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle('frontagent-minilm', { create });
}

type Progress = (phase: 'download' | 'verify' | 'save', loaded: number) => void;

// A slow transfer may take minutes. Bound silence, including blocked OPFS operations,
// without imposing a total time limit on a download that makes progress.
async function withIdleTimeout<T>(caller: AbortSignal, task: (signal: AbortSignal, reset: () => void) => Promise<T>) {
    caller.throwIfAborted();
    const timeout = new AbortController();
    const signal = AbortSignal.any([caller, timeout.signal]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
        signal.throwIfAborted();
        clearTimeout(timer);
        timer = setTimeout(() => timeout.abort(new Error('MiniLM stalled for 45 seconds. Check your connection and browser storage, then retry.')), 45_000);
    };
    reset();
    // OPFS does not accept an AbortSignal. Also settle the caller on cancellation.
    let cancel: () => void;
    const cancelled = new Promise<never>((_, reject) => {
        cancel = () => reject(signal.reason);
        signal.addEventListener('abort', cancel, { once: true });
    });
    try {
        return await Promise.race([task(signal, reset), cancelled]);
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel!);
    }
}

export function readMiniLMCache(asset: Asset, signal: AbortSignal) {
    return withIdleTimeout(signal, () => cachedBytes(asset));
}

async function cachedBytes(asset: Asset): Promise<ArrayBuffer | undefined> {
    try {
        const directory = await miniLMDirectory(false);
        const cached = await (await directory.getFileHandle(asset.sha256)).getFile();
        if (cached.size === asset.bytes) {
            const bytes = await cached.arrayBuffer();
            if (await verified(bytes, asset)) return bytes;
        }
    } catch { /* cache miss or OPFS unavailable */ }
    try {
        const response = await (await openModelCache()).match(semanticKey(asset));
        if (response) {
            const bytes = await response.arrayBuffer();
            if (await verified(bytes, asset)) return bytes;
        }
    } catch { /* missing cache or denied storage */ }
}

function semanticKey(asset: Asset) {
    return new URL('/.frontbase-models/semantic/' + asset.sha256, location.origin).href;
}

// Chat can use verified bytes in memory. An explicit installation requires persistence.
export function loadMiniLMAsset(asset: Asset, caller: AbortSignal, persist = false, progress?: Progress): Promise<ArrayBuffer> {
    return withIdleTimeout(caller, (signal, reset) => load(asset, signal, persist, reset, progress, import.meta.env.VITE_DEPLOYMENT_MODE==='cloud'));
}

// Public pages have no admin session. Never forward their URL, credentials or
// prompt. Only the two pinned catalog entries may use the public Hub transport.
export function loadVisitorMiniLMAsset(key: keyof typeof miniLMAssets, caller: AbortSignal, persist = false, progress?: Progress, localProfileId?: string) {
    const asset = key === 'tokenizer' ? miniLMAssets.tokenizer : miniLMAssets.encoder;
    return withIdleTimeout(caller, (signal, reset) => load(asset, signal, persist, reset, progress, true, localProfileId));
}

async function load(asset: Asset, signal: AbortSignal, persist: boolean, reset: () => void, progress?: Progress, visitor = false, localProfileId?: string) {
    const cached = await cachedBytes(asset);
    reset();
    if (cached) return cached;
    const directory = await miniLMDirectory(true).catch(() => undefined);
    const alternate = !directory ? await openModelCache().catch(() => undefined) : undefined;
    if (!directory && !alternate && persist) throw new Error('MiniLM storage is unavailable in this browser.');
    reset();
    progress?.('download', 0);
    const response = visitor && localProfileId !== undefined
        ? await fetch(visitorMediaPath(localProfileId, asset), { signal, mode: 'same-origin', redirect: 'error', credentials: 'omit', referrerPolicy:'no-referrer', cache:'no-store' })
        : visitor
        ? await fetch(asset.upstreamUrl, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
        : await fetch(asset.path, { signal, mode: 'same-origin', redirect: 'error', cache: 'no-store' });
    const length = response.headers.get('content-length');
    reset();
    // Browsers expose decoded bytes while Content-Length may describe compressed data.
    const encoded = response.headers.get('content-encoding');
    if (response.status !== 200 || !response.body) {
        await response.body?.cancel();
        if (!visitor && (response.status === 401 || response.status === 403)) throw new Error('Sign in to Frontbase again, then retry.');
        throw new Error('Download failed (HTTP ' + response.status + '). Retry the download.');
    }
    if (!visitor && (!encoded || encoded === 'identity') && length !== null && Number(length) !== asset.bytes) {
        await response.body.cancel();
        throw new Error('MiniLM file size did not match. Retry the download.');
    }
    // A missing or inaccurate Content-Length must never allow an unbounded allocation.
    const buffer = new ArrayBuffer(asset.bytes);
    const bytes = new Uint8Array(buffer);
    const reader = response.body.getReader();
    const stop = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener('abort', stop, { once: true });
    let offset = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            signal.throwIfAborted();
            if (done) break;
            if (!value.length) continue;
            if (value.length > asset.bytes - offset) throw new Error('MiniLM file exceeds its expected size.');
            bytes.set(value, offset);
            offset += value.length;
            reset();
            progress?.('download', offset);
        }
    } finally {
        signal.removeEventListener('abort', stop);
        stop();
    }
    reset();
    progress?.('verify', offset);
    if (offset !== asset.bytes || !await verified(buffer, asset)) throw new Error('MiniLM asset verification failed. Retry the download.');
    reset();
    if (directory) {
        progress?.('save', offset);
        try {
            const file = await directory.getFileHandle(asset.sha256, { create: true });
            signal.throwIfAborted();
            const writer = await file.createWritable();
            try {
                reset();
                await writer.write(buffer);
                reset();
                await writer.close();
            } catch (error) {
                await writer.abort().catch(() => {});
                throw error;
            }
        } catch {
            signal.throwIfAborted();
            if (persist) throw new Error('Could not save MiniLM. Check available browser storage.');
        }
    } else if (alternate) {
        progress?.('save', offset);
        try {
            await alternate.put(semanticKey(asset), new Response(buffer));
            reset();
            if (persist && !await cachedBytes(asset)) throw new Error('Cache write failed');
        } catch {
            signal.throwIfAborted();
            if (persist) throw new Error('Could not save MiniLM. Check available browser storage.');
        }
    }
    return buffer;
}
