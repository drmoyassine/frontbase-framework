import { useQuery } from '@tanstack/react-query';
import { Bot, KeyRound, MessagesSquare } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { FrontAgentSettings } from '@/components/agent/FrontAgentSettings';
import { modelRequest } from '@/components/agent/workspaceModels';
import { isCloud } from '@/lib/edition';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { EdgeAPIKeysForm } from './settings/shared/EdgeAPIKeysForm';
import { AgentProfilesPanel } from './settings/shared/inspector/AgentProfilesPanel';

// The profile store belongs to the workspace. Query it once through the system
// engine, as in the Local Edge inspector, rather than once per deployment.
function VisitorAgents({ scope }: { scope: string }) {
    const catalog = useQuery({
        queryKey: ['visitor-route-catalog', scope],
        queryFn: ({ signal }) => modelRequest('/api/edge-engines/local-edge/inspect/settings', { signal }),
        retry: false,
    });
    return <div className="space-y-3">
        {catalog.isError && <p role="alert">The route catalog is unavailable. Reconnect to review endpoint permissions.</p>}
        <div className="flex min-w-0 overflow-hidden rounded-xl border md:h-[max(32rem,calc(100dvh-15rem))]">
            <AgentProfilesPanel engineId="local-edge" engineName="Local Edge" openApiSpec={catalog.data} />
        </div>
    </div>;
}

export function AgentsDashboard() {
    const [params] = useSearchParams();
    const user = useAuthStore(s => s.user);
    const tenant = useAuthStore(s => s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug);
    const scope = JSON.stringify([tenant, user?.id, user?.role]);
    const admin = !!user?.id && ['master', 'master_admin', 'owner', 'tenant_admin', 'admin'].includes(user.role ?? '');
    const views = [
        { id: 'workspace', label: 'Workspace agent', icon: Bot },
        ...(admin && !isCloud() ? [{ id: 'visitors', label: 'Visitor agents', icon: MessagesSquare }] : []),
        { id: 'keys', label: 'API keys', icon: KeyRound },
    ];
    const view = views.find(v => v.id === params.get('view')) ?? views[0];
    return <div key={scope} className="min-w-0 space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">AI Agents</h1>
        <nav aria-label="Agent management" className="flex flex-wrap gap-x-5 border-b">
            {views.map(({ id, label, icon: Icon }) => <Link key={id}
                to={id === 'workspace' ? '/ai-agents' : '/ai-agents?view=' + id}
                aria-current={id === view.id ? 'page' : undefined}
                className={cn('inline-flex items-center gap-2 border-b-2 py-2 text-sm font-medium',
                    id === view.id ? 'border-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                <Icon className="size-4" />{label}
            </Link>)}
        </nav>
        {view.id === 'workspace' && <FrontAgentSettings studio={params.get('panel') === 'settings' ? 'Settings' : 'Prompt'} />}
        {view.id === 'visitors' && <VisitorAgents scope={scope} />}
        {view.id === 'keys' && <EdgeAPIKeysForm withCard purpose="frontagent" />}
    </div>;
}
