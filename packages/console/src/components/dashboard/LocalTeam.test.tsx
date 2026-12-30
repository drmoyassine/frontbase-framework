import React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {TooltipProvider} from '@/components/ui/tooltip';
import {LocalTeam} from './LocalTeam';
import ActivateTeam from '@/pages/auth/ActivateTeam';

const user=vi.hoisted(()=>({id:'owner',tenant_slug:'demo',role:'master'}));
vi.mock('@/stores/auth',()=>({useAuthStore:(selector:any)=>selector({user})}));
const directory={members:[
  {email:'owner@example.test',id:'owner',role:'master_admin',managed:false},
  {email:'viewer@example.test',id:'other',role:'team_viewer',managed:true},
],pending:[{id:'wait',email:'invited@example.test',expiresAt:'2030-01-01',method:'link',role:'team_editor'}]};
function mount(options:object={},result:object={code:'private-invitation',expiresAt:'2030-01-01'}){
  const api=vi.fn(async(path:string,_request:RequestInit)=>Response.json(
    path==='/api/team'?{...directory,...options}:result));
  vi.stubGlobal('fetch',api);
  render(<TooltipProvider><LocalTeam/></TooltipProvider>);
  return api;
}
const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();user.role='master';window.history.replaceState(null,'','/');});

it('does not request team data for non-owners',()=>{
  user.role='admin';
  const api=mount();
  expect(screen.getByText(/Only the workspace owner/)).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
});

it('defaults to a viewer and displays a secret only until the dialog closes',async()=>{
  const api=mount();
  fireEvent.click(await screen.findByText('Add member'));
  change('Email address','test@example.test');
  fireEvent.click(screen.getByText('Create link'));
  const link=await screen.findByRole('textbox',{name:'Private link'}) as HTMLInputElement;
  expect(link.value).toBe(location.origin+'/frontbase-admin/activate-team#private-invitation');
  expect(api.mock.calls[1][0]).toBe('/api/team/invite');
  expect(JSON.parse(String(api.mock.calls[1][1].body))).toEqual({role:'team_viewer',method:'link',email:'test@example.test'});
  fireEvent.click(screen.getByText('Done'));
  expect(screen.queryByLabelText('Private link')).toBeNull();
});

