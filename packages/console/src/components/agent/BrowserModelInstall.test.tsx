import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { miniLMAssets, miniModel, nanoModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';
import { BrowserModelInstall } from './BrowserModelInstall';

const cache = vi.hoisted(() => ({ readMiniLMCache: vi.fn(), loadMiniLMAsset: vi.fn() }));
vi.mock('./modelStorage', () => ({ modelStorage: async () => ({}) }));
vi.mock('./miniLMAssets', () => cache);

const manager = vi.hoisted(() => ({
    getModels: vi.fn(async (): Promise<{url:string;size:number;mmprojUrl?:string}[]> => []),
    getModelOrDownload: vi.fn(),
}));
vi.mock('../../../wllama/index.mjs', () => ({
    ModelManager: class {
        getModels = manager.getModels;
        getModelOrDownload = manager.getModelOrDownload;
    },
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    sessionStorage.removeItem('frontbase:prepare-model-after-setup');
    sessionStorage.removeItem('frontbase:prepare-qwen-after-setup');
});

it('recognizes only the selected decoder by URL and exact byte count', async () => {
    manager.getModels.mockResolvedValueOnce([
        {url:location.origin+miniModel.path,size:miniModel.bytes},
        {url:location.origin+visionModel.path,size:miniModel.bytes},
    ]);
    manager.getModelOrDownload.mockResolvedValueOnce({size:visionModel.bytes});
    render(<BrowserModelInstall profile={visionModel} semantic={false}/>);
    expect(await screen.findByText(/219 MiB/)).toBeVisible();
    expect(screen.getByText(/additional 98 MiB/)).toBeVisible();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Download model'}));
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(cache.loadMiniLMAsset).not.toHaveBeenCalled();
    expect(cache.readMiniLMCache).not.toHaveBeenCalled();
    expect(manager.getModelOrDownload).toHaveBeenCalledTimes(1);
    expect(manager.getModelOrDownload).toHaveBeenCalledWith({url:location.origin+visionModel.path},expect.objectContaining({connections:1}));
});

it('uses the Nano setup request only once and never downloads another profile on its behalf', async () => {
    sessionStorage.setItem('frontbase:prepare-model-after-setup','nano');
    manager.getModelOrDownload.mockResolvedValueOnce({size:nanoModel.bytes});
    const {rerender}=render(<BrowserModelInstall key="mini" profile={miniModel} semantic={false}/>);
    expect(await screen.findByRole('button',{name:'Download model'})).toBeVisible();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
    rerender(<BrowserModelInstall key="nano" profile={nanoModel} semantic/>);
    expect(await screen.findByText('Model and MiniLM ready in this browser.')).toBeVisible();
    expect(cache.loadMiniLMAsset.mock.calls.map(([asset]) => asset)).toEqual([miniLMAssets.tokenizer,miniLMAssets.encoder]);
    expect(cache.loadMiniLMAsset.mock.calls[0][2]).toBe(true);
    expect(manager.getModelOrDownload).toHaveBeenCalledWith({url:location.origin+nanoModel.path},expect.anything());
    expect(sessionStorage.getItem('frontbase:prepare-model-after-setup')).toBeNull();
});

it('prepares only the missing encoder for an existing decoder and retries without resetting the model', async () => {
    const saved = [{url:location.origin+miniModel.path,size:miniModel.bytes}];
    manager.getModels.mockResolvedValueOnce(saved).mockResolvedValueOnce(saved);
    for (let i=0; i<2; i++) cache.readMiniLMCache.mockResolvedValueOnce(new ArrayBuffer(1)).mockResolvedValueOnce(undefined);
    cache.loadMiniLMAsset.mockRejectedValueOnce(new Error('Storage unavailable'));
    render(<BrowserModelInstall profile={miniModel} semantic/>);
    expect(await screen.findByText(/MiniLM encoder.*Storage unavailable/)).toBeVisible();
    expect(cache.loadMiniLMAsset).toHaveBeenCalledOnce();
    fireEvent.click(await screen.findByRole('button',{name:'Retry MiniLM'}));
    expect(await screen.findByText('Model and MiniLM ready in this browser.')).toBeVisible();
    expect(cache.loadMiniLMAsset.mock.calls.map(([asset])=>asset)).toEqual([miniLMAssets.encoder,miniLMAssets.encoder]);
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});

it('reuses both verified assets on another profile', async () => {
    cache.readMiniLMCache.mockResolvedValueOnce(new ArrayBuffer(1)).mockResolvedValueOnce(new ArrayBuffer(1));
    manager.getModels.mockResolvedValueOnce([{url:location.origin+visionModel.path,size:visionModel.bytes}]);
    render(<BrowserModelInstall profile={visionModel} semantic/>);
    expect(await screen.findByText('Model and MiniLM ready in this browser.')).toBeVisible();
    expect(cache.loadMiniLMAsset).not.toHaveBeenCalled();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});

it('retains cached Qwen weights and consumes the former setup intent', async () => {
    sessionStorage.setItem('frontbase:prepare-qwen-after-setup','yes');
    manager.getModels.mockResolvedValueOnce([{url:location.origin+qwenModel.path,size:qwenModel.bytes}]);
    render(<BrowserModelInstall profile={qwenModel} semantic={false}/>);
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(sessionStorage.getItem('frontbase:prepare-qwen-after-setup')).toBeNull();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});

it('recognizes Qwen after wllama groups the projector with its decoder', async () => {
    manager.getModels.mockResolvedValueOnce([{
        url:location.origin+qwenModel.path, mmprojUrl:location.origin+qwenModel.projectorPath,
        size:qwenModel.bytes+qwenModel.projectorBytes,
    }]);
    render(<BrowserModelInstall profile={qwenModel} semantic={false}/>);
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});

it('cancels a pending download on profile change and never auto-starts the next model', async () => {
    manager.getModelOrDownload.mockImplementationOnce(() => new Promise(() => {}));
    const {rerender}=render(<BrowserModelInstall key="nano" profile={nanoModel} semantic/>);
    fireEvent.click(await screen.findByRole('button',{name:'Download model'}));
    await screen.findByRole('button',{name:'Cancel download'});
    const signal=manager.getModelOrDownload.mock.calls[0][1].signal;
    rerender(<BrowserModelInstall key="mini" profile={miniModel} semantic={false}/>);
    expect(signal.aborted).toBe(true);
    expect(await screen.findByRole('button',{name:'Download model'})).toBeVisible();
    expect(manager.getModelOrDownload).toHaveBeenCalledTimes(1);
});

it('starts missing MiniLM files when the decoder is cached and shows progress until cancelled', async () => {
    manager.getModels.mockResolvedValueOnce([{url:location.origin+nanoModel.path,size:nanoModel.bytes}]);
    cache.loadMiniLMAsset.mockImplementationOnce((asset, _signal, _persistent, report) => {
        report('download', Math.ceil(asset.bytes / 2));
        return new Promise(()=>{});
    });
    render(<BrowserModelInstall profile={nanoModel} semantic/>);
    expect(await screen.findByText(/Downloading MiniLM tokenizer.*50%/)).toBeVisible();
    const [, signal, , report] = cache.loadMiniLMAsset.mock.calls[0];
    act(()=>report('verify', miniLMAssets.tokenizer.bytes));
    expect(screen.getByRole('status')).toHaveTextContent('Verifying MiniLM tokenizer');
    act(()=>report('save', miniLMAssets.tokenizer.bytes));
    expect(screen.getByRole('status')).toHaveTextContent('Saving MiniLM tokenizer');
    fireEvent.click(screen.getByRole('button',{name:'Cancel download'}));
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole('button',{name:'Download MiniLM'})).toBeVisible();
    act(()=>{ window.dispatchEvent(new Event('online')); });
    expect(cache.loadMiniLMAsset).toHaveBeenCalledOnce();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});

it('defers repair until online and honors disabled MiniLM on a cached decoder', async () => {
    const online = vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
    const saved = [{url:location.origin+nanoModel.path,size:nanoModel.bytes}];
    manager.getModels.mockResolvedValueOnce(saved).mockResolvedValueOnce(saved).mockResolvedValueOnce(saved);
    const {rerender}=render(<BrowserModelInstall profile={nanoModel} semantic={false}/>);
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(cache.readMiniLMCache).not.toHaveBeenCalled();
    rerender(<BrowserModelInstall profile={nanoModel} semantic/>);
    expect(await screen.findByText('Reconnect to download missing files.')).toBeVisible();
    expect(cache.loadMiniLMAsset).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(()=>{ window.dispatchEvent(new Event('online')); });
    expect(await screen.findByText('Model and MiniLM ready in this browser.')).toBeVisible();
    expect(cache.loadMiniLMAsset).toHaveBeenCalledTimes(2);
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});
