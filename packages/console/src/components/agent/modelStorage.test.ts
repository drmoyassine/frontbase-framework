import { Blob } from 'node:buffer';
import { afterEach, expect, it, vi } from 'vitest';
import { modelErrors, modelFiles, modelStorage, safeModelError } from './modelStorage';

afterEach(() => vi.unstubAllGlobals());
it('streams public files, isolates other cache entries and deletes cleanly', async () => {
    // The auth suite replaces Blob globally. Restore real stream semantics.
    vi.stubGlobal('Blob', Blob);
    const entries = new Map<string, Response>([['https://example.test/other', new Response('other')]]);
    const files = modelFiles({
        match: async (key: string) => entries.get(key)?.clone(),
        keys: async () => Array.from(entries.keys(), url => ({ url })),
        put: async (key: string, response: Response) => { entries.set(key, response); },
        delete: async (key: string) => entries.delete(key),
    } as unknown as Cache);
    const key = 'file/one?x';
    expect(await files.read(key)).toBeNull();
    await files.write(key, new Response('bytes').body!);
    expect(await files.list()).toEqual([{key, size: 5}]);
    await files.delete(key);
    expect(await files.getSize(key)).toBe(-1);
    expect(entries.size).toBe(1);
});
it('selects cache storage when OPFS is unavailable and fails clearly when both are denied', async () => {
    vi.stubGlobal('Worker', class Worker {});
    vi.stubGlobal('navigator', { storage: {} });
    const open = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('private detail'));
    vi.stubGlobal('caches', { open });
    expect((await modelStorage()).cacheManager).toBeDefined();
    await expect(modelStorage()).rejects.toThrow(modelErrors.storage);
});
it('only exposes known recovery advice', () => {
    expect(safeModelError(new DOMException('secret','QuotaExceededError'))?.message).toBe(modelErrors.quota);
    expect(safeModelError(new Error('out of memory at private path'))?.message).toBe(modelErrors.memory);
    expect(safeModelError(new Error('private detail'))).toBeUndefined();
});
