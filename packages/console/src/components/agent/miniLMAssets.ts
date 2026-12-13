import type { miniLMAssets } from '@frontbase/agent/browser-models';

type Asset = (typeof miniLMAssets)[keyof typeof miniLMAssets];

async function verified(buffer: ArrayBuffer, asset: Asset) {
    if (buffer.byteLength !== asset.bytes) return false;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') === asset.sha256;
}

// Fetch through the console's normal same-origin project/session transport.
// Only verified public model bytes go to OPFS. A restricted storage policy
// or a full disk must not prevent in-memory use.
export async function loadMiniLMAsset(asset: Asset, signal: AbortSignal): Promise<ArrayBuffer> {
    signal.throwIfAborted();
    let directory: FileSystemDirectoryHandle | undefined;
    try {
        const root = await navigator.storage.getDirectory();
        directory = await root.getDirectoryHandle('frontagent-minilm', { create: true });
        const cached = await (await directory.getFileHandle(asset.sha256)).getFile();
        if (cached.size === asset.bytes) {
            const bytes = await cached.arrayBuffer();
            if (await verified(bytes, asset)) return bytes;
        }
    } catch { /* cache miss or OPFS unavailable */ }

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
            } catch { await writer.abort(); }
        } catch { /* storage is optional */ }
    }
    return buffer;
}
