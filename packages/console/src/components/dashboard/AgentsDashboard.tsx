import {Operations} from './TrafficIntelligence';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, Bot, KeyRound, MessagesSquare, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { browserModels } from '@frontbase/agent/browser-models';
import { projectChoice } from '@/lib/cloudProject';
import { FrontAgentSettings } from '@/components/agent/FrontAgentSettings';
import { useWorkspaceAgentProfile } from '@/components/agent/workspaceAgentProfile';
import { modelRequest } from '@/components/agent/workspaceModels';
import { Button } from '@/components/ui/button';
import { isCloud } from '@/lib/edition';
import { useAuthStore } from '@/stores/auth';
import { EdgeAPIKeysForm } from './settings/shared/EdgeAPIKeysForm';
import { AgentProfilesPanel, useVisitorProfiles, type AgentProfile } from './settings/shared/inspector/AgentProfilesPanel';

const home = '/ai-agents';
const local = 'local-edge';
const visitorPath = (id: string) => home + '?view=visitors&profile=' + encodeURIComponent(id);

function AgentCard({ name, to, detail, revision, workspace, starter }: {
    name: string; to: string; detail: string; workspace?: boolean; starter?: boolean;
    revision?: { activeRevision: number | null; hasDraft: boolean };
}) {
    const Icon = workspace ? Bot : MessagesSquare;
    const status = starter ? 'Not set up' : !revision ? '' : revision.activeRevision == null
        ? 'Draft' : 'Published · v' + revision.activeRevision + (revision.hasDraft ? ' · Draft saved' : '');
    return <Link to={to} className="group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm transition hover:border-primary/50 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring">
        <div aria-hidden="true" className={'relative grid h-28 place-items-center overflow-hidden bg-gradient-to-br ' +
            (workspace ? 'from-indigo-950 via-indigo-800 to-blue-500' : starter || name === 'Front Agent'
                ? 'from-teal-950 via-teal-700 to-emerald-400' : 'from-sky-950 via-sky-800 to-cyan-500')}>
            <div className="absolute inset-0 opacity-25" style={{
                backgroundImage: 'radial-gradient(white 1px, transparent 1px)', backgroundSize: '14px 14px',
            }} />
            <div className="absolute size-40 rounded-full border border-white/20 ring-[24px] ring-white/5" />
            <span className="relative rounded-2xl border border-white/30 bg-white/15 p-3 shadow-lg backdrop-blur-sm">
                <Icon className="size-8 text-white" strokeWidth={1.7} />
            </span>
        </div>
        <div className="flex flex-1 flex-col p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>{workspace ? 'Workspace' : 'Site visitors'}</span>
                {status && <span className="rounded-full bg-muted px-2 py-1">{status}</span>}
            </div>
            <h2 className="mt-3 text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">{name}</h2>
            <p className="mb-5 mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{detail}</p>
            <span className="mt-auto flex items-center justify-between border-t pt-3 text-sm font-medium">
                {starter ? 'Set up agent' : 'Open agent'}<ArrowUpRight className="size-4" />
            </span>
        </div>
    </Link>;
}

function VisitorCard({ profile }: { profile: AgentProfile }) {
    const shown = profile.revisionState?.active ?? profile;
    const runtime = shown.visitor_runtime === 'docker' ? 'Docker Hosted'
        : 'Browser · ' + (browserModels.find(m => m.id === (shown.visitor_model ?? 'qwen'))?.label ?? 'Unknown model');
    return <AgentCard name={profile.name} revision={profile.revisionState} to={visitorPath(profile.id!)} detail={runtime} />;
}

