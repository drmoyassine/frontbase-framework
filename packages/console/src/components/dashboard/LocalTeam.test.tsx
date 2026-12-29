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
function mount(){
  const api=vi.fn(async(path:string,options:RequestInit)=>Response.json(
    path==='/api/team'?directory:{code:'private-invitation',expiresAt:'2030-01-01'}));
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
  const api=vi.fn(async()=>Response.json({success:true}));
  vi.stubGlobal('fetch',api);
  render(<React.StrictMode><ActivateTeam/></React.StrictMode>);
  expect(clean).toHaveBeenCalledWith(window.history.state,'',window.location.pathname);
  expect(location.hash).toBe('');
  change('Email address','test@example.test');
  change('New password','disposable-secret');
  change('Confirm password','other-secret');
  fireEvent.click(screen.getByText('Activate account'));
  expect(api).not.toHaveBeenCalled();
  change('Confirm password','disposable-secret');
  fireEvent.click(screen.getByText('Activate account'));
  await screen.findByText('Account activated');
  expect(screen.getByText('Sign in').getAttribute('href')).toBe('/frontbase-admin/login');
  expect(api).toHaveBeenCalledWith('/api/team/activate',expect.objectContaining({
    method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    body:JSON.stringify({email:'test@example.test',code:'single-use',password:'disposable-secret'}),
  }));
});
