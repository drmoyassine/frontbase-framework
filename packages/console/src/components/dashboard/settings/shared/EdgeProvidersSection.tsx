import {AccountGrid,AccountMenu} from './AccountGrid';
import {savedTiles,type CapabilityKey} from './accountCatalog';
import {DropdownMenuItem,DropdownMenuSeparator} from '@/components/ui/dropdown-menu';
import React, { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Plus, Trash2, Loader2, Shield, Server, Zap, ChevronDown, ChevronRight, Database, CheckCircle2, XCircle, Table, Copy } from 'lucide-react';
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
    AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
    AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useEdgeProviders, edgeInfrastructureApi, type EdgeProviderAccount } from '@/hooks/useEdgeInfrastructure';
import { API_BASE, PROVIDER_ICONS } from './edgeConstants';
import { useQueryClient } from '@tanstack/react-query';
import { datasourcesApi } from '@/modules/dbsync/api';

import { ConnectProviderDialog } from './ConnectProviderDialog';
import { KaggleDeployments } from './KaggleDeployments';

import {ReportingHealth} from '../../TrafficIntelligence';
import {Capability,Services,accountCards,ConnectionUsage} from './AccountCapabilities';
import {useReportingCapabilities} from '../../TrafficIntelligence';
import {reportingProviders} from '../../reportingCatalog';
import {GoogleReporting, type GoogleHint} from '../../GoogleReporting';

