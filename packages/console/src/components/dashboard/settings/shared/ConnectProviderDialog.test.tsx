import React from 'react';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ status: vi.fn(), connect: vi.fn() }));
vi.mock('@/components/deployment/provider-connect', async importOriginal => ({
    ...await importOriginal<typeof import('@/components/deployment/provider-connect')>(),
    readProviderConnections: mocks.status, connectProvider: mocks.connect,
}));
vi.mock('./connect-dialog/useConnectProvider', () => ({
    useConnectProvider: (provider: string) => ({
        providers: [], visibleProviders: [], effectiveProvider: provider,
        currentConfig: { label: provider, fields: [{key:'api_token',label:'API token',type:'password'}] },
        credFields: {}, name: '', setName: vi.fn(), setCredFields: vi.fn(),
        resetForm: vi.fn(), refetch: vi.fn(),
    }),
}));
import { ConnectProviderDialog } from './ConnectProviderDialog';
afterEach(() => {cleanup();vi.clearAllMocks();});
it.each(['cloudflare','vercel','supabase'])('never flashes credential fields before %s OAuth availability resolves', async provider => {
    let resolve!: (value: unknown) => void;
    mocks.status.mockReturnValue(new Promise(done => {resolve = done;}));
    const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={client}><ConnectProviderDialog open provider={provider} onOpenChange={()=>{}} /></QueryClientProvider>);
    expect(screen.getByRole('status')).toHaveTextContent('Checking connection options');
    expect(screen.queryByText('API token')).toBeNull();
    await act(async () => resolve({providers:[{provider,available:true}],connections:[]}));
    expect(await screen.findByRole('button',{name:`Connect to ${provider}`})).toBeVisible();
    expect(screen.queryByText('API token')).toBeNull();
    expect(mocks.status).toHaveBeenCalledTimes(1);
    mocks.connect.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole('button',{name:`Connect to ${provider}`}));
    expect(mocks.connect).toHaveBeenCalledWith(provider,'/frontbase-admin/settings?tab=accounts',undefined);
});
it('returns to the selected reporting connection after renewing access', async()=>{
    mocks.status.mockResolvedValue({providers:[{provider:'cloudflare',available:true}],connections:[]});
    mocks.connect.mockResolvedValue(undefined);
    const client=new QueryClient();
    render(<QueryClientProvider client={client}><ConnectProviderDialog open reporting provider="cloudflare"
        editProvider={{id:'oauth-setup:example',provider:'cloudflare',name:'Example'}} onOpenChange={()=>{}} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button',{name:'Connect to cloudflare'}));
    expect(mocks.connect).toHaveBeenCalledWith('cloudflare','/frontbase-admin/settings?tab=accounts&report=cloudflare&connection=oauth-setup%3Aexample','oauth-setup:example');
});
it('shows a retry instead of silently switching to manual credentials on a status error', async () => {
    mocks.status.mockRejectedValue(Error('offline'));
    render(<QueryClientProvider client={new QueryClient()}><ConnectProviderDialog open provider="cloudflare" onOpenChange={()=>{}} /></QueryClientProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection options could not be loaded');
    expect(screen.queryByText('API token')).toBeNull();
});

it.each([true,false])('keeps the Kaggle token fallback when OAuth availability is %s', async available => {
    mocks.status.mockResolvedValue({providers:[{provider:'kaggle',available}],connections:[]});
    render(<QueryClientProvider client={new QueryClient()}><ConnectProviderDialog open provider="kaggle" onOpenChange={()=>{}} /></QueryClientProvider>);
    await act(async () => {});
    const button = await screen.findByRole('button',{name:/connect to kaggle/i});
    expect(await screen.findByText('API token')).toBeVisible();
    if (available) {
        await screen.findByRole('button',{name:'Connect to kaggle'});
        fireEvent.click(screen.getByRole('button',{name:'Connect to kaggle'}));
        expect(mocks.connect).toHaveBeenCalledWith('kaggle','/frontbase-admin/settings?tab=accounts',undefined);
    } else {
        expect(await screen.findByText(/registered Kaggle organization client/)).toBeVisible();
        expect(button).toBeDisabled();
    }
});
