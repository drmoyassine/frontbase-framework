import React from 'react';
import {TooltipProvider} from '@/components/ui/tooltip';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {MemoryRouter} from 'react-router-dom';
import {QueryClientProvider,QueryClient} from '@tanstack/react-query';
import {EdgeProvidersSection} from './EdgeProvidersSection';

const state=vi.hoisted(()=>({providers:[] as any[]}));
vi.mock('@/hooks/useEdgeInfrastructure',()=>({useEdgeProviders:()=>({data:state.providers,refetch:vi.fn()}),edgeInfrastructureApi:{}}));
vi.mock('./ConnectProviderDialog',()=>({ConnectProviderDialog:()=>null}));
vi.mock('./KaggleDeployments',()=>({KaggleDeployments:()=>null}));
vi.mock('@/modules/dbsync/api',()=>({datasourcesApi:{}}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear()});
const accounts=['aaaaaaaa','bbbbbbbb'].map(id=>({id,name:'Shared',is_active:true,provider:'cloudflare',provider_metadata:{identity_group:'aaaaaaaa',grants:['Workers','Analytics']}}));
async function mount(status:object,options:React.ComponentProps<typeof EdgeProvidersSection>={},rows=accounts){
 state.providers=rows;
 const send=vi.fn(async(_url:string)=>Response.json(status));
 vi.stubGlobal('fetch',send);
 render(<MemoryRouter><TooltipProvider><QueryClientProvider client={new QueryClient()}><EdgeProvidersSection {...options}/></QueryClientProvider></TooltipProvider></MemoryRouter>);
 await waitFor(()=>expect((screen.getAllByRole('button',{name:'Refresh accounts'})[0]! as HTMLButtonElement).disabled).toBe(false));
 return send;
}
describe('Connected Accounts',()=>{
 it('shows a reporting link only on its owner and keeps credentials separate',async()=>{
   const send=await mount({connection:'bbbbbbbb',host:'example.org',worker:'site'});
   expect(screen.getAllByText(/Same Cloudflare account/)).toHaveLength(2);
   expect(screen.queryByText('Analytics connections')).toBeNull();
   fireEvent.click(screen.getByText('View reporting source'));
   expect(screen.getByText('example.org · site')).toBeTruthy();
   expect(screen.getByText('Disconnect reporting')).toBeTruthy();
   expect(screen.queryByText('Google reporting')).toBeNull();
   expect(send).toHaveBeenCalledTimes(1);
 });
 it('pins the account on OAuth return and only reads status', async()=>{
   const send=await mount({}, {target:'bbbbbbbb'});
   expect(document.querySelector('input[name=connection]')?.getAttribute('value')).toBe('bbbbbbbb');
   expect(send).toHaveBeenCalledTimes(1);
   expect(screen.queryByText('Analytics token')).toBeNull();
 });
 it('retains report-only setup independently of Google',async()=>{
   const send=await mount({}, {},[]);
   fireEvent.click(screen.getByRole('button',{name:/Analytics Not linked/}));
   fireEvent.click(screen.getByText('Read-only token'));
   expect(screen.getByLabelText('Analytics token')).toBeTruthy();
   fireEvent.click(screen.getByRole('button',{name:/Analytics & Search Console/}));
   expect(screen.queryByLabelText('Analytics token')).toBeNull();
   await screen.findByText(/Managed Google sign-in is unavailable/);
   expect(send.mock.calls.map(([url])=>url)).toEqual(['/api/visitors/providers/status','/api/visitors/providers/google/inventory']);
 });
 it('opens Google reporting from a search link without starting authorization or Sheets',async()=>{
   const send=await mount({googleManaged:true},{google:{source:'search',result:null}});
   await screen.findByRole('button',{name:'Connect Google'});
   expect((screen.getByLabelText('Search Console') as HTMLInputElement).checked).toBe(true);
   expect((screen.getByLabelText('Google Analytics (GA4)') as HTMLInputElement).checked).toBe(false);
   expect(screen.queryByText('Get connect code')).toBeNull();
   expect(send).toHaveBeenCalledTimes(2);
 });
 it('never picks a different credential on a stale return', async()=>{
   await mount({}, {target:'removed'});
   expect(screen.getByRole('alert').textContent).toContain('unavailable');
   expect(document.querySelector('input[name=connection]')).toBeNull();
 });
 it('consumes setup consent only once', async()=>{
   sessionStorage.setItem('fb-cloudflare-setup',JSON.stringify({host:'example.org',until:Date.now()+30000}));
   const send=await mount({}, {setup:true});
   fireEvent.click(screen.getAllByRole('button',{name:'Refresh accounts'})[0]!);
   await waitFor(()=>expect(send).toHaveBeenCalledTimes(3));
   expect(send.mock.calls.filter(row=>String(row[0]).endsWith('/setup'))).toHaveLength(1);
 });
});
