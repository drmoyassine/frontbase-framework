import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { EdgeEnginesSection } from './EdgeEnginesSection';

vi.mock('@/hooks/useEdgeInfrastructure', async original => ({
    ...await original<typeof import('@/hooks/useEdgeInfrastructure')>(),
    useEdgeEngines: () => ({data: []}),
    useEdgeProviders: () => ({data: [{id:'test-account',provider:'kaggle',name:'My Kaggle',is_active:true}]}),
}));
vi.mock('./DeployEngineWizard', () => ({DeployEngineWizard: () => null}));
vi.mock('./ImportEngineMenu', () => ({ImportEngineMenu: () => null}));
afterEach(() => {cleanup(); vi.unstubAllGlobals();});
it('lists a stopped GPU-only deployment, filters on its filename, and opens its session controls', async () => {
    const fetcher=vi.fn(async (url: string) => {
        if(!url.endsWith('/api/edge-kaggle/test-account/deployments')) throw Error('Unexpected request');
        return Response.json([{id:'example',base_url:'https://frontbase.test/api/kaggle-inference/acme/example/v1',generation:'first',status:'stopped',file:'Qwen3-1.7B-Q8_0.gguf',
            model:'qwen-lm/qwen-3/gguf/1.7b/1',notebook:'https://www.kaggle.com/code/example/test'}]);
    });
    vi.stubGlobal('fetch',fetcher);
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><EdgeEnginesSection /></QueryClientProvider>);
    expect(await screen.findByText('Qwen3-1.7B-Q8_0')).toBeVisible();
    expect(screen.getByText('stopped')).toBeVisible();
    const search=screen.getByLabelText('Search engines and GPU deployments');
    fireEvent.change(search,{target:{value:'missing'}});
    expect(screen.getByText('No engines match your filters.')).toBeVisible();
    fireEvent.change(search,{target:{value:'q8_0'}});
    fireEvent.click(screen.getByRole('button',{name:'Inspect endpoint for Qwen3-1.7B-Q8_0'}));
    expect(screen.getByTitle('Test inference')).toBeDisabled();
    expect(screen.getByText(/curl -X POST/)).toHaveTextContent('https://frontbase.test/api/kaggle-inference/acme/example/v1/chat/completions');
    expect(screen.queryByText('/api/agents/v1/responses')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Close'}));
    fireEvent.click(screen.getByRole('button',{name:'Manage'}));
    expect(await screen.findByRole('button',{name:'Start notebook again'})).toBeVisible();
    expect(fetcher).toHaveBeenCalledTimes(1);
});
