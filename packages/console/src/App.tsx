import {ProjectTool} from './components/support/Kits';
import {canShowTemplateInstaller} from './lib/templateInstallerAccess';
import {PublicSupport} from './components/support/Board';
import {SupportCenter} from './components/support/Center';
import { isListResponse } from '@frontbase/types';
import { AuthenticatorRecovery,AuthenticatorSetup,authenticatorRequest } from '@/components/auth/Authenticator';
import { MyAccount } from '@/modules/dbsync/components/MyAccount';
import { MenusPanel } from '@/components/dashboard/MenusPanel';
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { useEffect,useRef,useState,useSyncExternalStore } from "react";
import {SessionDataGate,recoverySnapshot,subscribeRecovery} from "@/lib/sessionRecovery";
import { useDashboardStore } from "@/stores/dashboard";
import { useBuilderStore } from "@/stores/builder";
import { useShallow } from 'zustand/react/shallow';
import { projectChoice } from '@/lib/cloudProject';
import { useActiveProject } from "@/stores/useActiveProject";
import { useAuthStore } from "@/stores/auth";
import { useAuth } from "@/lib/auth/useAuth";
import { subscribeCookieSignouts } from "@/lib/auth/cookieSignout";
import { revokeDeviceScope } from "@/components/agent/deviceScope";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { GlobalAgentChat } from "@/components/agent/GlobalAgentChat";
import { MasterAdminImpersonator } from "@/components/dashboard/admin/MasterAdminImpersonator";
import { ConsentBanner } from "@/components/dashboard/ConsentBanner";
import { BASE_PATH, isCloud } from "@/lib/edition";

// Unified Shell & DB-Sync Pages
import { Layout as UnifiedShell } from "./modules/dbsync/components/Layout";
import { Dashboard as Overview } from "./modules/dbsync/pages/Dashboard";
import { DataStudio } from "./modules/dbsync/pages/DataStudio";
import {SavedViews} from "./modules/dbsync/pages/SavedViews";
import { Datasources } from "./modules/dbsync/pages/Datasources";

// Frontbase Panels
import { PagesPanel } from "@/components/dashboard/PagesPanel";
import { UsersPanel } from "@/components/dashboard/UsersPanel";
import { StoragePanel } from "@/components/dashboard/StoragePanel";
import { SettingsPanel } from "@/components/dashboard/SettingsPanel";
import { AgentsDashboard } from '@/components/dashboard/AgentsDashboard';
import { Marketplace } from '@/components/dashboard/Marketplace';
import { EdgeInfrastructurePanel } from "@/components/dashboard/EdgeInfrastructurePanel";

// Auth Pages
import ActivateTeam from './pages/auth/ActivateTeam';
import {MemberWorkspace} from '@/components/dashboard/MemberWorkspace';
import LoginPage from "./pages/auth/LoginPage";
import SignupPage from "./pages/auth/SignupPage";
import ForgotPasswordPage from "./pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "./pages/auth/ResetPasswordPage";
import AcceptInvitePage from "./pages/auth/AcceptInvitePage";

// Other Pages
import BuilderPage from "./pages/BuilderPage";
import { AutomaticWorkspace } from '@/lib/offline-builder/automatic';
import { OfflineAccess } from '@/lib/offline-builder/OfflineAccess';
import { BuilderDraftSync } from '@/lib/offline-builder/BuilderDraftSync';
import ActionsPage from "./pages/ActionsPage";
import VariablesPage from "./pages/VariablesPage";
import EmbedAuthPage from "./pages/EmbedAuthPage";
import PrivacyPage from "./pages/PrivacyPage";
import NotFound from "./pages/NotFound";
import { AdminRoute } from "./routes/adminRoutes";
import { TenantsDirectory } from "./modules/admin/pages/TenantsDirectory";
import { PlansManager } from "./modules/admin/pages/PlansManager";


