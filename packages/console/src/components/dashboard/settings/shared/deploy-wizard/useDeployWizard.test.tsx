import { act, renderHook, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useDeployWizard } from './useDeployWizard';

const accounts = [
    {id:'cf',provider:'cloudflare',is_active:true},
    {id:'vc',provider:'vercel',is_active:true},
    {id:'k1',provider:'kaggle',is_active:true},
    {id:'k2',provider:'kaggle',is_active:false},
    {id:'llm',provider:'openai',is_active:true},
];
vi.mock('@/hooks/useEdgeInfrastructure', () => ({
    useEdgeProviders:()=>({data:accounts}),useEdgeEngines:()=>({data:[]}),
    useEdgeDatabases:()=>({data:[]}),useEdgeCaches:()=>({data:[]}),useEdgeQueues:()=>({data:[]}),
}));
afterEach(cleanup);
function wizard() {
    const client=new QueryClient();
    return renderHook(useDeployWizard,{wrapper:({children})=><QueryClientProvider client={client}>{children}</QueryClientProvider>}).result;
}
it('routes active GPU accounts to the notebook form and excludes inference-only accounts',()=>{
    const w=wizard();
    act(()=>w.current.selectComputeAndProceed('gpu'));
    expect(w.current.filteredProviders.map(p=>p.id)).toEqual(['k1']);
    act(()=>w.current.goNext());
    expect(w.current.step).toBe('gpu-model');
    expect(w.current.stepNumber()).toBe('Step 3 of 3');
    act(()=>w.current.goBack());
    expect(w.current.step).toBe('provider');
});
it('keeps Workers AI optional on Cloudflare CPU and clears it when switching hosts',()=>{
    const w=wizard();
    act(()=>w.current.selectComputeAndProceed('cpu'));
    expect(w.current.filteredProviders.map(p=>p.id)).toEqual(['cf','vc']);
    act(()=>w.current.goNext());
    expect(w.current.cloudflareCPU).toBe(true);
    expect(w.current.attachWorkersAI).toBe(false);
    act(()=>w.current.setWorkersAI(true));
    act(()=>w.current.goNext());
    expect(w.current.step).toBe('ai-model');
    act(()=>w.current.goBack());
    act(()=>w.current.goBack());
    act(()=>w.current.setSelectedProviderId('vc'));
    expect(w.current.attachWorkersAI).toBe(false);
    expect(w.current.cloudflareCPU).toBe(false);
});
