import React from 'react';
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {it,expect,vi,afterEach} from 'vitest';
import {MemoryRouter} from 'react-router-dom';
import {TooltipProvider} from '@/components/ui/tooltip';
import {EdgeProvidersSection} from './EdgeProvidersSection';
import {ConnectProviderDialog} from './ConnectProviderDialog';
import {savedTiles} from './accountCatalog';

vi.mock('@/hooks/useEdgeInfrastructure',()=>({useEdgeProviders:()=>({data:[]}),edgeInfrastructureApi:{}}));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
const saved=savedTiles(['a','b'].map(id=>({id,provider:'cloudflare',name:'Business',is_active:true,
    provider_metadata:{grants:['Workers','D1','Workers KV']}})) as any,{connection:'b',host:'example.org'});
function mount(allowedProviders?:string[]){
    const open=vi.fn(),sheets=vi.fn(),send=vi.fn();
    vi.stubGlobal('fetch',send);
    const client=new QueryClient();
    render(<QueryClientProvider client={client}>
        <ConnectProviderDialog accounts={{open,sheets,saved}} open allowedProviders={allowedProviders} onOpenChange={()=>{}}/>
    </QueryClientProvider>);
    return {open,sheets,send};
}
function search(value:string){fireEvent.change(screen.getByLabelText('Search providers'),{target:{value}})}
function filter(value:string){fireEvent.change(screen.getByLabelText('Filter by capability'),{target:{value}})}
it('finds service aliases and reuses an exact account without starting authorization',()=>{
    const {open,send}=mount();
    search('d1');
    expect(saved.map(t=>t.caps)).toEqual([['cpu','database','cache'],['cpu','database','cache','analytics']]);
    expect(screen.getByText('Add another')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/Business · b Use/}));
    expect(open).toHaveBeenCalledWith('b');
    expect(send).not.toHaveBeenCalled();
});
it('combines search and capability, clears empty results and allows separate reporting and Sheets paths',()=>{
    const {open,sheets,send}=mount();
    filter('gpu');search('ga4');
    fireEvent.click(screen.getByText('Clear filters'));
    search('Google');filter('analytics');
    expect(screen.queryByText('Google Sheets')).toBeNull();
    expect(screen.getByAltText('Google').getAttribute('src')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/Google Analytics/}));
    expect(open).toHaveBeenCalledWith('google');
    filter('database');
    fireEvent.click(screen.getByText('Google Sheets'));
    expect(sheets).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
});
it('moves from the Analytics picker to one Google dialog on an alias, without starting a grant',async()=>{
    const send=vi.fn(async(url:string)=>Response.json(url.endsWith('/status')?
        {googleSignInOrigin:'https://dashboard.example.test'}:{ready:false}));
    vi.stubGlobal('fetch',send);
    render(<MemoryRouter><TooltipProvider><QueryClientProvider client={new QueryClient()}>
        <EdgeProvidersSection/>
    </QueryClientProvider></TooltipProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button',{name:'Add account'}));
    filter('analytics');
    fireEvent.click(screen.getByRole('button',{name:/Google Analytics/}));
    await screen.findByRole('link',{name:/Open Google setup/});
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByText('Connect Google Sheets')).toBeNull();
    expect(screen.queryByRole('button',{name:'Connect Google'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Close'}));
    expect(screen.getByRole('button',{name:'Add account'})).toBeTruthy();
    expect(send.mock.calls.map(([url])=>url)).toEqual(['/api/visitors/providers/status','/api/visitors/providers/google/inventory']);
});
it('scopes choices, resets credentials when changing provider and never defaults to Cloudflare',()=>{
    const {send}=mount(['openai','anthropic']);
    expect(screen.queryByText('Cloudflare')).toBeNull();
    expect(screen.queryByText('Google')).toBeNull();
    fireEvent.click(screen.getByText('OpenAI'));
    const key=document.querySelector('input[type=password]')!;
    fireEvent.change(key,{target:{value:'fixture'}});
    fireEvent.click(screen.getByText(/Change provider/));
    fireEvent.click(screen.getByText('OpenAI'));
    expect((document.querySelector('input[type=password]') as HTMLInputElement).value).toBe('');
    expect(send).not.toHaveBeenCalled();
});
it('does not fall through to unauthorized forms for an empty allowlist',()=>{
    const {send}=mount([]);
    expect(screen.getByText(/No matching providers/)).toBeTruthy();
    expect(screen.queryByText('Connect')).toBeNull();
    expect(send).not.toHaveBeenCalled();
});