it('separates manual codes from URLs and enforces the custom permission hierarchy',async()=>{
  const api=mount();
  fireEvent.click(await screen.findByText('Add member'));
  change('Email address','test@example.test');
  change('Role','custom');
  fireEvent.click(screen.getByLabelText('Publish content'));
  expect((screen.getByLabelText('Edit drafts') as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByLabelText('View pages'));
  expect((screen.getByLabelText('Publish content') as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByLabelText('Read analytics'));
  fireEvent.click(screen.getByLabelText('Manual activation code'));
  fireEvent.click(screen.getByText('Generate code'));
  const code=await screen.findByLabelText('Activation code') as HTMLInputElement;
  expect(code.value).toBe('private-invitation');
  expect((screen.getByLabelText('Activation page') as HTMLInputElement).value).toBe(location.origin+'/frontbase-admin/activate-team');
  expect(JSON.parse(String(api.mock.calls[1][1].body))).toEqual({role:'team_custom_a',method:'code',email:'test@example.test'});
});

const publicUrl='https://public.example.test/frontbase-admin/activate-team';
it('uses the configured public domain for both methods, including the private fragment only on links',async()=>{
  const api=mount({activationUrl:publicUrl});
  fireEvent.click(await screen.findByText('Add member'));
  expect((screen.getByLabelText('Email invitation') as HTMLInputElement).disabled).toBe(true);
  change('Email address','link@example.test');
  fireEvent.click(screen.getByText('Create link'));
  expect((await screen.findByRole('textbox',{name:'Private link'}) as HTMLInputElement).value).toBe(publicUrl+'#private-invitation');
  fireEvent.click(screen.getByText('Done'));
  fireEvent.click(screen.getByText('Add member'));
  change('Email address','code@example.test');
  fireEvent.click(screen.getByLabelText('Manual activation code'));
  fireEvent.click(screen.getByText('Generate code'));
  expect((await screen.findByLabelText('Activation page') as HTMLInputElement).value).toBe(publicUrl);
  expect(api.mock.calls.every(([path])=>!path.includes('private-invitation'))).toBe(true);
});

it('uses the activation address confirmed at creation if the domain has changed',async()=>{
  mount({activationUrl:publicUrl},{code:'once',expiresAt:'2030-01-01',activationUrl:'https://new.example.test/frontbase-admin/activate-team'});
  fireEvent.click(await screen.findByText('Add member'));
  change('Email address','member@example.test');
  fireEvent.click(screen.getByText('Create link'));
  expect((await screen.findByRole('textbox',{name:'Private link'}) as HTMLInputElement).value)
    .toBe('https://new.example.test/frontbase-admin/activate-team#once');
});

it.each(['http://public.example.test/frontbase-admin/activate-team',publicUrl+'?token=x',publicUrl+'#secret','javascript:void(0)'])('refuses an invalid explicit public address %s',async activationUrl=>{
  const api=mount({activationUrl});
  fireEvent.click(await screen.findByText('Add member'));
  change('Email address','link@example.test');
  expect((screen.getByText('Create link') as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('activation address');
  expect(api).toHaveBeenCalledTimes(1);
});

it.each(['disabled','unconfigured','invalid','restricted'])('keeps private invitation options when mail is %s',async state=>{
  const api=mount({activationUrl:publicUrl,mail:{provider:'cloudflare',state}});
  fireEvent.click(await screen.findByText('Invitation settings'));
  fireEvent.click(screen.getByText('How to configure email on the host'));
  expect(screen.getByText('FRONTBASE_MAIL_PROVIDER')).toBeTruthy();
  fireEvent.click(screen.getByText('Add member'));
  expect((screen.getByLabelText('Email invitation') as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByLabelText('Private link') as HTMLInputElement).checked).toBe(true);
  expect(api).toHaveBeenCalledTimes(1);
});

it('sends email only on explicit request and reports provider acceptance separately from delivery',async()=>{
  const api=mount({activationUrl:publicUrl,mail:{provider:'mailgun',state:'ready'}},{sent:true,expiresAt:'2030-01-01'});
  fireEvent.click(await screen.findByText('Add member'));
  change('Email address','link@example.test');
  expect((screen.getByLabelText('Email invitation') as HTMLInputElement).checked).toBe(true);
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Send invitation'));
  await screen.findByText('Invitation accepted by provider');
  expect(screen.getByText(/has not been confirmed/)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(JSON.parse(String(api.mock.calls[1][1].body))).toEqual({role:'team_viewer',method:'email',email:'link@example.test'});
});

it('offers private sharing after a failed provider request without sending again',async()=>{
  const api=mount({activationUrl:publicUrl,mail:{provider:'resend',state:'ready'}});
  fireEvent.click(await screen.findByText('Add member'));
  change('Email address','link@example.test');
  fireEvent.click(screen.getByLabelText('Email invitation'));
  api.mockResolvedValueOnce(Response.json({detail:'Email unavailable.'},{status:503}));
  fireEvent.click(screen.getByText('Send invitation'));
  expect((await screen.findByRole('alert')).textContent).toContain('Email unavailable');
  fireEvent.click(screen.getByLabelText('Private link'));
  expect(screen.getByText('Create link')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(api.mock.calls.filter(([path])=>path==='/api/team/invite')).toHaveLength(1);
});

it('requires confirmation for removal and protects owner controls',async()=>{
  const api=mount();
  const button=await screen.findByLabelText('Manage viewer@example.test');
  expect(screen.queryByLabelText('Manage owner@example.test')).toBeNull();
  fireEvent.click(button);
  vi.stubGlobal('confirm',()=>false);
  fireEvent.click(screen.getByText('Remove'));
  expect(api).toHaveBeenCalledTimes(1);
  vi.stubGlobal('confirm',()=>true);
  fireEvent.click(screen.getByText('Remove'));
  await waitFor(()=>expect(screen.queryByText('Remove')).toBeNull());
  expect(api.mock.calls[1][0]).toBe('/api/team/member');
  expect(JSON.parse(String(api.mock.calls[1][1].body))).toEqual({id:'other',role:null});
  fireEvent.click(screen.getByText('Revoke'));
  await waitFor(()=>expect(api.mock.calls[3][0]).toBe('/api/team/revoke'));
  expect(JSON.parse(String(api.mock.calls[3][1].body))).toEqual({id:'wait'});
});

it('removes the activation fragment and submits only matching credentials',async()=>{
  // The shared auth test setup stubs location and FormData.
  window.location.hash='#single-use';
  const clean=vi.spyOn(window.history,'replaceState').mockImplementation(()=>{window.location.hash='';});
  vi.stubGlobal('FormData',class {
    constructor(private form:HTMLFormElement){}
    get(name:string){return (this.form.elements.namedItem(name) as HTMLInputElement).value;}
  });
  const api=vi.fn(async(path:string)=>Response.json(path==='/api/team/invitation'?{email:'test@example.test',expiresAt:new Date(Date.now()+60000).toISOString()}:{success:true}));
  vi.stubGlobal('fetch',api);
  render(<React.StrictMode><ActivateTeam/></React.StrictMode>);
  expect(clean).toHaveBeenCalledWith(window.history.state,'',window.location.pathname);
  expect(location.hash).toBe('');
  expect((await screen.findByLabelText('Email address') as HTMLInputElement).value).toBe('test@example.test');
  expect(screen.queryByLabelText('Activation code')).toBeNull();
  change('New password','disposable-secret');
  change('Confirm password','other-secret');
  fireEvent.click(screen.getByText('Activate account'));
  expect(api.mock.calls.some(([p])=>p==='/api/team/activate')).toBe(false);
  change('Confirm password','disposable-secret');
  fireEvent.click(screen.getByText('Activate account'));
  await screen.findByText('Account activated');
  expect(screen.getByText('Sign in').getAttribute('href')).toBe('/frontbase-admin/login');
  expect(api).toHaveBeenCalledWith('/api/team/activate',expect.objectContaining({
    method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    body:JSON.stringify({email:'test@example.test',code:'single-use',password:'disposable-secret'}),
  }));
});

it('keeps manual entry behind a choice when no private link is present',()=>{
  window.location.hash='';
  render(<ActivateTeam/>);
  expect(screen.queryByLabelText('Activation code')).toBeNull();
  fireEvent.click(screen.getByText('Have an activation code?'));
  expect(screen.getByLabelText('Activation code')).toBeTruthy();
});
it('explains expired links without showing the password form',async()=>{
  window.location.hash='#expired';
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({},{status:410})));
  render(<ActivateTeam/>);
  expect((await screen.findByRole('alert')).textContent).toContain('expired');
  expect(screen.queryByLabelText('New password')).toBeNull();
});
it('requests an explicit replacement of the same invitation',async()=>{
  vi.stubGlobal('confirm',()=>true);
  const api=mount({activationUrl:publicUrl});
  fireEvent.click(await screen.findByText('Regenerate private link'));
  expect((await screen.findByRole('textbox',{name:'Private link'}) as HTMLInputElement).value).toBe(publicUrl+'#private-invitation');
  expect(JSON.parse(String(api.mock.calls[1][1].body))).toEqual({email:'invited@example.test',role:'team_editor',method:'link',replaceId:'wait'});
});