// Create QueryClient with cacheTime for persistence
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24, // 24 hours - data kept in localStorage
      refetchOnWindowFocus: false, // Don't refetch when switching browser tabs
      retry: 1, // Only retry once on failure (prevents terminal flooding)
    },
  },
});

// Account and team data must be revalidated for each cloud session, even
// when an older build has already persisted a response in this profile.
const sessionQueries = new Set(['cloud-access','cloud-tenant','cloud-projects','tenant-invites', 'my-plan', 'my-addons', 'my-agent-credits',
  'admin-plans', 'admin-tenants', 'admin-plan-limit-registry']);
const agentQueries = new Set(['edge-agent-profiles', 'workspace-frontagent-profile', 'visitor-route-catalog','workspace-model-sources','workspace-model-list']);
// OAuth returns in a new document. Never restore an old inventory or authorization status.
const providerQueries = new Set(['edge-providers','provider-oauth-status']);
const sessionOnly = (key?: readonly unknown[]) => providerQueries.has(String(key?.[0])) || isListResponse(key) || agentQueries.has(String(key?.[0])) ||
  (isCloud() && sessionQueries.has(String(key?.[0])));

// Create localStorage persister
const persister = createSyncStoragePersister({
  storage: window.localStorage,
  key: isCloud() && projectChoice()!=='default' ? 'frontbase-query-cache:'+projectChoice() : 'frontbase-query-cache',
  // Bump this version to invalidate stale caches after schema changes
  serialize: data => JSON.stringify({
    ...data,
    clientState: {...data.clientState, queries: data.clientState.queries.filter(q => !sessionOnly(q.queryKey))},
  }),
  deserialize: (cached) => {
    try {
      const parsed = JSON.parse(cached);
      // Scrub corrupted query entries (e.g. error objects persisted as data)
      if (parsed?.clientState?.queries) {
        parsed.clientState.queries = parsed.clientState.queries.filter((q: any) => {
          if (sessionOnly(q.queryKey)) return false;
          // Remove pages queries where data is not an array
          if (q.queryKey?.[0] === 'pages' && q.state?.data && !Array.isArray(q.state.data)) {
            console.warn('[Cache] Scrubbed corrupted pages query from persisted cache');
            return false;
          }
          return true;
        });
      }
      return parsed;
    } catch {
      return { buster: '', timestamp: 0, clientState: { mutations: [], queries: [] } };
    }
  },
});

