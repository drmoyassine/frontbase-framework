/** Cloud team members and single-use invitations for the current tenant. */
import { useWorkspaceProjects } from './WorkspaceProjects';
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Mail, X, UserPlus } from 'lucide-react';
import { tenantTeamApi } from '@/services/tenantTeamApi';
import { STALE } from '@/lib/queryCache';
import { tenantPlanApi } from '@/services/tenantPlanApi';
import { useAuthStore } from '@/stores/auth';
import { toast } from 'sonner';

const UNLIMITED = -1;

export const TenantTeamPanel: React.FC = () => {
    const user = useAuthStore(s => s.user);
    if (!user || !['owner','admin','tenant_admin','master'].includes(user.role ?? '')) {
        return <p className="text-sm text-muted-foreground">Only workspace owners and administrators can manage invitations.</p>;
    }
    return <TeamInvitations key={JSON.stringify([user.tenant_slug,user.id,user.role])} tenant={user.tenant_slug} />;
};

function TeamInvitations({tenant}: {tenant?: string}) {
    const queryClient = useQueryClient();
    const projects = useWorkspaceProjects().data?.projects ?? [];
    const [access,setAccess] = useState<string[]>(['default']);
    const [created, setCreated] = useState<{id:string; link:string; email:string} | null>(null);

    const [email, setEmail] = useState('');
    const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');

    const { data: invitesData, isLoading, isError } = useQuery({
        queryKey: ['tenant-invites',tenant],
        queryFn: () => tenantTeamApi.listInvites(),
        gcTime: 0,
    });
    const { data: planData } = useQuery({
        queryKey: ['my-plan'],
        queryFn: () => tenantPlanApi.getMyPlan(),
        staleTime: STALE.DEFAULT,
    });

    const invites = invitesData?.invites ?? [];
    const seatLimit = typeof planData?.limits?.team_members === 'number' ? planData.limits.team_members as number : undefined;
    const membersUsed = planData?.usage?.team_members ?? 0;
    const seatsUsed = membersUsed + invites.length;
    const isFull = seatLimit !== undefined && seatLimit !== UNLIMITED && seatsUsed >= seatLimit;

    const refresh = () => {
        queryClient.invalidateQueries({ queryKey: ['tenant-invites'] });
        queryClient.invalidateQueries({ queryKey: ['my-plan'] });
    };

    const inviteMutation = useMutation({
        mutationFn: () => tenantTeamApi.createInvite(email.trim().toLowerCase(), inviteRole,
            projects.length>1 && inviteRole!=='admin' ? access : undefined),
        onSuccess: ({invite,link}) => {
            setCreated({id:invite.id,email:invite.email,link:new URL(link, window.location.origin).href});
            setEmail('');
            refresh();
        },
        onError: (e: any) => toast.error(e.response?.status === 402 ? 'Your workspace has no available seats.'
            : typeof e.response?.data?.detail === 'string' ? e.response.data.detail : 'Could not create invitation.'),
        gcTime: 0,
    });
    const revokeMutation = useMutation({
        mutationFn: (id: string) => tenantTeamApi.revokeInvite(id),
        onSuccess: (_,id) => {
            setCreated(current => current?.id === id ? null : current);
            toast.success('Invitation revoked');
            refresh();
        },
        onError: (e: any) => toast.error(e.response?.data?.detail || 'Failed to revoke'),
    });

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><UserPlus className="h-5 w-5" />Team Members</CardTitle>
                    <CardDescription>
                        Invite teammates to your workspace.
                        {seatLimit !== undefined && (
                            <span className="ml-1">
                                {seatLimit === UNLIMITED
                                    ? 'Unlimited seats on your plan.'
                                    : `${seatsUsed} of ${seatLimit} seats used (members + pending invites).`}
                            </span>
                        )}
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                    <form
                        onSubmit={(e) => { e.preventDefault(); if (email.trim()) inviteMutation.mutate(); }}
                        className="flex flex-col gap-3"
                    >
                        {projects.length>1 && inviteRole!=='admin' &&
                            <fieldset className="flex flex-wrap gap-3 text-sm">
                                <legend className="mb-2 font-medium">Project access</legend>
                                {projects.map(p=><label key={p.id} className="flex items-center gap-2">
                                    <input type="checkbox" checked={access.includes(p.id)}
                                        onChange={e=>setAccess(e.target.checked?[...access,p.id]:access.filter(x=>x!==p.id))}/>
                                    {p.name}
                                </label>)}
                            </fieldset>}
                        <div className="flex flex-col sm:flex-row gap-2">
                            <Input
                                type="email" aria-label="Teammate email" placeholder="teammate@company.com" value={email}
                                onChange={(e) => setEmail(e.target.value)} required className="flex-1"
                                disabled={isFull}
                            />
                            <select
                                aria-label="Team role" value={inviteRole} onChange={e => setInviteRole(e.target.value as typeof inviteRole)} disabled={isFull}
                                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                            >
                                <option value="admin">Admin</option>
                                <option value="editor">Editor</option>
                                <option value="viewer">Viewer</option>
                            </select>
                            <Button type="submit" disabled={isFull || inviteMutation.isPending || !email.trim() || (projects.length>1 && inviteRole!=='admin' && !access.length)}>
                                {inviteMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create invite link'}
                            </Button>
                        </div>
                    </form>
                    {isFull && (
                        <p className="text-sm text-amber-600">
                            You've used all your seats. Upgrade your plan or revoke a pending invite to add more.
                        </p>
                    )}
                    {created && (
                        <div className="rounded-lg border p-3 space-y-2">
                            <p className="text-sm">Share this one-time link privately with <strong>{created.email}</strong>. It expires in 7 days.</p>
                            <div className="flex flex-wrap gap-2">
                                <Input readOnly aria-label="Invitation link" value={created.link} onFocus={e => e.target.select()} className="flex-1 min-w-40" />
                                <Button variant="outline" onClick={async () => {
                                    try {
                                        await navigator.clipboard.writeText(created.link);
                                        toast.success('Invitation link copied');
                                    } catch { toast.error('Select and copy the link manually.'); }
                                }}>Copy link</Button>
                                <Button variant="ghost" onClick={() => setCreated(null)}>Dismiss</Button>
                            </div>
                        </div>
                    )}

                    <div>
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Pending invites</p>
                        {isLoading ? (
                            <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
                        ) : isError ? (
                            <p role="alert" className="text-sm text-destructive">Could not load pending invitations.</p>
                        ) : invites.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No pending invites.</p>
                        ) : (
                            <ul className="divide-y divide-border rounded-lg border border-border">
                                {invites.map((inv) => (
                                    <li key={inv.id} className="flex items-center justify-between px-4 py-2.5">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
                                            <span className="truncate text-sm">{inv.email}</span>
                                            <span className="text-xs text-muted-foreground uppercase">{inv.role}</span>
                                        </div>
                                        <Button variant="ghost" size="sm" onClick={() => revokeMutation.mutate(inv.id)}
                                            disabled={revokeMutation.isPending}>
                                            <X className="w-4 h-4 mr-1" />Revoke
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
