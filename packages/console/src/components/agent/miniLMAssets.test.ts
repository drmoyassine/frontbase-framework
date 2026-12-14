import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMiniLMAsset } from './miniLMAssets';

const file = {
    path: '/api/edge-workspace-models/weights/fixture.onnx',
    bytes: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
} as unknown as Parameters<typeof loadMiniLMAsset>[0];
const load = () => loadMiniLMAsset(file, new AbortController().signal);
const download = vi.fn(async () => new Response('abc'));
const write = vi.fn(async (bytes: ArrayBuffer) => { cached = bytes; });
let cached: ArrayBuffer | undefined;

describe('MiniLM asset verification', () => {
    beforeEach(() => {
        cached = undefined;
        vi.stubGlobal('crypto', webcrypto);
        vi.stubGlobal('fetch', download);
        const directory = {
            getFileHandle: async () => ({
                getFile: async () => ({size: cached?.byteLength, arrayBuffer: async () => cached}),
                createWritable: async () => ({write, close: vi.fn()}),
            }),
        };
        vi.stubGlobal('navigator', { storage: {getDirectory: async () => ({getDirectoryHandle: async () => directory})} });
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

    it('verifies a fresh download and rechecks each OPFS hit', async () => {
        expect(new TextDecoder().decode(await load())).toBe('abc');
        await load();
        expect(download).toHaveBeenCalledOnce();
        expect(download).toHaveBeenCalledWith(file.path, expect.objectContaining({mode:'same-origin',redirect:'error'}));
        expect(write).toHaveBeenCalledOnce();
        cached = new ArrayBuffer(3);
        expect(new TextDecoder().decode(await load())).toBe('abc');
        expect(download).toHaveBeenCalledTimes(2);
    });

    it.each(['xyz','ab','abcd'])('rejects corrupt or mismatched bytes %s before storing', async body => {
        download.mockResolvedValueOnce(new Response(body));
        await expect(load()).rejects.toThrow();
        expect(write).not.toHaveBeenCalled();
    });

    it('does not report a completed installation if persistence is unavailable', async () => {
        const signal = new AbortController().signal;
        write.mockRejectedValueOnce(new Error('full'));
        await expect(loadMiniLMAsset(file, signal, true)).rejects.toThrow('Could not save MiniLM');
        vi.stubGlobal('navigator', {});
        await expect(loadMiniLMAsset(file, signal, true)).rejects.toThrow('storage is unavailable');
        expect(download).toHaveBeenCalledOnce();
    });

    it('permits verified memory-only use without OPFS', async () => {
        vi.stubGlobal('navigator', {});
        expect(new TextDecoder().decode(await load())).toBe('abc');
        expect(write).not.toHaveBeenCalled();
    });
});
