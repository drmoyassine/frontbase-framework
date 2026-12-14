import type { miniLMAssets } from '@frontbase/agent/browser-models';

type Asset = (typeof miniLMAssets)[keyof typeof miniLMAssets];

async function verified(buffer: ArrayBuffer, asset: Asset) {
    if (buffer.byteLength !== asset.bytes) return false;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') === asset.sha256;
}

async function miniLMDirectory(create: boolean) {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle('frontagent-minilm', { create });
}

export async function readMiniLMCache(asset: Asset, signal: AbortSignal): Promise<ArrayBuffer | undefined> {
    signal.throwIfAborted();
    try {
        const directory = await miniLMDirectory(false);
        const cached = await (await directory.getFileHandle(asset.sha256)).getFile();
        if (cached.size === asset.bytes) {
            const bytes = await cached.arrayBuffer();
            if (await verified(bytes, asset)) return bytes;
        }
    } catch { /* cache miss or OPFS unavailable */ }
}

// Chat can use verified bytes in memory. An explicit installation requires persistence.
export async function loadMiniLMAsset(asset: Asset, signal: AbortSignal, persist = false): Promise<ArrayBuffer> {
    const cached = await readMiniLMCache(asset, signal);
    signal.throwIfAborted();
    if (cached) return cached;
    const directory = await miniLMDirectory(true).catch(() => undefined);
    if (!directory && persist) throw new Error('MiniLM storage is unavailable in this browser.');
    signal.throwIfAborted();
    const response = await fetch(asset.path, { signal, mode: 'same-origin', redirect: 'error', cache: 'no-store' });
    const length = response.headers.get('content-length');
    if (response.status !== 200 || !response.body || (length !== null && Number(length) !== asset.bytes)) {
        await response.body?.cancel();
        throw new Error('MiniLM asset unavailable');
    }
    // A missing or inaccurate Content-Length must never allow an unbounded allocation.
    const buffer = new ArrayBuffer(asset.bytes);
    const bytes = new Uint8Array(buffer);
    const reader = response.body.getReader();
    let offset = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes.set(value, offset);
            offset += value.length;
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
    if (offset !== asset.bytes || !await verified(buffer, asset)) throw new Error('MiniLM asset verification failed');
    signal.throwIfAborted();
    if (directory) {
        try {
            const file = await directory.getFileHandle(asset.sha256, { create: true });
            const writer = await file.createWritable();
            try {
                await writer.write(buffer);
                await writer.close();
            } catch (error) {
                await writer.abort().catch(() => {});
                throw error;
            }
        } catch {
            if (persist) throw new Error('Could not save MiniLM. Check available browser storage.');
        }
    }
    return buffer;
}
