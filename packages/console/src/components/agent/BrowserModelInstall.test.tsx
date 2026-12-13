import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { miniModel, nanoModel, qwenModel, visionModel } from '@frontbase/agent/browser-models';
import { BrowserModelInstall } from './BrowserModelInstall';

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
    sessionStorage.removeItem('frontbase:prepare-model-after-setup');
    sessionStorage.removeItem('frontbase:prepare-qwen-after-setup');
});

it('recognizes only the selected decoder by URL and exact byte count', async () => {
    manager.getModels.mockResolvedValueOnce([
        {url:location.origin+miniModel.path,size:miniModel.bytes},
        {url:location.origin+visionModel.path,size:miniModel.bytes},
    ]);
    manager.getModelOrDownload.mockResolvedValueOnce({size:visionModel.bytes});
    render(<BrowserModelInstall profile={visionModel}/>);
    expect(await screen.findByText(/219 MiB/)).toBeVisible();
    expect(screen.getByText(/additional 98 MiB/)).toBeVisible();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Download model'}));
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(manager.getModelOrDownload).toHaveBeenCalledTimes(1);
    expect(manager.getModelOrDownload).toHaveBeenCalledWith({url:location.origin+visionModel.path},expect.objectContaining({connections:1}));
});

it('uses the Nano setup request only once and never downloads another profile on its behalf', async () => {
    sessionStorage.setItem('frontbase:prepare-model-after-setup','nano');
    manager.getModelOrDownload.mockResolvedValueOnce({size:nanoModel.bytes});
    const {rerender}=render(<BrowserModelInstall key="mini" profile={miniModel}/>);
    expect(await screen.findByRole('button',{name:'Download model'})).toBeVisible();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
    rerender(<BrowserModelInstall key="nano" profile={nanoModel}/>);
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(manager.getModelOrDownload).toHaveBeenCalledWith({url:location.origin+nanoModel.path},expect.anything());
    expect(sessionStorage.getItem('frontbase:prepare-model-after-setup')).toBeNull();
});

it('retains cached Qwen weights and consumes the former setup intent', async () => {
    sessionStorage.setItem('frontbase:prepare-qwen-after-setup','yes');
    manager.getModels.mockResolvedValueOnce([{url:location.origin+qwenModel.path,size:qwenModel.bytes}]);
    render(<BrowserModelInstall profile={qwenModel}/>);
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(sessionStorage.getItem('frontbase:prepare-qwen-after-setup')).toBeNull();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});

it('recognizes Qwen after wllama groups the projector with its decoder', async () => {
    manager.getModels.mockResolvedValueOnce([{
        url:location.origin+qwenModel.path, mmprojUrl:location.origin+qwenModel.projectorPath,
        size:qwenModel.bytes+qwenModel.projectorBytes,
    }]);
    render(<BrowserModelInstall profile={qwenModel}/>);
    expect(await screen.findByText('Model ready in this browser.')).toBeVisible();
    expect(manager.getModelOrDownload).not.toHaveBeenCalled();
});

it('cancels a pending download on profile change and never auto-starts the next model', async () => {
    manager.getModelOrDownload.mockImplementationOnce(() => new Promise(() => {}));
    const {rerender}=render(<BrowserModelInstall key="nano" profile={nanoModel}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Download model'}));
    await screen.findByRole('button',{name:'Cancel download'});
    const signal=manager.getModelOrDownload.mock.calls[0][1].signal;
    rerender(<BrowserModelInstall key="mini" profile={miniModel}/>);
    expect(signal.aborted).toBe(true);
    expect(await screen.findByRole('button',{name:'Download model'})).toBeVisible();
    expect(manager.getModelOrDownload).toHaveBeenCalledTimes(1);
});
