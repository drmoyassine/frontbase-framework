import React from 'react';
import {TooltipProvider} from '@/components/ui/tooltip';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {MemoryRouter} from 'react-router-dom';
import {QueryClientProvider,QueryClient} from '@tanstack/react-query';
import {accountCards} from './AccountCapabilities';
import {EdgeProvidersSection} from './EdgeProvidersSection';

const state=vi.hoisted(()=>({providers:[] as any[]}));
vi.mock('@/hooks/useEdgeInfrastructure',()=>({useEdgeProviders:()=>({data:state.providers,refetch:vi.fn()}),edgeInfrastructureApi:{}}));
vi.mock('./ConnectProviderDialog',()=>({ConnectProviderDialog:({editProvider,accounts,open}:any)=>editProvider?<span>Editing {editProvider.id}</span>:open?<><button onClick={()=>accounts.open("token")}>Add token</button><button onClick={()=>accounts.open("google")}>Add Google</button></>:null}));
vi.mock('./KaggleDeployments',()=>({KaggleDeployments:()=>null}));
vi.mock('@/modules/dbsync/api',()=>({datasourcesApi:{}}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear()});
const accounts=['aaaaaaaa','bbbbbbbb'].map(id=>({id,name:'Shared',is_active:true,provider:'cloudflare',provider_metadata:{identity_group:'aaaaaaaa',grants:['Workers','Analytics']}}));
async function mount(status:object,options:React.ComponentProps<typeof EdgeProvidersSection>={},rows=accounts){
 state.providers=rows;
 const send=vi.fn(async(_url:string)=>Response.json(status));
 vi.stubGlobal('fetch',send);
 render(<MemoryRouter><TooltipProvider><QueryClientProvider client={new QueryClient()}><EdgeProvidersSection {...options}/></QueryClientProvider></TooltipProvider></MemoryRouter>);
 if(options.google)await screen.findByRole('dialog',{name:'Google Analytics & Search Console'});
 else await waitFor(()=>expect((screen.getAllByRole('button',{name:'Refresh accounts'})[0]! as HTMLButtonElement).disabled).toBe(false));
 return send;
}
function overview(){
 fireEvent.click(screen.getByRole('button',{name:/Open Cloudflare/}));
}
function menu(name:string){
 fireEvent.pointerDown(screen.getByRole('button',{name:'Actions for '+name}),{button:0,ctrlKey:false});
}
describe('Connected Accounts',()=>{
 it('shows a reporting link only on its owner and keeps credentials separate',async()=>{
   const send=await mount({connection:'bbbbbbbb',host:'example.org',worker:'site'});
   expect(screen.getAllByText('Shared')).toHaveLength(1);
   overview();
   expect(screen.getAllByText(/Same Cloudflare account/)).toHaveLength(1);
   expect(screen.getByText('bbbbbbbb · Reporting source')).toBeTruthy();
   menu('bbbbbbbb');
   expect((await screen.findByRole('menuitem',{name:'Remove connection'})).getAttribute('aria-disabled')).toBe('true');
   fireEvent.keyDown(screen.getByRole('menu'),{key:'Escape'});
   menu('aaaaaaaa');
   fireEvent.click(await screen.findByRole('menuitem',{name:'Reconnect account'}));
   expect(screen.getByText('Editing aaaaaaaa')).toBeTruthy();
   expect(screen.queryByText('Analytics connections')).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:/Analytics Linked/}));
   expect(screen.getByText('example.org · site')).toBeTruthy();
   expect(screen.getByText('Disconnect reporting')).toBeTruthy();
   expect(screen.queryByText('Google reporting')).toBeNull();
   expect(send).toHaveBeenCalledTimes(1);
 });
 it('keeps identical labels and manual credentials separate without an identity match',()=>{
   const other={...accounts[0]!,id:'c',provider_metadata:{identity_group:'c',grants:[]}};
   const manual={...other,id:'d',provider_metadata:undefined};
   const cards=accountCards([...accounts,other,manual,{...manual,id:'e'}] as any);
   expect(cards.map(c=>c.members.length)).toEqual([2,1,1,1]);
   expect(accountCards([{...accounts[0],is_active:false},accounts[1]] as any,'aaaaaaaa')[0]?.primary.id).toBe('bbbbbbbb');
 });
 it('shows only source grants and scopes the reporting check to one card',async()=>{
   const send=await mount({host:'example.org',connection:'bbbbbbbb',property:'123'}, {},
     [accounts[0]!,{...accounts[1]!,provider_metadata:{identity_group:'aaaaaaaa',grants:['D1']}}]);
   overview();
   expect(screen.getByRole('link',{name:/Workers · Unverified/})).toBeTruthy();
   expect(screen.getByRole('link',{name:/D1 · Granted/})).toBeTruthy();
   fireEvent.click(screen.getAllByRole('button',{name:'Check reporting access'})[0]!);
   await screen.findByText('Cloudflare · Report access verified');
   expect(send.mock.calls.slice(1).map(([url])=>url)).toEqual(['/api/visitors/providers/read/cloudflare?days=1&verify=1']);
 });
 it('checks dependencies only on demand for the chosen row',async()=>{
   const send=await mount({connection:'bbbbbbbb',host:'example.org'});
   overview();
   send.mockResolvedValueOnce(Response.json({uses:['Infrastructure']}));
   fireEvent.click(screen.getAllByRole('button',{name:'Check usage'})[1]!);
   await screen.findByText('Used by Infrastructure');
   expect(send.mock.calls.map(([url])=>url)).toEqual(['/api/visitors/providers/status','/api/edge-providers/aaaaaaaa/credentials?usage=1']);
 });
 it('allows explicit alternate selection without relinking or saving',async()=>{
   const send=await mount({});
   overview();
   fireEvent.click(screen.getByText('Set up reporting with this connection'));
   expect(document.querySelector('input[name=connection]')?.getAttribute('value')).toBe('bbbbbbbb');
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
   fireEvent.click(screen.getByText('Add account'));
   fireEvent.click(screen.getByText('Add token'));
   expect(screen.getByLabelText('Analytics token')).toBeTruthy();
   fireEvent.click(screen.getByText('Add account'));
   fireEvent.click(screen.getByText('Add Google'));
   expect(screen.queryByLabelText('Analytics token')).toBeNull();
   await screen.findByText(/Managed Google sign-in is unavailable/);
   expect(screen.getByRole('dialog',{name:'Google Analytics & Search Console'})).toBeTruthy();
   expect(screen.queryByText('Connect Google Sheets')).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:'Close'}));
   expect(screen.queryByRole('dialog')).toBeNull();
   expect(screen.getByRole('button',{name:'Add account'})).toBeTruthy();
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

it('filters saved identities by capability and name and opens the reporting owner from its badge',async()=>{
 const send=await mount({connection:'bbbbbbbb',host:'example.org'}, {},[...accounts,{id:'k',name:'Model lab',is_active:true,provider:'kaggle'}] as any);
 expect(screen.getByRole('button',{name:'All 2'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'GPU 1'}));
 expect(screen.queryByText('Shared')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'All 2'}));
 fireEvent.change(screen.getByLabelText('Search accounts'),{target:{value:'shared'}});
 expect(screen.queryByText('Model lab')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Analytics'}));
 expect(screen.getByText('Disconnect reporting')).toBeTruthy();
 expect(send).toHaveBeenCalledTimes(1);
});
