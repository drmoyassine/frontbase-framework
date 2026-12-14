import { useState } from 'react';
import { Loader2, Plus, Server, Trash2, Edit, Plug, Wrench, Check, X, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { agentIntegrationsApi, McpServer, McpServerCreate, McpServerUpdate, McpTool } from '@/services/agentIntegrationsApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useAuthStore } from '@/stores/auth';
import { BASE_PATH } from '@/lib/edition';
import { edgeAction, SearchReview } from './McpCatalog';

export function useMcpScope() {
    const tenant = useAuthStore(s => s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug);
    const user = useAuthStore(s => s.user?.id);
    return [tenant, user] as const;
}

const CATEGORY_COLORS: Record<string, string> = {
    database: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
    web: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
    utility: 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200',
    integration: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200',
};

const adsRoot = 'frontbase://google-ads/1.0.0/';
const capabilities = [
    { label: 'Keyword cleanup', tools: ['prepare_keywords'] },
    { label: 'Keyword Planner', tools: ['generate_keyword_ideas'] },
    { label: 'Reporting', tools: ['list_search_campaigns', 'campaign_performance', 'video_campaign_report'] },
    { label: 'Campaign management', tools: ['propose_search_campaign', 'propose_campaign_edit', 'propose_search_ad_edit',
        'propose_performance_max', 'propose_display_campaign', 'propose_shopping_campaign', 'propose_demand_gen',
        'propose_demand_gen_video', 'propose_budget_optimization'] },
    { label: 'Asset management', tools: ['video_upload_status', 'propose_youtube_asset'] },
    { label: 'Bulk operations', tools: ['propose_bulk_pause', 'propose_batch_job', 'batch_job_status', 'batch_job_results'] },
    { label: 'Advanced API access', tools: ['ads_catalog', 'ads_read', 'ads_propose'] },
];

function AdsReview({ server }: { server: McpServer }) {
    if (!server.isActive) return null;
    const suite = server.url.startsWith(adsRoot);
    const rest = server.url.startsWith('frontbase://google-ads-rest/');
    const search = server.hasAuth && server.url.startsWith('frontbase://google-ads-search/');
    const filter = server.toolFilter;
    const proposals = !filter || filter.some(t => t.startsWith('propose_') || t === 'ads_propose');
    if (!search && !rest && !(suite && proposals)) return null;
    return <SearchReview serverId={server.id} rest={rest || suite}
        assets={rest || (suite && (!filter || filter.includes('propose_youtube_asset')))}
        simulated={server.url.endsWith('/simulation')} />;
}

interface McpServerFormProps {
    preset?: { source: string; title: string };
    server?: McpServer;
    onSave: (data: McpServerCreate) => void;
    onCancel: () => void;
    saving?: boolean;
}

export function McpServerForm({ server, preset, onSave, onCancel, saving }: McpServerFormProps) {
    const scope = useMcpScope();
    const [managed, setManaged] = useState(server?.authType === 'google_oauth');
    const [name, setName] = useState(server?.name || preset?.title || '');
    const [slug, setSlug] = useState(server?.slug || preset?.title.toLowerCase().replace(/\s+/g, '-') || '');
    const [description, setDescription] = useState(server?.description || '');
    const [url, setUrl] = useState(server?.url || '');
    const [transport, setTransport] = useState(server?.transport || 'streamable-http');
    const [authType, setAuthType] = useState(server?.authType || 'bearer');
    const [token, setToken] = useState('');
    const [category, setCategory] = useState(server?.category || '');
    const [isActive, setIsActive] = useState(server?.isActive ?? true);
    const [source, setSource] = useState(preset?.source ?? (server?.url.startsWith(adsRoot) ? 'suite' :
        server?.url.startsWith('frontbase://google-ads-rest/') ? (server.url.endsWith('/simulation') ? 'simulation' : 'rest') :
        server?.url.startsWith('frontbase://google-ads-search/') ? 'search' :
        server?.url.startsWith('frontbase://google-ads/') ? 'google' :
        server?.url.startsWith('frontbase://keyword-seeds/') ? 'offline' : 'remote'));
    const [manager,setManager]=useState(server?.url.match(/\/mcc\/(\d{10})\//)?.[1]??'');
    const [customer, setCustomer] = useState(server?.url.split('/').pop() ?? '');
    const local = source !== 'remote';
    const suite = source === 'suite';
    const [mode, setMode] = useState(server && !server.url.endsWith('/simulation') ? 'live' : 'simulation');
    const [selected, setSelected] = useState(() => server?.toolFilter ?? capabilities.flatMap(c => c.tools));
    const google = (suite && mode === 'live') || source === 'rest' || source === 'google' || source === 'search';
    const availability = useQuery({
        queryKey: ['google-ads-oauth', ...scope],
        enabled: google && !server,
        retry: false,
        queryFn: async () => {
            const r = await fetch('/api/provider-oauth/google-ads/available', { cache: 'no-store' });
            return r.ok && (await r.json()).available === true;
        },
    });

    const handleSubmit = () => {
        if (suite && !selected.length) return void toast.error('Select at least one capability.');
        if (google && manager && (!/^\d{10}$/.test(manager) || manager===customer)) {toast.error('Enter a separate 10-digit manager ID.'); return;}
        const account = manager ? 'mcc/'+manager+'/'+customer : customer;
        if (google && managed && !/^\d{10}$/.test(customer)) {
            toast.error('Enter the 10-digit customer ID.');
            return;
        }
        if (google && !managed && (!/^\d{10}$/.test(customer) || (!server?.hasAuth && !token.trim()))) {
            toast.error('Enter the 10-digit customer ID and a Google OAuth access token.');
            return;
        }
        if (!name.trim() || !slug.trim() || (!local && !url.trim())) {
            toast.error('Name, slug, and URL are required');
            return;
        }
        const data: McpServerCreate = {
            name: name.trim(),
            slug: slug.trim(),
            description: description.trim() || undefined,
            ...(suite && { toolFilter: selected }),
            url: suite ? adsRoot + (google ? account : 'simulation') : source === 'simulation' ? 'frontbase://google-ads-rest/0.1.0/simulation' :
                source === 'rest' ? 'frontbase://google-ads-rest/0.1.0/' + account :
                source === 'search' ? 'frontbase://google-ads-search/0.1.0/' + account :
                google ? 'frontbase://google-ads/0.1.0/' + account :
                local ? 'frontbase://keyword-seeds/0.1.0' : url.trim(),
            transport: local ? 'streamable-http' : transport,
            authType: google ? (managed ? 'google_oauth' : 'bearer') : local ? 'none' : authType || undefined,
            ...(token && ((google && !managed) || (!local && authType !== 'none')) && { token: token.trim() }),
            category: category.trim() || undefined,
            isActive,
        };
        onSave(data);
    };

    return (
        <div className="space-y-4">
            {!server && !preset && <div className="space-y-2">
                <Label htmlFor="mcp-source">Tool source</Label>
                <select id="mcp-source" value={source} disabled={saving}
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                    onChange={e => {
                        const next = e.target.value;
                        setSource(next);
                        setManager('');
                        setToken('');
                        setManaged(false);
                        setName(next === 'suite' ? 'Google Ads' : '');
                        setSlug(next === 'suite' ? 'google-ads' : '');
                        setMode('simulation');
                    }}>
                    <option value="remote">External MCP server</option>
                    <option value="suite">Google Ads</option>
                </select>
            </div>}
            {suite && <>
                <div className="space-y-2">
                    <Label htmlFor="ads-mode">Google Ads mode</Label>
                    <select id="ads-mode" value={mode} disabled={saving || !!server}
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        onChange={e => { setMode(e.target.value); setToken(''); setManaged(false); }}>
                        <option value="simulation">Simulation</option>
                        <option value="live">Live account</option>
                    </select>
                    {!google && <p className="text-xs text-muted-foreground">Sample data in USD. No requests to Google.</p>}
                </div>
                <fieldset disabled={saving} className="space-y-2">
                    <legend className="text-sm font-medium">Capabilities</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                        {capabilities.map(({ label, tools }) => (
                            <label key={label} className="flex items-center gap-2 text-sm">
                                <input type="checkbox" className="accent-primary"
                                    checked={tools.every(t => selected.includes(t))}
                                    ref={el => { if (el) el.indeterminate = !el.checked && tools.some(t => selected.includes(t)); }}
                                    onChange={e => setSelected(e.target.checked ? [...new Set([...selected, ...tools])] :
                                        selected.filter(t => !tools.includes(t)))} />
                                {label}
                            </label>
                        ))}
                    </div>
                    <p className="text-xs text-muted-foreground">Keyword cleanup removes duplicates and extra spaces in this workspace. Grant individual tools in Agent Tools after installation.</p>
                    {selected.includes('ads_propose') && <p className="text-xs text-muted-foreground">Advanced API access allows requests beyond the selected workflows. Changes require admin review.</p>}
                </fieldset>
            </>}
            {google && <div className="space-y-2">
                <Label htmlFor="mcp-customer">Google Ads customer ID</Label>
                <Input id="mcp-customer" value={customer} disabled={saving || !!server}
                    inputMode="numeric" placeholder="1234567890"
                    onChange={e => setCustomer(e.target.value.replace(/[- ]/g, ''))} />
                <Label htmlFor="mcp-manager">Manager account ID (MCC, optional)</Label>
                <Input id="mcp-manager" value={manager} disabled={saving || !!server} inputMode="numeric"
                    onChange={e=>setManager(e.target.value.replace(/[- ]/g,''))} />
                {!server && availability.data && <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={managed} disabled={saving}
                        onChange={e => { setManaged(e.target.checked); setToken(''); }} />
                    Connect with Google and renew access automatically
                </label>}
                <p className="text-xs text-muted-foreground">{suite || source === 'rest' ? 'Live API access. Approval can authorize spending, deletion or account changes.' : source === 'search'
                    ? 'Campaign proposals go to Google for validation. A workspace admin must review and apply each change.'
                    : 'Keyword research sends seed phrases to Google.'} For manager access install one connection per client. {managed
                    ? 'Use Connect Google on the saved installation. Google grants the Ads scope.'
                    : 'Replace the access token when it expires.'}</p>
            </div>}
            {source === 'simulation' && <p>Simulation only. Sample customer 1234567890. No calls to Google.</p>}
            {source === 'offline' && <p className="text-xs text-muted-foreground">Clean and deduplicate keyword lists within this workspace. No external requests.</p>}
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="mcp-name">Name *</Label>
                    <Input
                        id="mcp-name"
                        placeholder={suite ? 'Google Ads' : 'PostgreSQL MCP'}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        disabled={saving}
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="mcp-slug">Slug *</Label>
                    <Input
                        id="mcp-slug"
                        placeholder={suite ? 'google-ads' : 'postgres-mcp'}
                        value={slug}
                        onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                        disabled={saving}
                    />
                </div>
            </div>

            {!local && <><div className="space-y-2">
                <Label htmlFor="mcp-url">URL *</Label>
                <Input
                    id="mcp-url"
                    placeholder="https://mcp.example.com/sse"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    disabled={saving}
                />
            </div>

            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="mcp-transport">Transport</Label>
                    <select
                        id="mcp-transport"
                        className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                        value={transport}
                        onChange={(e) => setTransport(e.target.value)}
                        disabled={saving}
                    >
                        <option value="streamable-http">streamable-http</option>
                        <option value="sse">sse</option>
                        <option value="stdio">stdio</option>
                    </select>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="mcp-auth">Auth Type</Label>
                    <select
                        id="mcp-auth"
                        className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                        value={authType || 'none'}
                        onChange={(e) => setAuthType(e.target.value || 'none')}
                        disabled={saving}
                    >
                        <option value="none">None</option>
                        <option value="bearer">Bearer Token</option>
                        <option value="basic">Basic Auth</option>
                    </select>
                </div>
            </div></>}

            {((google && !managed) || (!local && authType && authType !== 'none')) && (
                <div className="space-y-2">
                    <Label htmlFor="mcp-token">{google ? 'Google OAuth access token' : 'Token / Password'}</Label>
                    <Input
                        id="mcp-token"
                        type="password"
                        placeholder={authType === 'bearer' ? 'eyJhbGci...' : 'password'}
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        disabled={saving}
                    />
                    <p className="text-[11px] text-slate-400">
                        {server?.hasAuth && (local || url === server.url) ? 'Leave blank to keep existing token' : 'Stored encrypted at rest. Changing the URL clears previous credentials.'}
                    </p>
                </div>
            )}

            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="mcp-category">Category</Label>
                    <Input
                        id="mcp-category"
                        placeholder={suite ? 'Marketing' : 'database'}
                        value={category}
                        onChange={(e) => setCategory(e.target.value.toLowerCase())}
                        disabled={saving}
                    />
                </div>
                <div className="flex items-center gap-2 pt-6">
                    <input
                        id="mcp-active"
                        type="checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                        disabled={saving}
                        className="h-4 w-4 rounded border-slate-300"
                    />
                    <Label htmlFor="mcp-active" className="text-sm">Active</Label>
                </div>
            </div>

            <div className="space-y-2">
                <Label htmlFor="mcp-description">Description</Label>
                <Textarea
                    id="mcp-description"
                    placeholder={suite ? 'Describe how your agents should use Google Ads' : 'MCP server for PostgreSQL database queries...'}
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={saving}
                />
            </div>

            <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={onCancel} disabled={saving}>
                    Cancel
                </Button>
                <Button onClick={handleSubmit} disabled={saving} className="bg-purple-600 hover:bg-purple-700">
                    {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Server className="w-4 h-4 mr-2" />}
                    {server ? 'Update' : 'Create'} Server
                </Button>
            </div>
        </div>
    );
}

interface ToolsDialogProps {
    server: McpServer;
    open: boolean;
    onClose: () => void;
}

function ToolsDialog({ server, open, onClose }: ToolsDialogProps) {
    const scope = useMcpScope();
    const { data, isLoading, error } = useQuery({
        queryKey: ['mcp-server-tools', ...scope, server.id],
        queryFn: () => agentIntegrationsApi.listMcpServerTools(server.id),
        enabled: open,
    });

    return (
        <Dialog open={open} onOpenChange={onClose}>
            <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Wrench className="w-5 h-5 text-purple-500" />
                        Tools from {server.name}
                    </DialogTitle>
                    <DialogDescription>
                        {server.url} • {server.transport}
                    </DialogDescription>
                </DialogHeader>

                {isLoading ? (
                    <div className="flex justify-center py-8">
                        <Loader2 className="w-6 h-6 animate-spin text-purple-500" />
                    </div>
                ) : error ? (
                    <div className="text-center py-8 text-slate-500">
                        Failed to load tools: {(error as Error).message}
                    </div>
                ) : !data?.tools.length ? (
                    <div className="text-center py-8 text-slate-500">
                        No tools available from this server
                    </div>
                ) : (
                    <div className="space-y-2 py-4">
                        {data.tools.map((tool) => (
                            <div
                                key={tool.name}
                                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                            >
                                <div className="font-medium text-sm">{tool.name}</div>
                                {tool.description && (
                                    <div className="text-xs text-slate-500 mt-1">{tool.description}</div>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>
                        Close
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

interface Props {
    hideMarketplaceLink?: boolean;
    profileId?: string;
    profileSlug?: string;
}

export function McpServersManager({ profileId, profileSlug, hideMarketplaceLink }: Props) {
    const scope = useMcpScope();
    return <ScopedManager hideMarketplaceLink={hideMarketplaceLink} key={JSON.stringify(scope)} profileId={profileId} profileSlug={profileSlug} />;
}

function ScopedManager({ profileSlug, hideMarketplaceLink }: Props) {
    const scope = useMcpScope();
    const queryClient = useQueryClient();
    const [showForm, setShowForm] = useState(false);
    const [editingServer, setEditingServer] = useState<McpServer | null>(null);
    const [toolsServer, setToolsServer] = useState<McpServer | null>(null);

    const invalidate = () => {
        for (const key of ['mcp-servers', 'mcp-server-tools', 'workspace-frontagent-profile'])
            void queryClient.invalidateQueries({ queryKey: [key, ...scope] });
    };
    const { data, isLoading } = useQuery({
        queryKey: ['mcp-servers', ...scope, profileSlug],
        queryFn: () => agentIntegrationsApi.listMcpServers(profileSlug),
    });

    const createMutation = useMutation({
        mutationFn: (data: McpServerCreate) => agentIntegrationsApi.createMcpServer({ ...data, profileSlug }),
        onSuccess: () => {
            toast.success('MCP server created');
            setShowForm(false);
            invalidate();
        },
        onError: (e: any) => toast.error(e.response?.data?.detail || 'Failed to create server'),
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, data }: { id: string; data: McpServerUpdate }) =>
            agentIntegrationsApi.updateMcpServer(id, data),
        onSuccess: () => {
            toast.success('MCP server updated');
            setEditingServer(null);
            invalidate();
        },
        onError: (e: any) => toast.error(e.response?.data?.detail || 'Failed to update server'),
    });

    const deleteMutation = useMutation({
        mutationFn: (id: string) => agentIntegrationsApi.deleteMcpServer(id),
        onSuccess: () => {
            toast.success('MCP server deleted');
            invalidate();
        },
        onError: (e: any) => toast.error(e.response?.data?.detail || 'Failed to delete server'),
    });

    const googleConnection = useMutation({
        mutationFn: async ({ id, action }: { id: string; action: 'start' | 'disconnect' }) => {
            const response = await fetch('/api/provider-oauth/google-ads/' + action, {
                method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id }),
            });
            if (!response.ok) throw Error('Connection unavailable');
            const result = await response.json();
            if (action === 'start') {
                const url = new URL(result.url);
                if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth')
                    throw Error('Invalid authorization URL');
                window.location.assign(url.href);
            } else if (result.disconnected !== true) throw Error('Disconnect failed');
        },
        onSuccess: (_, input) => {
            if (input.action === 'disconnect') { invalidate(); toast.success('Google credentials removed from this installation'); }
        },
        onError: () => toast.error('Could not update the connection. Check the host OAuth settings and your permissions.'),
    });

    const testMutation = useMutation({
        mutationFn: (id: string) => agentIntegrationsApi.testMcpServer(id),
        onSuccess: (result, id) => {
            if (result.reachable) {
                toast.success(data?.mcpServers.find(server => server.id === id)?.url.startsWith('frontbase://')
                    ? 'Local handler is ready. Provider credentials were not tested.'
                    : 'MCP server is reachable');
            } else {
                toast.error('MCP server did not respond');
            }
        },
        onError: (e: any) => toast.error(e.response?.data?.detail || 'Connection test failed'),
    });

    const handleSave = (data: McpServerCreate) => {
        if (editingServer) {
            updateMutation.mutate({ id: editingServer.id, data });
        } else {
            createMutation.mutate(data);
        }
    };

    const handleDelete = async (server: McpServer) => {
        if (server.category === 'managed-cloudflare') {
            if (!confirm('Delete the Cloudflare Worker at '+server.url+' and remove this installation?')) return;
            try { await edgeAction({action:'remove',server:server.id}); invalidate(); toast.success('Worker removed'); }
            catch (e) { toast.error(e instanceof Error ? e.message : 'Could not verify removal'); }
            return;
        }
        if (confirm(`Delete MCP server "${server.name}"?`)) {
            deleteMutation.mutate(server.id);
        }
    };

    const handleTest = (server: McpServer) => {
        testMutation.mutate(server.id);
    };

    if (isLoading) {
        return (
            <div className="flex justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-purple-500" />
            </div>
        );
    }

    const servers = data?.mcpServers || [];

    return (
        <div className="space-y-4">
            <div className="flex justify-between items-center">
                <div>
                    <h3 className="text-md font-semibold text-slate-900 dark:text-white">MCP Servers</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Install built-in tools or connect external MCP servers, then grant tools to your agent.
                    </p>
                </div>
                <Button type="button" size="sm" onClick={() => { setShowForm(true); }} className="bg-purple-600 hover:bg-purple-700">
                    <Plus className="w-4 h-4 mr-1" /> Add Server
                </Button>
            </div>

            {!hideMarketplaceLink && <a href={BASE_PATH+'/marketplace?type=mcp'} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                Browse MCP marketplace <ExternalLink aria-hidden="true" className="size-4" />
            </a>}
            {servers.length === 0 ? (
                <div className="text-center py-8 border border-dashed border-slate-300 rounded-lg">
                    <Server className="w-8 h-8 mx-auto text-slate-400 mb-2" />
                    <p className="text-sm text-slate-500">No MCP servers configured</p>
                    <p className="text-xs text-slate-400 mt-1">Add a server to enable external tool sources</p>
                </div>
            ) : (
                <div className="space-y-2">
                    {servers.map((server) => (
                        <div
                            key={server.id}
                            className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                        >
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                    <span className="font-medium text-sm truncate">{server.name}</span>
                                    {server.category && (
                                        <Badge className={CATEGORY_COLORS[server.category] || CATEGORY_COLORS.utility}>
                                            {server.category}
                                        </Badge>
                                    )}
                                    {!server.isActive && (
                                        <Badge variant="outline" className="text-slate-500">Inactive</Badge>
                                    )}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                                    <code className="text-xs">{server.slug}</code>
                                    <span>•</span>
                                    <span className="truncate">{server.url}</span>
                                    <span>•</span>
                                    <span>{server.transport}</span>
                                    {server.hasAuth && (
                                        <>
                                            <span>•</span>
                                            <span className="text-green-600 flex items-center gap-1">
                                                <Check className="w-3 h-3" /> Auth configured
                                            </span>
                                        </>
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                                <AdsReview server={server} />
                                {server.authType === 'google_oauth' && <>
                                    <Button type="button" size="sm" variant="outline" disabled={googleConnection.isPending}
                                        onClick={() => {
                                            if (confirm('Continue to Google? Save any open drafts before leaving this page.'))
                                                googleConnection.mutate({ id: server.id, action: 'start' });
                                        }}>{server.hasAuth ? 'Reconnect Google' : 'Connect Google'}</Button>
                                    {server.hasAuth && <Button type="button" size="sm" variant="ghost" disabled={googleConnection.isPending}
                                        onClick={() => {
                                            if (confirm('Remove stored Google credentials from this installation? Other installations and Google account permissions are unchanged.'))
                                                googleConnection.mutate({ id: server.id, action: 'disconnect' });
                                        }}>Disconnect</Button>}
                                </>}
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    type="button" onClick={() => handleTest(server)}
                                    disabled={testMutation.isPending}
                                    title="Test connection"
                                >
                                    <Plug className="w-4 h-4" />
                                </Button>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    type="button" onClick={() => setToolsServer(server)}
                                    title="View tools"
                                >
                                    <Wrench className="w-4 h-4" />
                                </Button>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    type="button" disabled={server.category === 'managed-cloudflare'} onClick={() => setEditingServer(server)}
                                    title="Edit"
                                >
                                    <Edit className="w-4 h-4" />
                                </Button>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    type="button" onClick={() => handleDelete(server)}
                                    disabled={deleteMutation.isPending}
                                    title="Delete"
                                    className="text-red-600 hover:text-red-700"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </Button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Create/Edit Dialog */}
            <Dialog open={showForm || !!editingServer} onOpenChange={(open) => {
                if (!open) {
                    setShowForm(false);
                    setEditingServer(null);
                }
            }}>
                <DialogContent className="max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Server className="w-5 h-5 text-purple-500" />
                            {editingServer ? 'Edit MCP Server' : 'Add MCP Server'}
                        </DialogTitle>
                        <DialogDescription>
                            Choose a tool source for this workspace.
                        </DialogDescription>
                    </DialogHeader>
                    <McpServerForm
                        server={editingServer || undefined}
                        onSave={handleSave}
                        onCancel={() => {
                            setShowForm(false);
                            setEditingServer(null);
                        }}
                        saving={createMutation.isPending || updateMutation.isPending}
                    />
                </DialogContent>
            </Dialog>

            {/* Tools Dialog */}
            {toolsServer && (
                <ToolsDialog
                    server={toolsServer}
                    open={!!toolsServer}
                    onClose={() => setToolsServer(null)}
                />
            )}
        </div>
    );
}
