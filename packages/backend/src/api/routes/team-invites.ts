import type { Hono } from 'hono';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { CommunityInvite, CommunityInviteStore } from '../store.js';
import { planLimitsForCaller, principalRole, type PlanLimits } from '../plans/gates.js';
import { zInviteCreateBody } from '../zod.gen.js';

// The bearer token may only appear in the create response. Derive a stable,
// non-redeemable ID so that existing invitations can also be revoked.
async function publicInvite(invite: CommunityInvite) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(invite.token));
    const id = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    return { id, email: invite.email, role: invite.role, status: invite.status,
        created_at: invite.createdAt, expires_at: invite.expiresAt };
}

export function registerTeamInvites(
    app: Hono<{ Variables: ConsoleAuthVars }>,
    store: CommunityInviteStore,
    now: () => string,
    limitsFor: (tenant: string) => Promise<PlanLimits | null>,
    accountExists: (email:string)=>Promise<boolean>,
    projectExists: (tenant:string,id:string)=>Promise<boolean>,
) {
    const path = '/api/tenants/me/invites';
    // Apply authorization at the handler as well as the session middleware.
    const allowed = (role?: string) => ['owner', 'admin', 'tenant_admin', 'master_admin'].includes(role ?? '');

    app.get(path, async c => {
        if (!allowed(principalRole(c))) return c.json({detail:'Forbidden'},403);
        const pending = await store.pending(c.get('tenant'),now());
        return c.json({invites:await Promise.all(pending.map(publicInvite))},200,{'Cache-Control':'no-store'});
    });
    app.post(path, async c => {
        const role = principalRole(c);
        if (!allowed(role)) return c.json({detail:'Forbidden'},403);
        const parsed = zInviteCreateBody.strict().safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) return c.json({detail:'Enter a valid email and team role.'},422);
        const projectIds=parsed.data.project_ids ?? undefined;
        if (projectIds && (parsed.data.role==='admin' || !projectIds.length || projectIds.length>100 ||
            new Set(projectIds).size!==projectIds.length)) return c.json({detail:'Choose a valid set of projects.'},422);
        for (const id of projectIds ?? []) {
            if (!await projectExists(c.get('tenant'),id)) return c.json({detail:'Project unavailable.'},422);
        }
        const tenant = c.get('tenant');
        const email = parsed.data.email.toLowerCase();
        if (await accountExists(email)) return c.json({detail:'This invitation cannot be created.'},409);
        const limit = (await planLimitsForCaller(limitsFor, tenant, role))?.team_members;
        const invite = await store.reserve(tenant,{email,role:parsed.data.role,projectIds},now(),typeof limit === 'number' ? limit : -1);
        if (!invite) {
            if ((await store.pending(tenant,now())).some(existing => existing.email === email)) {
                return c.json({detail:'An invitation is already pending for this address.'},409);
            }
            return c.json({detail:'limit_exceeded',limit:'team_members'},402);
        }
        const link = '/admin/accept-invite?token=' + encodeURIComponent(invite.token);
        return c.json({success:true,invite:await publicInvite(invite),link},201,{'Cache-Control':'no-store'});
    });
    app.delete(path + '/:invite_id', async c => {
        if (!allowed(principalRole(c))) return c.json({detail:'Forbidden'},403);
        const tenant = c.get('tenant');
        const pending = await store.pending(tenant,now());
        const id = c.req.param('invite_id');
        for (const invite of pending) {
            if ((await publicInvite(invite)).id === id && await store.revoke(tenant,invite)) return c.json({success:true});
        }
        return c.json({detail:'Pending invitation not found.'},404);
    });
}
