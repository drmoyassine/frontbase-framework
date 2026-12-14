/**
 * SettingsPanel
 * 
 * Dashboard settings page with tabs for General, Team & Emails, and Privacy.
 * Edge Infrastructure tabs have been moved to /edge (EdgeInfrastructurePanel).
 * 
 * Supports deep linking via URL search params:
 *   /settings?tab=general
 *   /settings?tab=team
 *   /settings?tab=privacy
 */

import React from 'react';
import { FrontbaseId } from './settings/shared/FrontbaseId';
import { WorkspaceProjects } from './settings/shared/WorkspaceProjects';
import { useAuthStore } from '@/stores/auth';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users } from 'lucide-react';
import { LanguagesSettings } from './settings/shared/LanguagesSettings';
import { PrivacySettingsForm } from './settings/shared/PrivacySettingsForm';
import { SiteSettingsForm } from './settings/shared/SiteSettingsForm';
import { BookingSiteAppearance } from './settings/shared/BookingSiteAppearance';
import { AdminInviteForm } from './settings/shared/AdminInviteForm';
import { EdgeAPIKeysForm } from './settings/shared/EdgeAPIKeysForm';
import { FrontAgentSettings } from '@/components/agent/FrontAgentSettings';
import { EdgeProvidersSection } from './settings/shared/EdgeProvidersSection';
import { SecuritySettingsForm } from './settings/shared/SecuritySettingsForm';
import { PlanUsageSection } from './settings/shared/PlanUsageSection';
import { TenantTeamPanel } from './settings/shared/TenantTeamPanel';
import { isCloud } from '@/lib/edition';

const CLOUD = isCloud();
const VALID_TABS: string[] = CLOUD
  ? ['general', 'workspace', 'plan', 'team', 'privacy', 'frontagent', 'edge-keys', 'frontbase-id', 'accounts', 'security']
  : ['general', 'team', 'privacy', 'frontagent', 'edge-keys', 'frontbase-id', 'accounts', 'security'];
type SettingsTab = string;

export const SettingsPanel: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const master=useAuthStore(s=>s.user?.is_master);
  const rawTab = searchParams.get('tab');
  const activeTab: SettingsTab = rawTab && VALID_TABS.includes(rawTab)
    ? rawTab
    : 'general';

  const handleTabChange = (value: string) => {
    setSearchParams({ tab: value }, { replace: true });
  };

  if (rawTab === 'translations') { const next = new URLSearchParams(searchParams); next.set('tab','general'); next.set('section','translations'); return <Navigate replace to={'/settings?'+next.toString()} />; }
  if (rawTab === 'template') return <Navigate replace to="/data-studio/saved-views" />;
  if (rawTab === 'keys') {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'frontagent');
    return <Navigate replace to={'/settings?' + next.toString()} />;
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
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="privacy">Privacy & Tracking</TabsTrigger>
          <TabsTrigger value="frontagent">FrontAgent</TabsTrigger>
          <TabsTrigger value="edge-keys">Edge API Keys</TabsTrigger>
          {(!CLOUD || !master) && <TabsTrigger value="frontbase-id">Frontbase ID</TabsTrigger>}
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

        {/* Team Tab */}
        <TabsContent value="team" className="space-y-6 mt-6">
          {CLOUD ? (
            <TenantTeamPanel />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  Team Management
                </CardTitle>
                <CardDescription>
                  Invite colleagues to collaborate on this project.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <AdminInviteForm />
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Privacy & Tracking Tab */}
        <TabsContent value="privacy" className="space-y-6 mt-6">
          <PrivacySettingsForm withCard />
        </TabsContent>

        <TabsContent value="frontagent" className="space-y-6 mt-6">
          <FrontAgentSettings keys={<EdgeAPIKeysForm withCard purpose="frontagent" />} />
        </TabsContent>

        <TabsContent value="edge-keys" className="space-y-6 mt-6">
          <EdgeAPIKeysForm withCard />
        </TabsContent>

        {/* Connected Accounts Tab */}
        <TabsContent value="frontbase-id" className="mt-6">
          <FrontbaseId cloud={CLOUD} />
        </TabsContent>
        <TabsContent value="accounts" className="space-y-6 mt-6">
          <EdgeProvidersSection />
        </TabsContent>

        {/* Security Tab */}
        <TabsContent value="security" className="space-y-6 mt-6">
          <SecuritySettingsForm withCard />
        </TabsContent>
      </Tabs>
    </div>
  );
};
