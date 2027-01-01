import React from 'react';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {render,screen,cleanup} from '@testing-library/react';
import {MemoryRouter,Routes,Route,useLocation} from 'react-router-dom';
import {SettingsPanel} from './SettingsPanel';
vi.mock('./settings/shared/LanguagesSettings',()=>({LanguagesSettings:()=> <p>Languages section</p>}));
vi.mock('./settings/shared/TranslationStorageForm',()=>({TranslationStorageForm:()=>null}));
vi.mock('./settings/shared/TranslationGenerationForm',()=>({TranslationGenerationForm:()=>null}));
vi.mock('./settings/shared/TranslationBatchForm',()=>({TranslationBatchForm:()=>null}));
vi.mock('./settings/shared/PrivacySettingsForm',()=>({PrivacySettingsForm:()=>null}));
vi.mock('./settings/shared/SiteSettingsForm',()=>({SiteSettingsForm:()=>null}));
vi.mock('./settings/shared/AdminInviteForm',()=>({AdminInviteForm:()=>null}));
vi.mock('./settings/shared/EdgeAPIKeysForm',()=>({EdgeAPIKeysForm:({ purpose }: { purpose?: string })=>
 <p>{purpose === 'frontagent' ? 'FrontAgent key manager' : 'Edge key manager'}</p>}));
vi.mock('@/components/agent/FrontAgentSettings',()=>({FrontAgentSettings:()=> <p>FrontAgent workspace settings</p>}));
vi.mock('./settings/shared/EdgeProvidersSection',()=>({EdgeProvidersSection:()=>null}));
vi.mock('./settings/shared/SecuritySettingsForm',()=>({SecuritySettingsForm:()=>null}));
vi.mock('./settings/shared/PlanUsageSection',()=>({PlanUsageSection:()=>null}));
vi.mock('./settings/shared/TenantTeamPanel',()=>({TenantTeamPanel:()=>null}));
afterEach(cleanup);
function Destination(){const location=useLocation();return <p>{location.pathname+location.search}</p>;}
describe('retired template settings route',()=>{
 it.each(['team','privacy'])('redirects %s into Visitors & Users and preserves link parameters',async tab=>{
  render(<MemoryRouter basename="/frontbase-admin" initialEntries={['/frontbase-admin/settings?tab='+tab+'&from=legacy']}><Routes><Route path="/settings" element={<SettingsPanel/>}/><Route path="/users" element={<Destination/>}/></Routes></MemoryRouter>);
  expect(await screen.findByText('/users?tab='+tab+'&from=legacy')).toBeInTheDocument();
 });
 it('redirects once within the admin router basename',async()=>{
  render(<MemoryRouter basename="/frontbase-admin" initialEntries={['/frontbase-admin/settings?tab=template']}><Routes><Route path="/settings" element={<SettingsPanel/>}/><Route path="/data-studio/saved-views" element={<Destination/>}/></Routes></MemoryRouter>);
  expect(await screen.findByText('/data-studio/saved-views')).toBeInTheDocument();
 });
 it('redirects the old translations link under General preserving other parameters',async()=>{
  render(<MemoryRouter basename="/frontbase-admin" initialEntries={['/frontbase-admin/settings?tab=translations&from=legacy']}><Routes><Route path="/settings" element={<><SettingsPanel/><Destination/></>}/></Routes></MemoryRouter>);
  expect(await screen.findByText('/settings?tab=general&from=legacy&section=translations')).toBeInTheDocument();expect(screen.queryByRole('tab',{name:'Translations'})).toBeNull();expect(screen.getByText('Languages section')).toBeInTheDocument();
 });
 it('does not offer a Template tab in normal settings',()=>{
  render(<MemoryRouter><SettingsPanel/></MemoryRouter>);
  expect(screen.queryByRole('tab',{name:'Template settings'})).toBeNull();
  expect(screen.getByRole('tab',{name:'General'})).toBeInTheDocument();
 });
});

describe('FrontAgent settings links', () => {
 it.each([['keys','/ai-agents?from=legacy&view=keys'],['frontagent','/ai-agents?from=legacy&panel=settings']])('routes %s to AI Agents',async (tab,expected)=>{
  render(<MemoryRouter basename="/frontbase-admin" initialEntries={['/frontbase-admin/settings?tab='+tab+'&from=legacy']}><Routes><Route path="/settings" element={<SettingsPanel/>}/><Route path="/ai-agents" element={<Destination/>}/></Routes></MemoryRouter>);
  expect(await screen.findByText(expected)).toBeInTheDocument();
  expect(screen.queryByText('Edge key manager')).toBeNull();
 });
 it('opens the regular key manager in a separate tab', () => {
  render(<MemoryRouter initialEntries={['/settings?tab=edge-keys']}><SettingsPanel/></MemoryRouter>);
  expect(screen.getByText('Edge key manager')).toBeInTheDocument();
  expect(screen.queryByRole('tab',{name:'Team'})).toBeNull();
  expect(screen.queryByText('FrontAgent key manager')).toBeNull();
 });
});
