import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { browserModels } from '@frontbase/agent/browser-models';
import { AiCompute } from './AiCompute';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
function open(selection:unknown){
    const fetcher=vi.fn(async()=>Response.json({sources:[{name:'Docker model',id:'host',hosted:true,model:'qwen3.5-0.8b',
        account:'PRIVATE_ACCOUNT',provider:'binding',kind:'CPU'}],selection}));
    vi.stubGlobal('fetch',fetcher);
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>
        <AiCompute/>
    </QueryClientProvider></MemoryRouter>);
    return fetcher;
}
it('lists existing sources without inspecting keys, downloading models or sending a turn',async()=>{
    const fetcher=open({source:'host',model:'qwen3.5-0.8b'});
    expect(await screen.findByText('Docker model')).toBeVisible();
    for(const profile of browserModels)expect(screen.getByText(profile.label)).toBeVisible();
    expect(screen.queryByText(/PRIVATE_ACCOUNT/)).toBeNull();
    expect(screen.getByText('Workspace choice').closest('li')).toHaveTextContent('qwen3.5-0.8b');
    expect(screen.getByRole('link',{name:'Connected Accounts'})).toHaveAttribute('href','/settings?tab=accounts');
    expect(fetcher).toHaveBeenCalledTimes(1);
});
it('does not silently switch to this browser on revocation',async()=>{
    open({source:'gone',model:'previous'});
    expect(await screen.findByText(/saved source is unavailable/)).toBeVisible();
    expect(screen.queryByText('Workspace choice')).toBeNull();
});
