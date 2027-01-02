import React from 'react';
import {render,fireEvent,screen,cleanup,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {TooltipProvider} from '@/components/ui/tooltip';
import {GoogleReporting} from './GoogleReporting';

const revision='885ba5bd-fcb7-4691-9366-59cb5a166cc3';
const available={ready:true,revision,managed:true,analytics:true,search:true,partial:false,
  accounts:[{id:'123',name:'Reports'}],
  properties:[{id:'456',account:'123',name:'Site'},{id:'789',account:'123',name:'Site'}],
  sites:[{url:'sc-domain:example.org',permission:'siteOwner'},{url:'https://example.org/',permission:'siteUnverifiedUser'}]};
const edit={...available,search:false,sites:[],edit:'analytics'};
const endpoint='/api/visitors/providers/google';
const button=(name:string)=>screen.getByRole('button',{name});
const click=(name:string)=>fireEvent.click(button(name));
const fill=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const rejected=(error:string)=>Response.json({error,detail:'hidden-provider-response'},{status:409});
async function mount(inventory:object={ready:false},status:object={googleManaged:true},result:string|null=null){
  // The shared auth setup substitutes an empty FormData mock. Snapshot the fields before form.reset().
  vi.stubGlobal('FormData',class extends Map<string,string>{
    constructor(form:HTMLFormElement){
      super();
      for(const element of Array.from(form.elements)){
        if((element instanceof HTMLInputElement||element instanceof HTMLSelectElement)&&element.name)
          this.set(element.name,element.value);
      }
    }
  });
  const fetch=vi.fn(async(_path:string,_init:RequestInit)=>Response.json(inventory));
  const refresh=vi.fn(async()=>{});
  vi.stubGlobal('fetch',fetch);
  render(<TooltipProvider><GoogleReporting status={status} busy={false} hint={{result,source:null}} refresh={refresh}/></TooltipProvider>);
  await waitFor(()=>expect(screen.queryByText('Checking Google reporting…')).toBeNull());
  expect(fetch.mock.calls[0][0]).toBe(endpoint+'/inventory');
  const posted=(index=1)=>JSON.parse(fetch.mock.calls[index][1].body as string);
  return {fetch,refresh,posted};
}
const originalProtocol=window.location.protocol;
afterEach(()=>{cleanup();vi.unstubAllGlobals();window.location.protocol=originalProtocol});

it('starts managed authorization with read-only choices and no application credentials',async()=>{
  const {fetch,posted}=await mount();
  expect(screen.queryByLabelText('Client secret')).toBeNull();
  fireEvent.click(screen.getByLabelText('Google Analytics (GA4)'));
  expect((button('Connect Google') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('Search Console'));
  fetch.mockResolvedValueOnce(Response.json({url:'https://accounts.google.com.example.invalid/oauth'}));
  click('Connect Google');
  await screen.findByText(/check Google authorization/);
  expect(fetch.mock.calls[1][0]).toEqual(endpoint+'/start');
  expect(posted()).toEqual({analytics:false,search:true});
  expect(fetch.mock.calls[1][1].method).toBe('POST');
});

it('uses only the registered HTTPS dashboard on another origin without forwarding OAuth results',async()=>{
  const {fetch}=await mount({ready:false},{googleSignInOrigin:'https://reports.example.org'},'denied');
  const link=screen.getByRole('link',{name:/Open Google setup/});
  expect(link.getAttribute('href')).toMatch(/^https:\/\/reports\.example\.org\/(frontbase-admin|admin)\/settings\?tab=accounts&report=google$/);
  expect(link.getAttribute('rel')).toContain('noreferrer');
  expect(screen.queryByLabelText('Google Analytics (GA4)')).toBeNull();
  expect(screen.queryByLabelText('Client secret')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each(['http://unsafe.test','https://user@unsafe.test','https://unsafe.test/?state=abc','javascript:alert(1)'])('refuses invalid dashboard origins %s',async googleSignInOrigin=>{
  await mount({ready:false},{googleSignInOrigin});
  expect(screen.queryByRole('link',{name:/Open Google setup/})).toBeNull();
  expect(screen.queryByRole('button',{name:'Connect Google'})).toBeNull();
});

it('keeps direct client setup under Advanced and clears the secret even on a refused request',async()=>{
  window.location.protocol='https:';
  const {fetch,posted}=await mount({ready:false},{});
  expect(screen.getByText(/Managed Google sign-in is unavailable/)).toBeTruthy();
  expect(screen.queryByLabelText('Client secret')).toBeNull();
  click('Advanced · Use your own Google OAuth client');
  expect(screen.getByText(/Never enter your Gmail password/)).toBeTruthy();
  const secret=screen.getByLabelText('Client secret') as HTMLInputElement;
  expect(secret.type).toBe('password');
  expect(secret.value).toBe('');
  fill('Client ID','sample.apps.googleusercontent.com');
  fill('Client secret','synthetic-value');
  fetch.mockResolvedValueOnce(rejected('denied'));
  click('Connect Google with web client');
  await screen.findByText(/Access denied/);
  expect(posted()).toEqual({analytics:true,search:false,client:'sample.apps.googleusercontent.com',secret:'synthetic-value'});
  expect(secret.value).toBe('');
  expect(document.body.textContent).not.toMatch(/hidden-provider-response|synthetic-value/);
});

it('keeps application credential inputs unavailable on an HTTP installation',async()=>{
  const {fetch}=await mount({ready:false},{});
  expect((button('Advanced · Use your own Google OAuth client') as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/Open this dashboard over HTTPS/)).toBeTruthy();
  expect(screen.queryByLabelText('Client secret')).toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([['denied',/Access denied/],['failed',/could not complete/],['expired',/authorization expired/]] as const)(
  'explains a %s return without automatically replacing a connection',async(result,notice)=>{
    const {fetch}=await mount({ready:false},{googleManaged:true,property:'123'},result);
    expect(screen.getByRole('alert').textContent).toMatch(notice);
    expect(button('Reconnect Google')).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

it('distinguishes same-named properties, excludes unverified sites and verifies the explicit selection',async()=>{
  const {fetch,posted,refresh}=await mount(available,{googleManaged:true},'ready');
  expect((screen.getByText(/https:\/\/example.org\/ · Verify ownership/) as HTMLOptionElement).disabled).toBe(true);
  expect((button('Verify and link reports') as HTMLButtonElement).disabled).toBe(true);
  fill('GA4 property','789');
  fill('Search Console site','sc-domain:example.org');
  fetch.mockResolvedValueOnce(Response.json({connected:true}));
  click('Verify and link reports');
  await screen.findByText(/Reports verified and linked/);
  expect(posted()).toEqual({revision,property:'789',site:'sc-domain:example.org'});
  expect(fetch.mock.calls[1][0]).toBe(endpoint+'/select');
  expect(refresh).toHaveBeenCalledOnce();
});

it('preserves the old link when verification fails and cancels only the pending grant',async()=>{
  const {fetch,refresh}=await mount(available,{property:'111',googleManaged:true});
  vi.stubGlobal('confirm',()=>true);
  fill('GA4 property','456');
  fetch.mockResolvedValueOnce(rejected('denied'));
  click('Verify and link reports');
  await screen.findByText(/Access denied/);
  expect(screen.getByText('Linked GA4 property · 111')).toBeTruthy();
  fetch.mockResolvedValueOnce(Response.json({cancelled:true}));
  click('Cancel setup');
  await screen.findByText(/Setup canceled/);
  expect(fetch.mock.calls[2][0]).toBe(endpoint+'/cancel');
  expect(refresh).not.toHaveBeenCalled();
  expect(button('Reconnect Google')).toBeTruthy();
});

it('requires confirmation before disconnecting and never deletes provider resources',async()=>{
  const {fetch,refresh}=await mount({ready:false},{property:'111'});
  vi.stubGlobal('confirm',()=>false);
  click('Disconnect Google reports');
  expect(fetch).toHaveBeenCalledOnce();
  vi.stubGlobal('confirm',()=>true);
  click('Disconnect Google reports');
  await screen.findByText(/Google reports disconnected/);
  expect(fetch.mock.calls[1][0]).toBe(endpoint);
  expect(fetch.mock.calls[1][1].method).toBe('DELETE');
  expect(refresh).toHaveBeenCalledOnce();
});

it('requests temporary edit permission only for the selected service',async()=>{
  const {fetch,posted}=await mount(available);
  fireEvent.click(screen.getByText('Create a missing resource'));
  fetch.mockResolvedValueOnce(rejected('denied'));
  click('Request Analytics edit access');
  await screen.findByText(/Access denied/);
  expect(posted()).toEqual({analytics:true,search:false,edit:'analytics'});
  expect(screen.queryByText('Create GA4 property')).toBeNull();
});

it('requires confirmation and a fresh revision for property and web stream creation, then requests read-only access',async()=>{
  const {fetch,posted}=await mount(edit);
  expect(screen.queryByText('Verify and link reports')).toBeNull();
  fill('Analytics account','123');
  fill('Property name','Main site');
  fill('Currency code','usd');
  const confirm=vi.fn(()=>false);
  vi.stubGlobal('confirm',confirm);
  click('Create GA4 property');
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('“Main site” in account 123 · UTC · USD'));
  expect(fetch).toHaveBeenCalledOnce();
  confirm.mockReturnValue(true);
  fetch.mockResolvedValueOnce(Response.json({kind:'property',id:'888'}))
    .mockResolvedValueOnce(Response.json({...edit,revision:'next',properties:[{id:'888',account:'123',name:'Main site'}]}));
  click('Create GA4 property');
  await screen.findByText(/GA4 property 888 created/);
  await screen.findByLabelText('Create in Google Analytics');
  expect(posted()).toEqual({revision,confirm:true,resource:{kind:'property',account:'123',name:'Main site',timeZone:'UTC',currency:'USD'}});
  fill('Create in Google Analytics','stream');
  fill('GA4 property','888');
  fill('Stream name','Main web');
  fill('Website URL','https://example.org');
  fetch.mockResolvedValueOnce(Response.json({kind:'stream',id:'789',measurementId:'G-SAMPLE'}));
  click('Create web stream');
  await screen.findByText(/Web stream created.*Tracking is unchanged/);
  await screen.findByLabelText('Create in Google Analytics');
  expect(posted(3)).toEqual({revision:'next',confirm:true,resource:{kind:'stream',property:'888',name:'Main web',url:'https://example.org'}});
  fetch.mockResolvedValueOnce(rejected('denied'));
  click('Continue with read-only access');
  await screen.findByText(/Access denied/);
  expect(posted(5)).toEqual({analytics:true,search:false});
  expect(fetch.mock.calls.map(([p])=>p.slice(endpoint.length))).toEqual(['/inventory','/create','/inventory','/create','/inventory','/start']);
});

it('requires separate ownership verification after adding a Search Console site',async()=>{
  const {fetch,posted}=await mount({...available,analytics:false,edit:'search',sites:[]});
  vi.stubGlobal('confirm',()=>true);
  fill('Search Console site','sc-domain:test.example');
  fetch.mockResolvedValueOnce(Response.json({kind:'site',id:'sc-domain:test.example',verificationRequired:true}));
  click('Add site');
  await screen.findByText(/Site added. Verify ownership/);
  expect(posted()).toEqual({revision,confirm:true,resource:{kind:'site',url:'sc-domain:test.example'}});
  expect(screen.queryByText('Verify and link reports')).toBeNull();
});

it('blocks repeated writes after an uncertain response and disables creation for incomplete discovery',async()=>{
  const {fetch}=await mount({...available,analytics:false,edit:'search',sites:[]});
  vi.stubGlobal('confirm',()=>true);
  fill('Search Console site','sc-domain:test.example');
  fetch.mockRejectedValueOnce(Error('hidden-provider-response'));
  click('Add site');
  await screen.findByText(/Google may have created/);
  expect(screen.queryByText('Add site')).toBeNull();
  expect(document.body.textContent).not.toContain('hidden-provider-response');
  fetch.mockResolvedValueOnce(Response.json({...edit,partial:true}));
  click('Refresh resources');
  await screen.findByText(/incomplete resource list/);
  expect(screen.queryByText('Create GA4 property')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(3);
});