const AdminApp = () => {
  const { fetchConnections } = useDashboardStore();
  const { loadPagesFromDatabase, loadVariablesFromDatabase, loadProjectFromDatabase } = useBuilderStore(useShallow(s => ({ loadPagesFromDatabase: s.loadPagesFromDatabase, loadVariablesFromDatabase: s.loadVariablesFromDatabase, loadProjectFromDatabase: s.loadProjectFromDatabase })));
  const { isAuthenticated, user, tenant, logout } = useAuth();
  const limited = !isCloud() && isAuthenticated && user?.role?.startsWith('team_');
  useEffect(() => {
    if (isCloud()) return;
    return subscribeCookieSignouts(() => {
      const state = useAuthStore.getState();
      return state._realUser?.id ?? state.user?.id;
    }, () => useAuthStore.getState().cleanupAuthState());
  }, []);
  const project = useActiveProject(s => s.activeProjectId);
  const impersonated = useAuthStore(s => s.isImpersonating ? s.user?.id : undefined);
  const deviceScope = user?.id ? JSON.stringify([tenant?.id ?? user.tenant_id ?? user.tenant_slug ?? '_root', user.id, user.role, impersonated, project]) : undefined;
  useEffect(() => {
    if (!deviceScope) return;
    return () => revokeDeviceScope(deviceScope);
  }, [deviceScope]);
  const recovery=useSyncExternalStore(subscribeRecovery,recoverySnapshot,recoverySnapshot);
  const sessionDataGate=useRef(new SessionDataGate());
  const [mailAvailable,setMailAvailable] = useState(false);
  const [enrollment,setEnrollment] = useState<'loading'|'required'|'ready'|'error'>('loading');
  useEffect(() => {
    let active = true;
    if (!isAuthenticated || isCloud()) {
      setEnrollment(isCloud() ? 'ready' : 'loading');
      return;
    }
    void authenticatorRequest().then(status=>{if(active){setMailAvailable(Boolean(status.mailAvailable));setEnrollment(status.required ? 'required' : 'ready');}})
      .catch(()=>{if(active)setEnrollment('error');});
    return ()=>{active=false;};
  },[isAuthenticated,deviceScope]);

    // authCheck is handled automatically by useAuth(autoCheck = true) on mount

  // Initialize app data only when authenticated
  useEffect(() => {
    if (isAuthenticated && !limited && enrollment !== 'ready') return;
    const sessionAction=sessionDataGate.current.decide(isAuthenticated && !limited,recovery.status);
    if(sessionAction==='hold')return;
    if (sessionAction==='clear') {
      useDashboardStore.getState().reset();
      useBuilderStore.getState().reset();
      queryClient.clear();
      return;
    }

    const initializeApp = async () => {
      try {
        await Promise.all([
          fetchConnections(),
          loadProjectFromDatabase(),
          loadPagesFromDatabase(),
          loadVariablesFromDatabase()
        ]);
      } catch (error) {
        console.error('Failed to initialize app:', error);
      }
    };

    // Fix for React #310 - Push fetchers out of the concurrent mount phase
    const timeoutId = setTimeout(() => {
      initializeApp();
    }, 0);

    return () => clearTimeout(timeoutId);
  }, [isAuthenticated, limited, enrollment, recovery.status, fetchConnections, loadProjectFromDatabase, loadPagesFromDatabase, loadVariablesFromDatabase]);

  const accountSetup = (
    <main className="flex min-h-screen items-center justify-center p-4">
      {enrollment === 'required' ? <AuthenticatorSetup required mailAvailable={mailAvailable} accountEmail={user?.email} /> :
          enrollment === 'error' ? <p role="alert">Could not check account setup. Reload to try again.</p> :
          <p role="status">Checking account setup…</p>}
    </main>
  );

  // Limited members never mount the administrator shell, persistent query cache,
  // offline sync or assistant. Check grants again for each new identity and role.
  if (limited) return (
    <ErrorBoundary>
      <TooltipProvider>
        <BrowserRouter basename={BASE_PATH}>
          <Routes>
            <Route path="/login" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<ProtectedRoute>
              {enrollment === 'ready'
                ? <MemberWorkspace key={deviceScope + user.role} email={user.email} onLogout={logout}/>
                : accountSetup}
            </ProtectedRoute>} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </ErrorBoundary>
  );

  return (
    <ErrorBoundary>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{ persister }}
      >
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter basename={BASE_PATH}>
            {/* GDPR consent banner — EU users only, dismissible (Sprint 3D) */}
            <ConsentBanner />
            {/* Workspace enrollment */}
            {isAuthenticated && enrollment === 'ready' && recovery.status === 'idle' && (
              <>
                {!isCloud() && !impersonated && user?.id && <AutomaticWorkspace tenant={user.tenant_slug} key={'auto-'+deviceScope} userId={user.id} />}
                {!isCloud() && !impersonated && user?.id && user.tenant_slug && <BuilderDraftSync
                  userId={user.id} tenant={user.tenant_slug} role={user.role ?? ''} key={'drafts-' + deviceScope} />}
                <MasterAdminImpersonator />
              </>
            )}
            <Routes>
              {/* Admin root redirects to dashboard */}
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/product-updates" element={<PublicSupport/>}/>
              {isCloud()&&<Route path="/account-support" element={<SupportCenter locked/>}/>}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              {!isCloud() && <Route path="/recover-with-authenticator" element={<AuthenticatorRecovery />} />}
              {isCloud() && <Route path="/signup" element={<SignupPage />} />}
              {isCloud() && <Route path="/accept-invite" element={<AcceptInvitePage />} />}
              <Route path="/embed/auth/:formId" element={<EmbedAuthPage />} />

              {/* Protected Routes - Require Authentication */}
              <Route element={<ProtectedRoute />}>
                <Route element={enrollment === 'ready' ? <Outlet /> :
                  accountSetup}>
                <Route element={<GlobalAgentChat deviceScope={deviceScope} key={deviceScope}
                  available={isAuthenticated && !impersonated && recovery.status === 'idle'}><Outlet /></GlobalAgentChat>}>
                {/* Unified App Shell */}
                <Route element={<UnifiedShell />}>
                  <Route path="/dashboard" element={<InitialDashboard />} />
                  <Route path="/pages" element={<PagesPanel />} />
                  <Route path="/menus" element={<MenusPanel />} />
                  <Route path="/automations" element={<ActionsPage />} />
                  <Route path="/automations/:id" element={<ActionsPage />} />

                  {/* Data Studio (Tabbed Interface) */}
                  <Route path="/data-studio" element={<DataStudio />}>
                    <Route index element={<Navigate to="datasources" replace />} />
                    <Route path="datasources" element={<Datasources />} />
                    <Route path="saved-views" element={<SavedViews />} />
                  </Route>

                  <Route path="/users" element={<UsersPanel />} />
                  <Route path="/storage" element={<StoragePanel />} />
                  {['helpdesk','feedback','knowledge'].map(kit=><Route key={kit} path={'/project-tools/'+kit} element={<ProjectTool key={deviceScope+kit} kit={kit} admin={canShowTemplateInstaller(user?.role)}/>}/>)}
                  <Route path="/support" element={<SupportCenter key={deviceScope}/>}/>
                  <Route path="/ai-agents" element={<AgentsDashboard />} />
                  <Route path="/edge" element={<EdgeInfrastructurePanel />} />
                  <Route path="/marketplace" element={<Marketplace />} />
                  <Route path="/settings" element={<SettingsPanel />} />
                  <Route path="/my-account" element={<MyAccount />} />

                  {/* Admin Tools Gated Routes */}
                  <Route element={<AdminRoute />}>
                    <Route path="/admin/tenants" element={<TenantsDirectory />} />
                    <Route path="/admin/plans" element={<PlansManager />} />
                  </Route>
                </Route>

                {/* Standalone / Fullscreen Pages (Protected) */}
                <Route path="/builder/:pageId" element={<BuilderPage />} />
                <Route path="/variables" element={<VariablesPage />} />
                </Route>
                </Route>
              </Route>

              {/* 404 */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </TooltipProvider>
      </PersistQueryClientProvider>
    </ErrorBoundary>
  );
};

const App=()=>window.location.pathname.startsWith(`${BASE_PATH}/embed/auth/`)
  ? <BrowserRouter basename={BASE_PATH}><Routes><Route path="/embed/auth/:formId" element={<EmbedAuthPage/>}/></Routes></BrowserRouter>
  : !isCloud() && window.location.pathname.replace(/\/$/,'') === BASE_PATH + '/activate-team'
  ? <BrowserRouter basename={BASE_PATH}><Routes><Route path="/activate-team" element={<ActivateTeam/>}/></Routes></BrowserRouter>
  : isCloud() ? <AdminApp/> : <OfflineAccess><AdminApp/></OfflineAccess>;
export default App;


// The legacy administrator activation path opens the dashboard directly.
function InitialDashboard(){
  try{
    if(sessionStorage.getItem('fb-cloudflare-setup')){
      const handoff=JSON.parse(sessionStorage.getItem('fb-cloudflare-setup')!);
      if(handoff?.until>Date.now()&&handoff.until<=Date.now()+1800000)
        return <Navigate replace to="/settings?tab=accounts&review=cloudflare" />;
    }
  }catch{/* Optional setup cannot block sign-in. */}
  return <Overview />;
}
