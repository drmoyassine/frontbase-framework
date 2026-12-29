import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { PrivacySettingsForm } from './settings/shared/PrivacySettingsForm';
import { useIsMutating } from '@tanstack/react-query';
import { Traffic } from './Traffic';
import { UserContactConfigPanel } from './UserContactConfigPanel';
import { UserStatsCards } from './UserStatsCards';
import { UserManagementTable } from './UserManagementTable';
import { RLSPoliciesPanel } from './RLSPoliciesPanel';
import { useUserContactConfig } from '@/hooks/useUserContactConfig';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AuthFormsList } from './AuthFormsList';
import { Button } from '@/components/ui/button';
import { ShieldCheck } from 'lucide-react';
import { AuthProviderDialog } from './AuthProviderDialog';

export function UsersPanel() {
  const { isConfigured, config, saveConfig } = useUserContactConfig();
  const savingPrivacy=useIsMutating({mutationKey:['privacySettings']});
  const [params,navigate]=useSearchParams();
  const tabs = [['analytics','Analytics'],['visitors','Visitors'],['users','Users'],['authentication','Authentication'],['access-rule','Access & Rules'],['privacy','Privacy & Tracking']];
  const requested=params.get('tab')==='users-config'?'users':params.get('tab');
  const current=tabs.find(([key])=>key===requested)?.[0]??'analytics';
  const [configureOpen, setConfigureOpen] = React.useState(false);

  const handleProviderSelected = (accountId: string) => {
    const newConfig = config
      ? { ...config, authDataSourceId: accountId }
      : {
          contactsTable: '',
          columnMapping: { authUserIdColumn: '', contactIdColumn: '', contactTypeColumn: '', permissionLevelColumn: '' },
          contactTypes: {},
          permissionLevels: {},
          enabled: false,
          authDataSourceId: accountId,
        };
    saveConfig(newConfig);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Visitors &amp; Users</h2>
        <p className="text-muted-foreground">Understand site traffic and manage accounts, access and privacy.</p>
      </div>
      <Tabs value={current} onValueChange={tab=>navigate({tab})} className="space-y-5 min-w-0">
        <TabsList className="flex h-auto w-fit flex-wrap justify-start">
          {tabs.map(([key,label])=><TabsTrigger key={key} value={key}>{label}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="analytics" className="space-y-4"><Traffic tab="analytics"/></TabsContent>
        <TabsContent value="visitors" className="space-y-4"><Traffic tab="visitors"/></TabsContent>
        <TabsContent value="users" className="space-y-5">
          <UserStatsCards />
          {isConfigured && <UserManagementTable />}
          <details open={!isConfigured} className="rounded-lg border p-4"><summary className="font-semibold cursor-pointer mb-3">Users Configuration</summary>
            <UserContactConfigPanel />
          </details>
        </TabsContent>
        <TabsContent value="authentication" className="space-y-4">
          <Button onClick={()=>setConfigureOpen(true)}><ShieldCheck className="mr-2 size-4"/>Configure Auth</Button>
          <AuthFormsList />
        </TabsContent>
        <TabsContent value="access-rule" className="space-y-4">
          <Traffic tab="access-rule"/>
          <details className="rounded-lg border p-4"><summary className="cursor-pointer font-semibold mb-3">Data access · Row-level security</summary><RLSPoliciesPanel/></details>
        </TabsContent>
        <TabsContent value="privacy" className="space-y-4">
          <PrivacySettingsForm withCard />
          <Traffic key={savingPrivacy} tab="privacy"/>
        </TabsContent>
      </Tabs>

      {/* Unified Auth Provider Dialog */}
      <AuthProviderDialog
        open={configureOpen}
        onOpenChange={setConfigureOpen}
        currentProviderId={config?.authDataSourceId}
        onProviderSelected={handleProviderSelected}
      />
    </div>
  );
}
