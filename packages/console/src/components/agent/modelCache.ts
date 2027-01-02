// Shared public model files only. No conversations, account data or credentials.
export async function openModelCache() {
    return globalThis.caches.open('frontbase-model-files-v1');
}
