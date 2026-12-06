import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalAgentChat } from './GlobalAgentChat';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/lib/edition', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/edition')>(), isCloud: () => false,
}));
vi.mock('./WorkspaceAgentSettingsModal', () => ({ WorkspaceAgentSettingsModal: () => null }));
vi.mock('./deviceInference', () => ({
    createWorkspaceDeviceSession: async () => ({ close: vi.fn() }),
    generateOnDevice: async (...args: Parameters<typeof import('./deviceInference')['generateOnDevice']>) => {
        args[6]('Hello');
        args[5]('Context 25/4096');
    },
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('opens the dashboard bubble and displays context usage after a local reply', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ sources: [], selection: null })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<MemoryRouter><QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    expect(await screen.findByText('This browser · Qwen3.5-0.8B')).toBeVisible();
    expect(screen.getByRole('link', {name:'Agent settings'})).toHaveAttribute('href','/settings?tab=keys');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/tokens on last turn/)).toBeNull();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, {target: {value: 'Say hello'}});
    await vi.waitFor(()=>expect(input.closest('form')!.querySelector('button[type="submit"]')).toBeEnabled());
    fireEvent.submit(input.closest('form')!);
    expect(await screen.findByText('Context 25/4096 tokens on last turn')).toBeVisible();
    expect(screen.getByText('Hello')).toBeVisible();
    // A different tab saves a hosted default while this conversation is open.
    const remote={id:'notebook:b',provider:'kaggle',name:'Hosted Qwen',kind:'GPU',model:'model',status:'ready'};
    const updated={sources:[remote],selection:{source:remote.id,model:remote.model}};
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json(updated)));
    act(()=>{client.setQueriesData({queryKey:['workspace-model-sources']},()=>updated);});
    expect(screen.getByText('This browser · Qwen3.5-0.8B')).toBeVisible();
    fireEvent.click(screen.getByRole('button', {name: 'Close workspace chat'}));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    expect(await screen.findByText('Kaggle · Hosted Qwen · ready')).toBeVisible();
    expect(screen.queryByText('Hello')).toBeNull();
});
