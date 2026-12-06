import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalAgentChat } from './GlobalAgentChat';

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
    render(<QueryClientProvider client={client}><GlobalAgentChat deviceScope="test-workspace" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', {name: 'Toggle Agent Chat'}));
    expect(screen.getByRole('combobox', {name: 'CPU runtime'})).toHaveValue('wllama');
    expect(screen.queryByText(/tokens on last turn/)).toBeNull();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, {target: {value: 'Say hello'}});
    fireEvent.submit(input.closest('form')!);
    expect(await screen.findByText('Context 25/4096 tokens on last turn')).toBeVisible();
    expect(screen.getByText('Hello')).toBeVisible();
    fireEvent.click(screen.getByRole('button', {name: 'Close workspace chat'}));
    expect(screen.queryByRole('combobox', {name: 'CPU runtime'})).toBeNull();
});
