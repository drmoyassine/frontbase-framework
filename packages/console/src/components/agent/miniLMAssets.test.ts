import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { miniLMAssets } from '@frontbase/agent/browser-models';
import { loadMiniLMAsset, loadVisitorMiniLMAsset } from './miniLMAssets';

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
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

    it('does not fall back to private or external files when the visitor source fails', async () => {
        const id='08505ccb-3304-4ad4-8428-a101fd001617';
        download.mockResolvedValueOnce(new Response(null,{status:503}));
        await expect(loadVisitorMiniLMAsset('tokenizer',new AbortController().signal,true,undefined,id))
            .rejects.toThrow('HTTP 503');
        expect(download).toHaveBeenCalledOnce();
        expect(download).toHaveBeenCalledWith('/api/frontagent/visitor/'+id+'/media/minilm-l6-v2-tokenizer-v1.json',
            expect.objectContaining({mode:'same-origin',redirect:'error',credentials:'omit'}));
        expect(write).not.toHaveBeenCalled();
    });

    it('rechecks cached bytes when file storage is unavailable', async () => {
        vi.stubGlobal('navigator', { storage: {} });
        let stored: Response | undefined;
        const fallback = {
            match: async () => stored?.clone(),
            put: async (_url: string, value: Response) => { stored = value; },
        };
        vi.stubGlobal('caches', { open: async () => fallback });
        await loadMiniLMAsset(file, new AbortController().signal, true);
        await load();
        expect(download).toHaveBeenCalledOnce();
        stored = new Response('xyz');
        await load();
        expect(download).toHaveBeenCalledTimes(2);
    });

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

    it('checks decoded size and digest when the transport compressed a file', async () => {
        const progress = vi.fn();
        download.mockResolvedValueOnce(new Response('abc', {headers:{'content-length':'24','content-encoding':'gzip'}}));
        const bytes = await loadMiniLMAsset(file, new AbortController().signal, true, progress);
        expect(new TextDecoder().decode(bytes)).toBe('abc');
        expect(progress.mock.calls).toEqual([['download',0],['download',3],['verify',3],['save',3]]);
    });

    it('renews the idle timer only for received bytes, cancels a stalled reader and allows retry', async () => {
        vi.useFakeTimers();
        const cancel = vi.fn();
        let reader!: ReadableStreamDefaultController<Uint8Array>;
        download.mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
            start(controller) { reader = controller; }, cancel,
        })));
        const stopped = expect(load()).rejects.toThrow(/stalled/);
        await vi.advanceTimersByTimeAsync(35_000);
        reader.enqueue(Uint8Array.of(97));
        await vi.advanceTimersByTimeAsync(35_000);
        expect(cancel).not.toHaveBeenCalled();
        reader.enqueue(new Uint8Array(0));
        await vi.advanceTimersByTimeAsync(10_001);
        await stopped;
        expect(cancel).toHaveBeenCalledOnce();
        expect(write).not.toHaveBeenCalled();
        vi.useRealTimers();
        expect(new TextDecoder().decode(await load())).toBe('abc');
    });

    it('times out a stalled connection before headers', async () => {
        vi.useFakeTimers();
        download.mockImplementationOnce(() => new Promise<Response>(() => {}));
        const stopped = expect(load()).rejects.toThrow(/stalled/);
        await vi.advanceTimersByTimeAsync(45_001);
        await stopped;
        expect(write).not.toHaveBeenCalled();
    });

    it('fetches only pinned visitor bytes without credentials or a referrer', async () => {
        download.mockResolvedValueOnce(new Response('unauthorized',{status:401}));
        await expect(loadVisitorMiniLMAsset('tokenizer', new AbortController().signal)).rejects.toThrow('HTTP 401');
        expect(download).toHaveBeenCalledWith(miniLMAssets.tokenizer.upstreamUrl,
            expect.objectContaining({mode:'cors', credentials:'omit', referrerPolicy:'no-referrer'}));
        expect(write).not.toHaveBeenCalled();
    });

    it('explains expired authentication and never stores an error response', async () => {
        download.mockResolvedValueOnce(new Response('unauthorized',{status:401}));
        await expect(load()).rejects.toThrow(/Sign in/);
        expect(write).not.toHaveBeenCalled();
    });
});
