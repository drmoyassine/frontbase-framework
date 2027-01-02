import { CacheManager } from '@wllama/wllama';

// Only public model bytes and wllama's file metadata may enter this cache.
// Keep the normal OPFS path for browsers that support it.
import { openModelCache } from './modelCache';

export const modelErrors = {
    storage: 'Model storage is unavailable. Allow site storage or try a regular browser tab.',
    quota: 'Not enough storage for this model. Free space on this device and retry.',
    memory: 'The model ran out of memory. Close other tabs or choose a smaller model and retry.',
    engine: 'This browser cannot run the local model. Update your browser or try another device.',
    vision: 'Unexpected FrontAgent Vision model. Check the pinned GGUF version.',
    download: 'The model could not load. Check your connection and retry the model download.',
};

export function safeModelError(error: unknown): Error | undefined {
    const message = error instanceof Error ? error.message : '';
    if (Object.values(modelErrors).includes(message)) return new Error(message);
    const kind = error instanceof Error || error instanceof DOMException ? error.name : '';
    if (kind === 'QuotaExceededError') return new Error(modelErrors.quota);
    if (['NotAllowedError', 'SecurityError'].includes(kind) || message === 'No supported storage backend found')
        return new Error(modelErrors.storage);
    if (kind === 'CompileError') return new Error(modelErrors.engine);
    if (/out of memory|memory allocation failed|cannot enlarge memory|could not allocate memory/i.test(message))
        return new Error(modelErrors.memory);
    return undefined;
}

export async function modelCache() {
    try {
        return await openModelCache();
    } catch (error) {
        throw safeModelError(error) ?? new Error(modelErrors.storage);
    }
}

// Cache Storage consumes the stream directly. No range support, so retries
// always replace an entire file. The runtime only sees completed responses.
export function modelFiles(cache: Cache) {
    const prefix = new URL('/.frontbase-models/decoder/', location.origin).href;
    const url = (key: string) => prefix + encodeURIComponent(key);
    async function read(key: string) {
        const response = await cache.match(url(key));
        return response ? response.blob() : null;
    }
    async function getSize(key: string) {
        return (await read(key))?.size ?? -1;
    }
    return {
        isSupported: () => true,
        read, getSize,
        async write(key: string, stream: ReadableStream) {
            await cache.put(url(key), new Response(stream));
        },
        async delete(key: string) { await cache.delete(url(key)); },
        async list() {
            const results = [];
            for (const request of await cache.keys()) {
                if (!request.url.startsWith(prefix)) continue;
                const key = decodeURIComponent(request.url.slice(prefix.length));
                const size = await getSize(key);
                if (size >= 0) results.push({key, size});
            }
            return results;
        },
    };
}

// Match wllama 4's JSPI and relaxed-SIMD decision. Its JSPI-free
// Firefox path still uses the regular CPU module if relaxed SIMD is available.
export function needsCompatibilityRuntime() {
    if (typeof WebAssembly !== 'object') throw new Error(modelErrors.engine);
    const relaxed = WebAssembly.validate(new Uint8Array([
        0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,
        1,13,0,65,0,253,15,65,0,253,15,253,128,2,11,
    ]));
    return !relaxed || (!('Suspending' in WebAssembly) && !/Firefox\/[0-9.]+(?:\s|$)/.test(navigator.userAgent));
}

export async function modelStorage() {
    if (typeof WebAssembly !== 'object' || typeof Worker !== 'function')
        throw new Error(modelErrors.engine);
    try {
        if (typeof navigator.storage?.getDirectory === 'function'
            && typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype.createWritable === 'function') {
            await navigator.storage.getDirectory();
            return {};
        }
    } catch { /* Site policy can deny OPFS even when its API exists. */ }
    const cache = await modelCache();
    return {cacheManager: new CacheManager([modelFiles(cache)])};
}
