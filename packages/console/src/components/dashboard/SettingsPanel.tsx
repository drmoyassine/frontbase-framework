/**
 * SettingsPanel
 * 
 * Team and privacy links now open Visitors & Users.
 * Edge Infrastructure tabs have been moved to /edge (EdgeInfrastructurePanel).
 * 
 * Supports deep linking via URL search params:
 *   /settings?tab=general
 *   /settings?tab=team
 *   /settings?tab=privacy
 */

import {ReportingConnections} from './TrafficIntelligence';
import React from 'react';
import { FrontbaseId } from './settings/shared/FrontbaseId';
import { WorkspaceProjects } from './settings/shared/WorkspaceProjects';
import { useAuthStore } from '@/stores/auth';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LanguagesSettings } from './settings/shared/LanguagesSettings';

import { SiteSettingsForm } from './settings/shared/SiteSettingsForm';
import { BookingSiteAppearance } from './settings/shared/BookingSiteAppearance';
import { EdgeAPIKeysForm } from './settings/shared/EdgeAPIKeysForm';
import { EdgeProvidersSection } from './settings/shared/EdgeProvidersSection';
import { SecuritySettingsForm } from './settings/shared/SecuritySettingsForm';
import { PlanUsageSection } from './settings/shared/PlanUsageSection';
import { isCloud } from '@/lib/edition';

const CLOUD = isCloud();
const VALID_TABS: string[] = CLOUD
  ? ['general', 'workspace', 'plan', 'edge-keys', 'frontbase-id', 'accounts', 'security']
  : ['general', 'edge-keys', 'frontbase-id', 'accounts', 'security'];
type SettingsTab = string;

export const SettingsPanel: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  // This return hint selects a saved row only. It cannot link reports or consume setup consent.
  const [analyticsTarget,chooseAnalytics]=React.useState<{id:string}|undefined>(()=>
    searchParams.get('report')==='cloudflare'?{id:searchParams.get('connection')||''}:undefined);
  const master=useAuthStore(s=>s.user?.is_master);
  const rawTab = searchParams.get('tab');
  const activeTab: SettingsTab = rawTab && VALID_TABS.includes(rawTab)
    ? rawTab
    : 'general';

  const handleTabChange = (value: string) => {
    setSearchParams({ tab: value }, { replace: true });
  };

  if (rawTab === 'translations') { const next = new URLSearchParams(searchParams); next.set('tab','general'); next.set('section','translations'); return <Navigate replace to={'/settings?'+next.toString()} />; }
  if (rawTab === 'privacy' || rawTab === 'team') return <Navigate replace to={'/users?'+searchParams.toString()} />;
  if (rawTab === 'template') return <Navigate replace to="/data-studio/saved-views" />;
  if (rawTab === 'keys' || rawTab === 'frontagent') {
    const next = new URLSearchParams(searchParams);
    next.delete('tab');
    if (rawTab === 'keys') next.set('view', 'keys');
    else next.set('panel', 'settings');
    return <Navigate replace to={{ pathname: '/ai-agents', search: next.toString() }} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground">
          Configure your project settings and integrations
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="general">General</TabsTrigger>
          {CLOUD && !master && <TabsTrigger value="workspace">Workspace & Projects</TabsTrigger>}
          {CLOUD && <TabsTrigger value="plan">Plan & Usage</TabsTrigger>}
          <TabsTrigger value="edge-keys">Edge API Keys</TabsTrigger>
          <TabsTrigger value="frontbase-id">Frontbase ID</TabsTrigger>
          <TabsTrigger value="accounts">Connected Accounts</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
        </TabsList>

        {/* General Tab */}
        <TabsContent value="general" className="space-y-6 mt-6">
          <SiteSettingsForm />
          <BookingSiteAppearance />
          <LanguagesSettings />
        </TabsContent>

        {CLOUD && !master && <TabsContent value="workspace"><WorkspaceProjects /></TabsContent>}

        {/* Plan & Usage Tab (cloud only) */}
        {CLOUD && (
          <TabsContent value="plan" className="space-y-6 mt-6">
            <PlanUsageSection />
          </TabsContent>
        )}

        <TabsContent value="edge-keys" className="space-y-6 mt-6">
          <EdgeAPIKeysForm withCard />
        </TabsContent>

        {/* Connected Accounts Tab */}
        <TabsContent value="frontbase-id" className="mt-6">
          <FrontbaseId cloud={CLOUD} />
        </TabsContent>
        <TabsContent value="accounts" className="space-y-6 mt-6">
          <ReportingConnections target={analyticsTarget} setup={searchParams.get('review')==='cloudflare'}/>
          <EdgeProvidersSection onAnalytics={id=>chooseAnalytics({id})} />
        </TabsContent>

        {/* Security Tab */}
        <TabsContent value="security" className="space-y-6 mt-6">
          <SecuritySettingsForm withCard />
        </TabsContent>
      </Tabs>
    </div>
  );
};