export function EdgeProvidersSection({target,setup=false,google}:{target?:string;setup?:boolean;google?:GoogleHint}={}) {
    const { data: providers = [], isLoading, isError, refetch } = useEdgeProviders();
    const reports=useReportingCapabilities(setup);
    const {status,ready,busy}=reports;
    const [expanded,expand]=useState<string|undefined>(google?'google':target!==undefined||setup?'return':undefined);
    const accounts=providers.filter(p=>p.provider==='cloudflare'&&p.is_active);
    const saved=(id?:string)=>accounts.find(p=>p.id===id);
    const linked=saved(status.connection);
    const dedicated=!!status.host&&!status.connection;
    const fallback=!accounts.length||dedicated||!!status.host&&!linked;
    const [choice,choose]=useState<string>();
    const grouped=accountCards(providers,linked?.id,choice??target);
    const firstCloud=grouped.find(g=>g.primary.provider==='cloudflare'&&g.primary.is_active)?.primary;
    const selected=expanded==='return'?(linked?.id??(target?saved(target)?.id:fallback?'token':firstCloud?.id)):expanded;
    const [view,setView]=useState<string|null>();
    const tiles=savedTiles(grouped.map(g=>g.primary),status);
    const current=view===undefined?selected:view;
    const detail=current==='token'||grouped.some(g=>g.members.some(m=>m.id===current))?current:null;
    const [deploymentAccount,setDeploymentAccount]=useState<string>();
    const [removal,setRemoval]=useState<EdgeProviderAccount>();
    function openAccount(id:string,cap?:CapabilityKey){
        setConnectDialogOpen(false);
        choose(id);
        setView(id);
        expand(cap==='analytics'||id==='token'||id==='google'?id:undefined);
    }
    const health=(provider:'cloudflare'|'google')=>ready&&<ReportingHealth key={JSON.stringify(status)} status={status} provider={provider}/>;
    const row=(id:string,label:string,state:string,action:string,body:React.ReactNode)=>
        <Capability title={label} state={ready?state:busy?'Checking…':'Status unavailable'} action={action}
          expanded={selected===id} disabled={busy||!ready} toggle={()=>{setView(detail);expand(selected===id?undefined:id)}}>
          {ready&&body}
        </Capability>;
    function analytics(p:EdgeProviderAccount){
        if(p.provider!=='cloudflare'||!p.is_active)return null;
        if(status.host&&linked?.id!==p.id)return <p className="border-t px-4 py-3 text-sm text-muted-foreground">
            Analytics · Reports use {linked?'connection '+linked.id.slice(-8):dedicated?'a read-only token':'an unavailable connection'}.
            <button type="button" className="ml-2 underline" onClick={()=>openAccount(linked?.id??'token','analytics')}>View reporting source</button>
        </p>;
        const state=status.host?(status.reconnect?'Reconnect required':'Linked · '+status.host):
          p.provider_metadata?.grants?.includes('Analytics')?'Granted · Not linked':'Not linked';
        return <>
            {row(p.id,reportingProviders.cloudflare.capability,state,status.reconnect?'Reconnect':status.host?'Manage':'Configure',reports.cloudflare(p.id))}
            {!status.host&&firstCloud===p&&
                row('token','Read-only token','Optional','Configure',reports.cloudflare(undefined,true))}
        </>;
    }
    const queryClient = useQueryClient();
    const [connectDialogOpen, setConnectDialogOpen] = useState(false);
    const [sheetsDialogOpen, setSheetsDialogOpen] = useState(false);

    // Edit provider state
    const [editProvider, setEditProvider] = useState<EdgeProviderAccount | null>(null);

    // Re-test state for existing providers
    const [retestingId, setRetestingId] = useState<string | null>(null);
    const [retestResults, setRetestResults] = useState<Record<string, { success: boolean; detail: string }>>({});

    // Turso account expansion + per-DB management
    const [expandedAccounts, setExpandedAccounts] = useState<Record<string, boolean>>({});
    const [tursoTestingDb, setTursoTestingDb] = useState<string | null>(null);
    const [tursoDbResults, setTursoDbResults] = useState<Record<string, { success: boolean; detail: string }>>({});
    const [tursoDatabases, setTursoDatabases] = useState<Record<string, any[]>>({});

    // Google Sheets add-on connect flow
    const [sheetsConnect, setSheetsConnect] = useState<{
        loading: boolean;
        token?: string;
        installUrl?: string;
        polling?: boolean;
        error?: string;
    }>({ loading: false });
    const sheetsPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const stopSheetsPoll = () => {
        if (sheetsPollRef.current) {
            clearInterval(sheetsPollRef.current);
            sheetsPollRef.current = null;
        }
    };
    useEffect(() => () => stopSheetsPoll(), []);

    const startSheetsConnect = async () => {
        setSheetsConnect({ loading: true, error: undefined });
        stopSheetsPoll();
        try {
            const res = await datasourcesApi.issueSheetsConnect();
            const { token, addonInstallUrl } = res.data;
            setSheetsConnect({ loading: false, token, installUrl: addonInstallUrl, polling: true });

            let attempts = 0;
            const maxAttempts = Math.floor((13 * 60 * 1000) / 2500);
            sheetsPollRef.current = setInterval(async () => {
                attempts += 1;
                if (attempts > maxAttempts) {
                    stopSheetsPoll();
                    setSheetsConnect((s) => ({ ...s, polling: false, error: 'Timed out waiting for the add-on. Retry with a new code.' }));
                    return;
                }
                try {
                    const s = await datasourcesApi.sheetsConnectStatus(token);
                    if (s.data?.connected && s.data.accountId) {
                        stopSheetsPoll();
                        queryClient.invalidateQueries({ queryKey: ['edge-providers'] });
                        setSheetsDialogOpen(false);
                        setSheetsConnect({ loading: false });
                    }
                } catch {
                    /* transient — keep polling */
                }
            }, 2500);
        } catch (e: any) {
            setSheetsConnect({ loading: false, error: e?.response?.data?.detail || e.message || 'Failed to issue connect code' });
        }
    };

    // Discover databases only when the account is opened.
    useEffect(() => {
        providers.filter(p => p.id===detail && p.provider === 'turso').forEach(async (p) => {
            if (!tursoDatabases[p.id]) {
                try {
                    const res = await fetch(`${API_BASE}/api/edge-providers/discover-by-account/${p.id}`, { method: 'POST' });
                    const data = await res.json();
                    if (data.success) {
                        setTursoDatabases(prev => ({ ...prev, [p.id]: data.resources || [] }));
                    } else {
                        setTursoDatabases(prev => ({ ...prev, [p.id]: [] }));
                    }
                } catch {
                    setTursoDatabases(prev => ({ ...prev, [p.id]: [] }));
                }
            }
        });
    }, [providers,detail]);

    const handleRetest = async (providerId: string) => {
        setRetestingId(providerId);
        setRetestResults(prev => { const n = { ...prev }; delete n[providerId]; return n; });
        try {
            const res = await fetch(`${API_BASE}/api/edge-providers/retest/${providerId}`, {
                method: 'POST',
            });
            const data = await res.json();
            setRetestResults(prev => ({ ...prev, [providerId]: data }));
        } catch (e: any) {
            setRetestResults(prev => ({
                ...prev,
                [providerId]: { success: false, detail: e.message || 'Connection test failed' },
            }));
        } finally {
            setRetestingId(null);
        }
    };

    const handleDelete = async (id: string) => {
        try {
            await edgeInfrastructureApi.deleteProvider(id);
            await refetch();
        } catch (e: any) {
            alert(e.message);
        }
    };

    const protectedSource=(p:EdgeProviderAccount)=>p.provider==='cloudflare'&&(!ready||busy||status.connection===p.id);
    function actions(p:EdgeProviderAccount){
        return <>
            {p.provider==='kaggle'&&<DropdownMenuItem onSelect={()=>setDeploymentAccount(p.id)}>Model deployments</DropdownMenuItem>}
            {p.provider!=='turso'&&<>
                <DropdownMenuItem onSelect={()=>setEditProvider(p)}>
                    {p.provider_metadata?.identity_group?'Reconnect account':'Edit credentials'}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={retestingId===p.id} onSelect={()=>{
                    openAccount(p.id);
                    void handleRetest(p.id);
                }}>Test connection</DropdownMenuItem>
            </>}
            <DropdownMenuSeparator/>
            <DropdownMenuItem disabled={protectedSource(p)} className="text-destructive"
                onSelect={()=>setRemoval(p)}>Remove connection</DropdownMenuItem>
        </>;
    }
    function tileActions(id:string){
        const group=grouped.find(g=>g.primary.id===id);
        if(!group)return null;
        return <>
            {group.primary.provider==='cloudflare'&&<DropdownMenuItem onSelect={()=>openAccount(id)}>
                Review permissions and usage
            </DropdownMenuItem>}
            {group.members.length===1?actions(group.primary):<DropdownMenuItem onSelect={()=>openAccount(id)}>
                Manage connections ({group.members.length})
            </DropdownMenuItem>}
        </>;
    }

    return (
        <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-4">
                <div>
                    <CardTitle>Connected Accounts</CardTitle>
                    <CardDescription>Select an account to review access and services.</CardDescription>
                </div>
                <div className="flex gap-2">
                    <Button size="sm" onClick={() => setConnectDialogOpen(true)}>
                        <Plus className="w-4 h-4 mr-2" /> Add account
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy||isLoading}
                        onClick={()=>{void refetch();void reports.refresh()}}>Refresh accounts</Button>
                </div>
                <ConnectProviderDialog
                    open={connectDialogOpen}
                    accounts={{saved:tiles,linkedCloudflare:!!linked,open:openAccount,sheets:()=>{setConnectDialogOpen(false);setSheetsDialogOpen(true)}}}
                    onOpenChange={setConnectDialogOpen}
                    onConnected={() => {
                        refetch();
                    }}
                />

                {/* Google Sheets Add-on Connect Dialog */}
                <Dialog open={sheetsDialogOpen} onOpenChange={setSheetsDialogOpen}>
                    <DialogContent className="max-w-md">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                                <Table className="w-5 h-5" />
                                Connect Google Sheets
                            </DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4 py-4">
                            {!sheetsConnect.token ? (
                                <>
                                    <p className="text-sm text-gray-600 dark:text-gray-300">
                                        Install the Frontbase add-on, paste a one-time code, click Configure — no copy-pasting Apps Script or secrets.
                                    </p>
                                    {sheetsConnect.error && (
                                        <p className="text-xs text-red-600 bg-red-50 dark:bg-red-900/20 p-2 rounded">{sheetsConnect.error}</p>
                                    )}
                                    <Button
                                        onClick={startSheetsConnect}
                                        disabled={sheetsConnect.loading}
                                        className="w-full"
                                    >
                                        {sheetsConnect.loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Zap className="w-4 h-4 mr-2" />}
                                        Get connect code
                                    </Button>
                                </>
                            ) : (
                                <>
                                    <ol className="text-sm text-gray-700 dark:text-gray-300 space-y-2 list-decimal list-inside">
                                        <li>
                                            Open the add-on in your Google Sheet
                                            {sheetsConnect.installUrl && (
                                                <a href={sheetsConnect.installUrl} target="_blank" rel="noreferrer" className="text-blue-600 dark:text-blue-400 underline ml-1">(install link)</a>
                                            )}
                                        </li>
                                        <li>In the add-on, paste this code and click <span className="font-semibold">Configure</span>:</li>
                                    </ol>
                                    <div className="flex gap-2">
                                        <code className="flex-1 px-3 py-2 bg-gray-100 dark:bg-gray-800 rounded-lg font-mono text-sm break-all select-all">
                                            {sheetsConnect.token}
                                        </code>
                                        <button
                                            onClick={() => navigator.clipboard.writeText(sheetsConnect.token!)}
                                            className="px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                                            title="Copy code"
                                        >
                                            <Copy className="w-4 h-4" />
                                        </button>
                                    </div>
                                    {sheetsConnect.polling ? (
                                        <p className="text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting for the add-on…
                                        </p>
                                    ) : (
                                        <button onClick={startSheetsConnect} className="text-sm text-emerald-700 dark:text-emerald-300 underline">Get a new code</button>
                                    )}
                                    {sheetsConnect.error && <p className="text-xs text-red-600 mt-2">{sheetsConnect.error}</p>}
                                </>
                            )}
                        </div>
                    </DialogContent>
                </Dialog>
                <ConnectProviderDialog
                    open={!!editProvider}
                    onOpenChange={(o) => { if (!o) setEditProvider(null); }}
                    editProvider={editProvider}
                    onConnected={() => {
                        refetch();
                        setEditProvider(null);
                    }}
                />
            </CardHeader>
            <CardContent className="min-w-0 space-y-3">
                {reports.message&&<p role="status" className="text-sm">{reports.message}</p>}
                {isError&&<p role="alert">Unable to load saved accounts. Refresh accounts to retry.</p>}
                {target&&!isLoading&&!saved(target)&&<p role="alert">The selected account is unavailable. Choose a saved connection.</p>}
                {deploymentAccount&&<KaggleDeployments account={deploymentAccount} close={()=>setDeploymentAccount(undefined)}/>}
                {removal&&<AlertDialog open onOpenChange={o=>{if(!o)setRemoval(undefined)}}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Remove {removal.name} · {removal.id.slice(-8)}?</AlertDialogTitle>
                            <AlertDialogDescription>{removal.provider==='turso'
                                ? 'This will remove all registered Turso databases and their credentials from Frontbase.'
                                : 'This removes the credentials from Frontbase. Deployed engines will continue to run, but Frontbase will no longer be able to update them with this connection.'}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction disabled={protectedSource(removal)} onClick={()=>void handleDelete(removal.id)}>Remove</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>}
                {isLoading ? <div className="flex justify-center p-6"><Loader2 className="size-6 animate-spin"/></div> :
                    !detail ? <AccountGrid tiles={tiles} open={openAccount} actions={tileActions}/> :
                    <Button size="sm" variant="ghost" onClick={()=>{setView(null);expand(undefined);choose(undefined)}}>
                        <ArrowLeft className="mr-2 size-4"/>All accounts
                    </Button>}
                {detail&&<div className="space-y-3">
                    {grouped.filter(g=>g.members.some(m=>m.id===detail)).map(({primary:p,members}) => {
                        const Icon = PROVIDER_ICONS[p.provider] || Server;
                            const testState = retestResults[p.id];
                            const hasCredentials = (p as any).has_credentials;
                            const isTurso = p.provider === 'turso';
                            const isExpanded = expandedAccounts[p.id] ?? isTurso;
                            const childDbs: any[] = tursoDatabases[p.id] || [];

                            // Auto-fetch Turso child databases on first expand
                            const handleToggle = async () => {
                                const newExpanded = !isExpanded;
                                setExpandedAccounts(prev => ({ ...prev, [p.id]: newExpanded }));
                                if (newExpanded && isTurso && !tursoDatabases[p.id]) {
                                    try {
                                        const res = await fetch(`${API_BASE}/api/edge-providers/discover-by-account/${p.id}`, { method: 'POST' });
                                        const data = await res.json();
                                        if (data.success) {
                                            setTursoDatabases(prev => ({ ...prev, [p.id]: data.resources || [] }));
                                        }
                                    } catch { /* silent */ }
                                }
                            };

                            // Test a specific Turso DB
                            const handleTestTursoDb = async (dbId: string) => {
                                setTursoTestingDb(dbId);
                                try {
                                    const res = await fetch(`${API_BASE}/api/edge-providers/${p.id}/turso-databases/${dbId}/test`, { method: 'POST' });
                                    const data = await res.json();
                                    setTursoDbResults(prev => ({ ...prev, [dbId]: data }));
                                    // Refresh to update test_ok badges
                                    const discRes = await fetch(`${API_BASE}/api/edge-providers/discover-by-account/${p.id}`, { method: 'POST' });
                                    const discData = await discRes.json();
                                    if (discData.success) setTursoDatabases(prev => ({ ...prev, [p.id]: discData.resources || [] }));
                                } catch (e: any) {
                                    setTursoDbResults(prev => ({ ...prev, [dbId]: { success: false, detail: e.message } }));
                                } finally {
                                    setTursoTestingDb(null);
                                }
                            };

                            // Delete a specific Turso DB
                            const handleDeleteTursoDb = async (dbId: string) => {
                                try {
                                    await fetch(`${API_BASE}/api/edge-providers/${p.id}/turso-databases/${dbId}`, { method: 'DELETE' });
                                    setTursoDatabases(prev => ({
                                        ...prev,
                                        [p.id]: (prev[p.id] || []).filter(d => d.id !== dbId),
                                    }));
                                } catch { /* silent */ }
                            };

                            return (
                                <div key={p.id} className="border rounded-lg bg-card hover:border-primary/50 transition-colors">
                                    <div className="flex flex-wrap items-center justify-between gap-2 p-4">
                                        <div className="flex min-w-0 items-center gap-3">
                                            {isTurso ? (
                                                <button onClick={handleToggle} className="w-10 h-10 rounded-md bg-muted flex items-center justify-center hover:bg-muted/80 transition-colors">
                                                    {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                                                </button>
                                            ) : (
                                                <div className="w-10 h-10 rounded-md bg-muted flex items-center justify-center">
                                                    <Icon className="w-5 h-5" />
                                                </div>
                                            )}
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <h4 className="break-words font-medium text-sm">{p.name}</h4>
                                                    {p.is_active && <Badge variant="secondary" className="bg-green-500/10 text-green-500 hover:bg-green-500/20">Saved</Badge>}
                                                    {hasCredentials && (
                                                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 gap-0.5 border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
                                                            <Shield className="w-2.5 h-2.5" /> Encrypted
                                                        </Badge>
                                                    )}
                                                    {isTurso && childDbs.length > 0 && (
                                                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4">
                                                            {childDbs.length} {childDbs.length === 1 ? 'database' : 'databases'}
                                                        </Badge>
                                                    )}
                                                </div>
                                                <p className="text-xs text-muted-foreground capitalize mt-0.5">{p.provider === 'malware_scanner' ? 'Malware scanner' : p.provider}</p>

                                                {testState && p.provider!=='cloudflare' && (
                                                    <div className={`flex items-center gap-1 mt-1 text-[11px] ${testState.success ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
                                                        }`}>
                                                        {testState.success
                                                            ? <CheckCircle2 className="w-3 h-3" />
                                                            : <XCircle className="w-3 h-3" />
                                                        }
                                                        <span>{testState.detail}</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    {p.provider!=='cloudflare'&&<AccountMenu name={p.name}>{actions(p)}</AccountMenu>}
                                    </div>

                                    <Services account={p}/>
                                    {analytics(p)}
                                    {linked?.id===p.id&&health('cloudflare')}
                                    {p.provider==='cloudflare'&&(
                                        <details open className="border-t text-sm">
                                            <summary className="cursor-pointer px-4 py-3 text-muted-foreground hover:text-foreground">
                                                Connection details{members.length>1?' ('+members.length+')':''}
                                            </summary>
                                            <p className="px-4 pb-2 text-xs text-muted-foreground">
                                                {members.length>1&&'Same Cloudflare account. '}Permissions above reflect the selected connection at sign-in. Reconnecting updates only that connection.
                                            </p>
                                            {[p,...members.filter(m=>m.id!==p.id)].map(m=>(
                                                <div className="border-t px-4 py-2" key={m.id}>
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="space-y-1">
                                                            <p className="font-medium">{m.id.slice(-8)} · {m.id===linked?.id?'Reporting source':!m.is_active?'Inactive':m.id===p.id?'Selected':'Additional connection'}</p>
                                                            <p className="text-xs text-muted-foreground">{m.provider_metadata?.grants?.join(', ')||'Permissions unverified'}</p>
                                                            <ConnectionUsage id={m.id}/>
                                                            {ready&&!busy&&!status.host&&m.is_active&&m!==p&&
                                                                <button type="button" className="text-xs underline" onClick={()=>{openAccount(m.id,'analytics')}}>Set up reporting with this connection</button>}
                                                        </div>
                                                        <AccountMenu name={m.id.slice(-8)}>{actions(m)}</AccountMenu>
                                                    </div>
                                                    {retestResults[m.id]&&<p role="status">{retestResults[m.id]?.detail}</p>}
                                                </div>
                                            ))}
                                        </details>
                                    )}
                                    {/* Turso: child databases list */}
                                    {isTurso && isExpanded && (
                                        <div className="border-t px-4 pb-4 pt-3 space-y-2">
                                            {childDbs.length === 0 && !tursoDatabases[p.id] && (
                                                <p className="text-xs text-muted-foreground">Loading databases...</p>
                                            )}
                                            {childDbs.map(d => {
                                                const dbTest = tursoDbResults[d.id];
                                                return (
                                                    <div key={d.id} className="flex items-center justify-between py-2 px-3 rounded-md bg-muted/30 border border-transparent hover:border-muted-foreground/20">
                                                        <div className="flex items-center gap-2">
                                                            <Database className="w-3.5 h-3.5 text-muted-foreground" />
                                                            <div>
                                                                <span className="text-sm font-medium">{d.name}</span>
                                                                <span className="text-xs text-muted-foreground ml-2">{d.db_url}</span>
                                                            </div>
                                                            {d.test_ok === true && <CheckCircle2 className="w-3 h-3 text-green-500" />}
                                                            {d.test_ok === false && <XCircle className="w-3 h-3 text-red-500" />}
                                                            {dbTest && (
                                                                <span className={`text-[11px] ${dbTest.success ? 'text-green-600' : 'text-red-600'}`}>
                                                                    {dbTest.detail}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex items-center gap-1">
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7 text-muted-foreground hover:text-primary"
                                                                disabled={tursoTestingDb === d.id}
                                                                onClick={() => handleTestTursoDb(d.id)}
                                                                title="Test database"
                                                            >
                                                                {tursoTestingDb === d.id
                                                                    ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                                    : <Zap className="w-3.5 h-3.5" />
                                                                }
                                                            </Button>
                                                            <AlertDialog>
                                                                <AlertDialogTrigger asChild>
                                                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive">
                                                                        <Trash2 className="w-3.5 h-3.5" />
                                                                    </Button>
                                                                </AlertDialogTrigger>
                                                                <AlertDialogContent>
                                                                    <AlertDialogHeader>
                                                                        <AlertDialogTitle>Remove Database?</AlertDialogTitle>
                                                                        <AlertDialogDescription>
                                                                            Remove "{d.name}" from this Turso account? This only removes the reference — the actual database on Turso is not affected.
                                                                        </AlertDialogDescription>
                                                                    </AlertDialogHeader>
                                                                    <AlertDialogFooter>
                                                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                                        <AlertDialogAction onClick={() => handleDeleteTursoDb(d.id)} className="bg-destructive hover:bg-destructive/90">
                                                                            Remove
                                                                        </AlertDialogAction>
                                                                    </AlertDialogFooter>
                                                                </AlertDialogContent>
                                                            </AlertDialog>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                            {childDbs.length === 0 && tursoDatabases[p.id] && (
                                                <p className="text-xs text-muted-foreground">No databases yet. Use "Add account → Turso" to add one.</p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                }
                {detail==='token'&&<div className="rounded-lg border bg-card">
                    <h4 className="px-4 py-3 text-sm font-medium">{reportingProviders.cloudflare.name} · Reporting only</h4>
                    {health('cloudflare')}
                    {row('token',accounts.length&&!status.host?'Read-only token':'Analytics',
                      status.host?(status.reconnect?'Reconnect required':'Linked · '+status.host):'Not linked',
                      status.host?'Manage':'Configure',reports.cloudflare(undefined,!status.host&&view==='token'))}
                </div>}
                <Dialog open={current==='google'} onOpenChange={open=>{
                    if(!open){setView(null);expand(undefined);choose(undefined)}
                }}>
                    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                                <span aria-hidden><PROVIDER_ICONS.google className="size-6"/></span>
                                Google Analytics &amp; Search Console
                            </DialogTitle>
                            <DialogDescription className="sr-only">Manage access to Google reports.</DialogDescription>
                        </DialogHeader>
                        {health('google')}
                        {ready?<GoogleReporting status={status} hint={google} busy={busy} refresh={reports.refresh}/>:
                          busy?<p role="status">Checking reporting access…</p>:
                          <div role="alert">Reporting status unavailable. <Button variant="link" onClick={()=>void reports.refresh()}>Try again</Button></div>}
                    </DialogContent>
                </Dialog>
            </CardContent>
        </Card>
    );
}
