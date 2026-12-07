import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EdgeAPIKeysForm } from './EdgeAPIKeysForm';

vi.mock('@/hooks/useEdgeInfrastructure', () => ({
    useEdgeAPIKeys: () => ({ data: [
        { id: 'hosted', name: 'Hosted key', scope: 'frontagent', prefix: 'hosted-prefix', is_active: true },
        { id: 'regular', name: 'Regular key', scope: 'user', prefix: 'regular-prefix', is_active: true },
    ] }),
    useEdgeEngines: () => ({ data: [] }),
}));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it.each([
    { purpose: 'edge', scope: 'user', visible: 'Regular key', hidden: 'Hosted key' },
    { purpose: 'frontagent', scope: 'frontagent', visible: 'Hosted key', hidden: 'Regular key' },
] as const)('lists and creates only $purpose keys', async ({ purpose, scope, visible, hidden }) => {
    const request = vi.fn(async (url: string, options?: RequestInit) => {
        if (url === '/api/frontagent/access') {
            return Response.json({ model: 'qwen3.5-0.8b', apiPath: '/api/frontagent/v1', mcpPath: '/api/frontagent/mcp' });
        }
        if (url === '/api/edge-api-keys' && options?.method === 'POST') return Response.json({ key: 'synthetic-key' });
        return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', request);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><EdgeAPIKeysForm withCard purpose={purpose} /></QueryClientProvider>);
    expect(screen.getByText(visible)).toBeVisible();
    expect(screen.queryByText(hidden)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Create Key' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByPlaceholderText('e.g. Production, CI/CD, Development'), { target: { value: 'Test key' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create Key' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/api/edge-api-keys', expect.objectContaining({
        method: 'POST', body: JSON.stringify({ name: 'Test key', scope, edge_engine_id: null }),
    })));
});