function VisitorEditor({ scope, profile, starter }: { scope: string; profile?: AgentProfile; starter: boolean }) {
    const [, navigate] = useSearchParams();
    const catalog = useQuery({
        queryKey: ['visitor-route-catalog', scope],
        queryFn: ({ signal }) => modelRequest('/api/edge-engines/local-edge/inspect/settings', { signal }),
        retry: false,
    });
    return <div className="space-y-3">
        {catalog.isError && <p role="alert">The route catalog is unavailable. Reconnect to review endpoint permissions.</p>}
        <div className="flex min-w-0 rounded-xl border">
            <AgentProfilesPanel engineId={local} engineName="Local Edge" openApiSpec={catalog.data} studio={{
                profile, starter, onDeleted: () => navigate({}, { replace: true }),
                onSaved: id => navigate({ view: 'visitors', profile: id }, { replace: true }),
            }} />
        </div>
    </div>;
}

export function AgentsDashboard() {
    const [params] = useSearchParams();
    const user = useAuthStore(s => s.user);
    const tenant = useAuthStore(s => s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug);
    const impersonating = useAuthStore(s => s.isImpersonating);
    const scope = JSON.stringify([tenant, user?.id, user?.role, isCloud()?projectChoice():null,impersonating]);
    const admin = !!user?.id && ['master', 'master_admin', 'owner', 'tenant_admin', 'admin'].includes(user.role ?? '');
    const visitors = admin && !isCloud();
    const view = params.get('view');
    const settings = params.get('panel') === 'settings';
    const workspace = view === 'workspace' || settings;
    const target = visitors && view === 'visitors' ? params.get('profile') : null;
    const gallery = !workspace && !target && view !== 'keys';
    const registry = useWorkspaceAgentProfile(admin && gallery && !impersonating, true);
    const list = useVisitorProfiles(local, undefined, visitors && (gallery || !!target));
    const profiles = list.data?.profiles ?? [];
    const front = profiles.find(p => p.slug === 'front-agent' || p.revisionState?.active?.slug === 'front-agent');
    const selected = target === 'front' ? front : profiles.find(p => p.id === target);
    const loading = !list.data && (list.isError
        ? <div role="alert">Could not load visitor agents. <Button variant="outline" onClick={() => void list.refetch()}>Retry</Button></div>
        : <p role="status">Loading visitor agents…</p>);
    if(isCloud() && impersonating)return <p role="alert">Switch back to your own account to use AI Agents.</p>;
    return <div key={scope} className="min-w-0 space-y-5">
        {gallery ? <>
            <header className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-2xl font-bold tracking-tight">AI Agents</h1>
                <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline"><Link to={home + '?view=keys'}><KeyRound />API keys</Link></Button>
                    {visitors && <Button asChild><Link to={visitorPath('new')}><Plus />Create agent</Link></Button>}
                </div>
            </header>
            {admin&&<Operations publication/>}
            <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%, 280px),1fr))' }}>
                <AgentCard workspace name={registry.data?.revisions?.draft?.name || registry.data?.profile?.name || 'Workspace Agent'}
                    to={home + '?view=workspace'} revision={registry.data?.revisions}
                    detail={isCloud()?"Chat with your project’s published agent. Assigned tools can read page details.":"Help your team work with pages, tools and workspace data."} />
                {visitors && (loading || <>
                    {front ? <VisitorCard profile={front} /> : <AgentCard starter name="Front Agent"
                        to={visitorPath('front')} detail="Help visitors find answers on your site. Publish when ready." />}
                    {profiles.filter(p => p !== front).map(p => <VisitorCard key={p.id} profile={p} />)}
                </>)}
            </div>
        </> : <>
            <Link to={home} className="inline-flex items-center gap-2 text-sm font-medium hover:underline"><ArrowLeft className="size-4" />All agents</Link>
            {workspace ? <FrontAgentSettings studio={settings ? 'Settings' : 'Prompt'} />
                : view === 'keys' ? <EdgeAPIKeysForm withCard purpose="frontagent" />
                : loading || (selected || target === 'front' || target === 'new'
                    ? <VisitorEditor key={target} scope={scope} profile={selected} starter={target === 'front'} />
                    : <p role="alert">This visitor agent is unavailable.</p>)}
        </>}
    </div>;
}
