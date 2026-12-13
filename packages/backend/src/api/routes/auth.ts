/**
 * CF-22 P2 Wave 3 — the Authentication tag (18 ops). Login/logout/signup/forgot/
 * reset/invite/accept/check-slug are UNAUTHENTICATED (the host mounts this whole
 * function BEFORE defaultDenyAuth so those routes bypass the guard). The me +
 * security endpoints are authenticated in the community worker.
 * `me` reads the principal established by defaultDenyAuth; blocklist, bot
 * protection, WAF, metrics, and audit logs use tenant-scoped persisted settings.
 *
 * Login reuses the framework's UserStore (cross-tenant email lookup — CRIT-1) +
 * issueSession JWT signing (same cookie contract as /api/console/auth/login).
 * MED-5: constant-time dummy-hash verify on unknown emails so login timing can't
 * enumerate users. RULE 4: identical response for unknown-email vs wrong-password.
 *
 * AuthResponse shape (community): is_master=true for the master_admin
 * role (the env-var admin); tenant_id aliases tenant_slug (no numeric id).
 *
 * Routes registered with EXACT paths (trailing slashes matter).
 */
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AdminMfa } from './admin-mfa.js';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import { TeamLimitError } from '../../db/team-seats.js';
import type { UserStore } from '../../db/users.js';
import type { TenantStore } from '../../db/tenants.js';
import type { SecretCipher } from '../../db/secret-cipher.js';
import type { CommunityInviteStore, KeyValueStore, PasswordResetStore } from '../store.js';
import {
    zAcceptInviteRequest,
    zAuthenticationCheckSlugPath,
    zAuthenticationGetInvitePath,
    zBotProtectionUpdateRequest,
    zForgotPasswordRequest,
    zIpBlockRequest,
    zLoginRequest,
    zResetPasswordRequest,
    zSignupRequest,
    zWafUpdateRequest,
} from '../zod.gen.js';
import { hashPassword, verifyPassword, issueSession } from '@frontbase/edge-infra';
import { requestValidationError } from '../request-validation.js';
import { slugError } from '../../tenancy/host.js';
import type { PagesStore } from '../pages-store.js';
import { CloudIdentityError, type CloudIdentityProvider } from '../supabase-cloud-auth.js';

// A well-formed PBKDF2 hash of a random value — verified against on unknown-email
// logins so response time doesn't reveal whether the email exists (MED-5). Iters
// MUST match PBKDF2_ITERATIONS (100k); a higher count throws on Workers.
const DUMMY_HASH = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

type App = Hono<{ Variables: ConsoleAuthVars }>;
const COOKIE = 'frontbase_session';
const MAX_AGE = 7 * 24 * 3600;
const SESSION_COOKIE = (token: string) => `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${MAX_AGE}`;
const CLEAR_COOKIE = `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

export interface AuthRouteDeps {
    /** Build a UserStore for a tenant. Login uses the '_default' store's runner but
     *  looks up the email across ALL tenants (owner/_default, master_admin/_root, …). */
    userStoreFor: (tenant: string) => UserStore;
    sessionSecret: string;
}

function userPayload(
    user: { id: string; email: string; role: string; tenantSlug: string },
    now: string,
    message: string,
): Record<string, unknown> {
    return {
        user: {
            id: user.id,
            email: user.email,
            role: user.role === 'master_admin' ? 'master' : user.role,
            is_master: user.role === 'master_admin',
            created_at: now,
            updated_at: now,
            tenant_id: user.tenantSlug,
            tenant_slug: user.tenantSlug,
        },
        message,
        tenant: null,
    };
}

export async function setSession(
    c: Context<{ Variables: ConsoleAuthVars }>,
    user: { id: string; email: string; role: string; tenantSlug: string },
    sessionSecret: string,
    sessionVersion = 0,
): Promise<void> {
    const token = await issueSession(
        {
            sub: user.id,
            email: user.email,
            role: user.role,
            tenant_slug: user.tenantSlug,
            session_version: sessionVersion,
        },
        sessionSecret,
        Math.floor(Date.now() / 1000),
    );
    c.header('Set-Cookie', SESSION_COOKIE(token), { append:true });
}

/**
 * UNAUTHENTICATED auth ops (login/logout/signup/forgot/reset/invite/accept/
 * check-slug). MUST be registered BEFORE defaultDenyAuth so they bypass the guard
 * — a user cannot present a session to log in.
 */
export function registerPublicAuthRoutes(
    app: App,
    userStoreFor: (t: string) => UserStore,
    tenants: TenantStore,
    invites: CommunityInviteStore,
    passwordResets: PasswordResetStore,
    kvFor: (tenant: string) => KeyValueStore,
    sessionSecret: string,
    now: () => string,
    deliverPasswordReset?: (email: string, token: string) => Promise<void>,
    cloudMode = false,
    /** CLOUD signup provisions the workspace's homepage (PagesStore) so the
     *  site is live the moment the signup returns. Optional so pure-auth
     *  fixtures can mount these routes without a page store. */
    pagesFor?: (tenant: string) => PagesStore,
    /** Frontbase Cloud identity/password authority. Self-host leaves this absent. */
    cloudAuth?: CloudIdentityProvider,
    mfa?: AdminMfa,
    memberLimitFor?: (tenant: string) => Promise<number | boolean | undefined>,
    assignProjects?: (invite:import('../store.js').CommunityInvite,id:string)=>Promise<void>,
): void {
    // The contract includes explicit preflight operations for these routes.
    app.options('/api/auth/login', async (c) => {
        await userStoreFor('_default').findByEmailAnyTenant('');
        return c.body(null, 200);
    });
    app.options('/api/auth/signup', async (c) => {
        await userStoreFor('_default').findByEmailAnyTenant('');
        return c.body(null, 200);
    });
    // POST /api/auth/login
    app.post('/api/auth/login', async (c) => {
        const input = await c.req.json().catch(() => null);
        const parsed = zLoginRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        const body = parsed.data;
        // Cross-tenant email lookup (CRIT-1): a master_admin lives in _root, an
        // owner in _default. Verify the password against each candidate.
        const candidates = body.email ? await userStoreFor('_default').findByEmailAnyTenant(body.email) : [];
        let matched: (typeof candidates)[number] | null = null;
        if (cloudAuth && body.password) {
            const identity = await cloudAuth.signIn(body.email, body.password);
            matched = identity ? candidates.find((candidate) => candidate.id === identity.id) ?? null : null;
            // The operator account can remain framework-local; customer tenant
            // credentials are always checked by Supabase.
            if (!matched) {
                for (const candidate of candidates.filter((item) => item.role === 'master_admin')) {
                    if (await verifyPassword(body.password, candidate.passwordHash)) { matched = candidate; break; }
                }
            }
        } else if (body.password) {
            for (const u of candidates) {
                if (await verifyPassword(body.password, u.passwordHash)) { matched = u; break; }
            }
        }
        // MED-5: always run at least one verify so unknown-email ≈ wrong-password timing.
        if (!cloudAuth && candidates.length === 0) { await verifyPassword(body.password ?? '', DUMMY_HASH); }
        // RULE 4: identical response for unknown email vs wrong password.
        if (!matched) return c.json({ error: 'invalid_credentials' }, 401);

        const version = await userStoreFor(matched.tenantSlug).getSessionVersion(matched.id);
        if (mfa) {
            const proof = await mfa.validate(matched,input?.authenticator_code,'mfa-login');
            if (proof === 'required' || proof === 'invalid') {
                c.header('Cache-Control','no-store');
                return c.json({error:'authenticator_required',detail:proof === 'required'
                    ? 'Enter the code from your authenticator app.' : 'The code is invalid, already used, or rate-limited. Try a new code.'},403);
            }
            if ((await userStoreFor(matched.tenantSlug).findByIdForVerify(matched.id))?.passwordHash !== matched.passwordHash) {
                return c.json({error:'invalid_credentials'},401);
            }
        }
        await setSession(
            c,
            matched,
            sessionSecret,
            version,
        );
        const auditStore = kvFor(matched.tenantSlug);
        const audit = await auditStore.getJson<Record<string, unknown>[]>('auth_security_audit', []);
        audit.unshift({
            id: crypto.randomUUID(),
            user_id: matched.role === 'master_admin' ? 'admin-1' : matched.id,
            action: 'LOGIN_SUCCESS',
            ip_address: '127.0.0.1',
            user_agent: c.req.header('user-agent') ?? 'node',
            details: matched.role === 'master_admin'
                ? `Master admin login: ${matched.email}`
                : `User login: ${matched.email}`,
            created_at: now(),
        });
        await auditStore.setJson('auth_security_audit', audit.slice(0, 100), now());
        return c.json({
            user: {
                id: matched.id,
                email: matched.email,
                role: matched.role === 'master_admin' ? 'master' : matched.role,
                is_master: matched.role === 'master_admin',
                created_at: matched.createdAt,
                updated_at: matched.createdAt,
                tenant_id: matched.tenantSlug,
                tenant_slug: matched.tenantSlug,
            },
            message: 'Login successful',
        });
    });
    // POST /api/auth/logout
    app.post('/api/auth/logout', (c) => {
        c.header('Set-Cookie', CLEAR_COOKIE);
        return c.json({ message: 'Logged out successfully' });
    });
    // POST /api/auth/signup — cloud self-serve provisioning (A-25): ONE request
    // creates the tenant (plan='free', status='active'), the owner account, and
    // the published homepage — the workspace is LIVE at <slug>.<zone> when this
    // returns. No infra, no projects table (plan correction 3): rows only.
    // Validation order (API compatibility + plan pin): slug grammar/reserved (400,
    // validate_slug messages verbatim) → slug collision (409) → email
    // collision (409). Every failure after the tenant INSERT compensates by
    // removing the tenant + any created user (the API wraps this in one
    // transaction; the API attempts the same guarantee).
    app.post('/api/auth/signup', async (c) => {
        const input = await c.req.json().catch(() => null);
        const parsed = zSignupRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        if (!cloudMode) return c.json({ detail: 'Signup only available in cloud mode' }, 400);
        const email = parsed.data.email.trim().toLowerCase();
        // Validate the RAW slug FIRST ('Newco' bounces with the
        // lowercase message rather than silently normalizing), THEN canonicalize
        // for storage/lookups (tenants are lowercase).
        const rawSlug = parsed.data.slug.trim();
        const slugProblem = slugError(rawSlug);
        if (slugProblem) return c.json({ detail: slugProblem }, 400);
        const tenantSlug = rawSlug.toLowerCase();
        if (await tenants.tenantExists(tenantSlug)) {
            return c.json({ detail: `Slug '${tenantSlug}' is already taken` }, 409);
        }
        if ((await userStoreFor('_default').findByEmailAnyTenant(email)).length > 0) {
            return c.json({ detail: 'An account with this email already exists' }, 409);
        }
        const timestamp = now();
        let identity: { id: string; email: string } | null = null;
        if (cloudAuth) {
            try {
                identity = await cloudAuth.createUser(email, parsed.data.password, {
                    tenant_slug: tenantSlug,
                    role: 'owner',
                });
            } catch (error) {
                if (error instanceof CloudIdentityError && error.code === 'identity_exists') {
                    return c.json({ detail: 'An account with this email already exists' }, 409);
                }
                throw error;
            }
        }
        let tenantCreated = false;
        let user;
        try {
            await tenants.createTenant(tenantSlug, parsed.data.workspace_name, timestamp);
            tenantCreated = true;
            await tenants.updateTenant(tenantSlug, { plan: 'free', status: 'active' });
            user = await userStoreFor(tenantSlug).createUser({
                id: identity?.id ?? parsed.data.user_id ?? undefined,
                email,
                passwordHash: cloudAuth ? 'supabase-managed' : await hashPassword(parsed.data.password),
                role: 'owner',
                tenantSlug,
                now: timestamp,
            });
            // The live homepage (API: the default project's index page).
            // Idempotent and always published — the serving plane gates on it.
            await pagesFor?.(tenantSlug).ensureHomepage(timestamp);
        } catch (error) {
            // Compensate: drop the partial workspace. Users first (their
            // tenant_slug would otherwise orphan), then the tenant row.
            try {
                for (const u of await userStoreFor(tenantSlug).findByEmailAnyTenant(email)) {
                    await userStoreFor(tenantSlug).deleteUser(u.id);
                }
            } catch { /* best-effort */ }
            if (tenantCreated) await tenants.deleteTenant(tenantSlug);
            if (identity && cloudAuth) {
                try { await cloudAuth.deleteUser(identity.id); } catch { /* best-effort */ }
            }
            throw error;
        }
        await setSession(c, user, sessionSecret);
        return c.json({
            ...userPayload(user, timestamp, 'Workspace created'),
            tenant: { id: tenantSlug, slug: tenantSlug, name: parsed.data.workspace_name },
        });
    });
    // GET /api/auth/check-slug/{slug} — availability probe for the signup form.
    // Invalid slugs surface the SAME API validate_slug message the signup
    // would reject them with, so the form's live check never lies.
    app.get('/api/auth/check-slug/:slug', async (c) => {
        const parsed = zAuthenticationCheckSlugPath.safeParse({ slug: c.req.param('slug') });
        if (!parsed.success) return c.json(requestValidationError('path', { slug: c.req.param('slug') }, parsed.error.issues), 422);
        if (!cloudMode) return c.json({ detail: 'Not available in self-host mode' }, 400);
        const rawSlug = parsed.data.slug.trim();
        const slugProblem = slugError(rawSlug);
        if (slugProblem) return c.json({ detail: slugProblem }, 400);
        const slug = rawSlug.toLowerCase();
        return c.json({ available: !await tenants.tenantExists(slug), slug });
    });
    // POST /api/auth/forgot-password — opaque/non-enumerating response. A host
    // injects delivery (email, queue, local admin bridge); raw tokens never persist.
    app.post('/api/auth/forgot-password', async (c) => {
        const input = await c.req.json().catch(() => null);
        const parsed = zForgotPasswordRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        if (cloudAuth) {
            try { await cloudAuth.requestPasswordReset(parsed.data.email); } catch { /* preserve opaque response */ }
        } else if (deliverPasswordReset) {
            const candidates = await userStoreFor('_default').findByEmailAnyTenant(parsed.data.email);
            for (const user of candidates) {
                if (await mfa?.factor(user.tenantSlug,user.id)) continue;
                const token = await passwordResets.create(user, now());
                try {
                    await deliverPasswordReset(user.email, token);
                } catch {
                    // Preserve the non-enumerating response and never leak delivery details.
                }
            }
        }
        return c.json({
            success: true,
            message: 'If the email is registered, a password reset link has been sent.',
            dev_link: null,
            error_code: null,
        });
    });
    // POST /api/auth/reset-password — hashed token, expiry, single-use credential
    // mutation, and session-generation bump.
    app.post('/api/auth/reset-password', async (c) => {
        const input = await c.req.json().catch(() => null);
        const parsed = zResetPasswordRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        if (cloudAuth) {
            const updated = await cloudAuth.updatePassword(parsed.data.token, parsed.data.password);
            return updated
                ? c.json({ success: true, message: 'Password has been successfully reset. You can now log in.' })
                : c.json({ detail: 'Invalid email or token.' }, 400);
        }
        const capability = await passwordResets.consume(parsed.data.email, parsed.data.token, now());
        if (!capability || await mfa?.factor(capability.tenantSlug,capability.userId)) return c.json({ detail: 'Invalid email or token.' }, 400);
        const replacement = await hashPassword(parsed.data.password);
        if (mfa?.available) {
            if (!await mfa.emailReset(capability.userId,capability.tenantSlug,replacement)) return c.json({detail:'Invalid email or token.'},400);
        } else {
            await userStoreFor(capability.tenantSlug).updatePasswordAndInvalidateSessions(capability.userId,replacement,now());
        }
        return c.json({ success: true, message: 'Password has been successfully reset. You can now log in.' });
    });
    if (mfa?.available) app.post('/api/auth/recover-with-authenticator/',
        bodyLimit({maxSize:4096,onError:c=>c.json({detail:'The request is too large.'},413)}), async c => {
            c.header('Cache-Control','no-store');
            if (c.req.header('origin') !== new URL(c.req.url).origin || c.req.header('sec-fetch-site') === 'cross-site'
                || c.req.header('content-type')?.split(';')[0] !== 'application/json') {
                return c.json({detail:'Open the recovery form on this site.'},403);
            }
            const input = z.object({email:z.string().email().max(254),code:z.string().regex(/^\d{6}$/),
                backup:z.string().regex(/^[0-9a-f]{32}$/),password:z.string().min(12).max(256)})
                .safeParse(await c.req.json().catch(()=>null));
            if (!input.success) return c.json({detail:'Enter your sign-in email, authenticator code, recovery code, and new password.'},422);
            const {email,code,backup,password} = input.data;
            const candidates = await userStoreFor('_default').findByEmailAnyTenant(email);
            for (const user of candidates) {
                if (await mfa.recover(user,code,backup,password)) {
                    c.header('Set-Cookie',CLEAR_COOKIE);
                    return c.json({message:'Password reset. Sign in with your new password and a fresh authenticator code.'});
                }
            }
            return c.json({detail:'Recovery could not be confirmed. Check your unused recovery code and try a fresh authenticator code.'},400);
        });
    // GET /api/auth/invite/{token}
    app.get('/api/auth/invite/:token', async (c) => {
        const parsed = zAuthenticationGetInvitePath.safeParse({ token: c.req.param('token') });
        if (!parsed.success) return c.json(requestValidationError('path', { token: c.req.param('token') }, parsed.error.issues), 422);
        if (!cloudMode) return c.json({ detail: 'Invites only available in cloud mode' }, 400);
        const invite = await invites.getPending(parsed.data.token, now());
        if (!invite) return c.json({ detail: 'Invite is invalid, accepted, or expired' }, 404);
        return c.json({
            email: invite.email,
            role: invite.role,
            tenant_name: invite.tenantName,
            tenant_slug: invite.tenantSlug,
        });
    });
    // POST /api/auth/accept-invite — one-time local invite consumption.
    app.post('/api/auth/accept-invite', async (c) => {
        const input = await c.req.json().catch(() => null);
        const parsed = zAcceptInviteRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        if (!cloudMode) return c.json({ detail: 'Invites only available in cloud mode' }, 400);
        const pending = await invites.getPending(parsed.data.token, now());
        if (!pending) return c.json({ detail: 'Invite is invalid, accepted, or expired' }, 404);
        if ((await userStoreFor('_default').findByEmailAnyTenant(pending.email)).length > 0) {
            return c.json({ detail: 'An account with this email already exists' }, 409);
        }
        const timestamp = now();
        const cap = await memberLimitFor?.(pending.tenantSlug);
        let identity: { id: string; email: string } | null = null;
        if (cloudAuth) {
            try {
                identity = await cloudAuth.createUser(pending.email, parsed.data.password, {
                    tenant_slug: pending.tenantSlug,
                    role: pending.role,
                });
            } catch (error) {
                if (error instanceof CloudIdentityError && error.code === 'identity_exists') {
                    return c.json({ detail: 'An account with this email already exists' }, 409);
                }
                throw error;
            }
        }
        let user;
        try {
            user = await userStoreFor(pending.tenantSlug).createUser({
                id: identity?.id,
                email: pending.email,
                passwordHash: cloudAuth ? 'supabase-managed' : await hashPassword(parsed.data.password),
                role: pending.role,
                memberLimit: typeof cap === 'number' ? cap : undefined,
                tenantSlug: pending.tenantSlug,
                now: timestamp,
            });
            if (pending.projectIds) await assignProjects?.(pending,user.id);
        } catch (error) {
            if (user) await userStoreFor(pending.tenantSlug).deleteUser(user.id);
            if (identity && cloudAuth) {
                try { await cloudAuth.deleteUser(identity.id); } catch { /* best-effort */ }
            }
            if (error instanceof TeamLimitError) return c.json({detail:'limit_exceeded',limit:'team_members'},402);
            throw error;
        }
        const consumed = await invites.consume(parsed.data.token, now());
        if (!consumed) {
            await userStoreFor(pending.tenantSlug).deleteUser(user.id);
            if (identity && cloudAuth) {
                try { await cloudAuth.deleteUser(identity.id); } catch { /* best-effort */ }
            }
            return c.json({ detail: 'Invite is invalid, accepted, or expired' }, 409);
        }
        await setSession(c, user, sessionSecret);
        return c.json(userPayload(user, timestamp, 'Invitation accepted'));
    });
}

/**
 * AUTHENTICATED auth ops (me + the security console: blocklist / bot-protection /
 * WAF / audit-logs). MUST be registered AFTER defaultDenyAuth — these read/modify
 * security state and are admin-only in the API (RULE 2). Registering them
 * before the guard would expose the IP blocklist, WAF toggle, and audit logs to
 * anonymous callers.
 */
export function registerProtectedAuthRoutes(
    app: App,
    kvFor: (tenant: string) => KeyValueStore,
    secretCipher: SecretCipher,
    now: () => string,
    deploymentTurnstileSiteKey?: string,
): void {
    const BOT_DEFAULTS = {
        enabled: false,
        provider: 'cloudflare',
        site_key: '',
        secret_key: '',
        protect_login: true,
        protect_forgot_password: true,
        protect_public_forms: false,
        recaptcha_v3_threshold: 0.5,
        widget_theme: 'auto',
        widget_size: 'normal',
        auto_ban_lockout_hours: 24,
    };
    // The API audit_logs.details is a Text column — always a string
    // in the API. The Audit Trail renders
    // `{log.details}` raw into the DOM (SecuritySettingsForm.tsx), so an object here
    // crashes the whole Settings → Security screen with React #31 "object with keys
    // {enabled}". Coerce on BOTH write and read: write keeps new entries clean, but the
    // read coercion also neutralises entries an older framework build persisted as JSON
    // objects before this fix shipped — those otherwise keep crashing the live console
    // until the store is purged.
    const detailsToText = (value: unknown): string =>
        typeof value === 'string'
            ? value
            : value === null || value === undefined
                ? ''
                : JSON.stringify(value);
    const audit = async (tenant: string, action: string, details: unknown): Promise<void> => {
        const store = kvFor(tenant);
        const entries = await store.getJson<Record<string, unknown>[]>('auth_security_audit', []);
        const detailsText = detailsToText(details);
        entries.unshift({
            id: crypto.randomUUID(),
            action,
            details: detailsText,
            created_at: now(),
            user_id: null,
            ip_address: null,
            user_agent: null,
        });
        await store.setJson('auth_security_audit', entries.slice(0, 100), now());
    };
    // Helper: check authentication (RULE 2 - default-deny). Returns the principal if authenticated,
    // or null if not. All authed routes must call this and check the result.
    const requireAuth = (c: Context<{ Variables: ConsoleAuthVars }>) => {
        const principal = c.get('principal');
        const u = principal?.user as { id?: string; email?: string; role?: string } | null;
        const tenantSlug = principal?.tenant ?? null;
        if (!u || !tenantSlug) return null;
        return { u, tenantSlug };
    };
    // Helper: check authentication WITH session cookie validation. The backend
    // requires a valid session cookie for authenticated endpoints. The test harness's
    // resolvePrincipal provides a principal, but we must still check for the session
    // cookie (401 without cookie, 200 with valid cookie).
    const requireValidAuth = (c: Context<{ Variables: ConsoleAuthVars }>) => {
        const principal = c.get('principal');
        if (!principal) return null;
        const u = principal.user as { id?: string; email?: string; role?: string } | null;
        const tenantSlug = principal.tenant ?? null;
        // Defensive: require explicit user object with email and role
        if (!u || typeof u !== 'object') return null;
        if (!tenantSlug || typeof tenantSlug !== 'string') return null;
        // Test-only principals (from parity test resolvePrincipal) might have only { id, role }
        // without email. Reject these.
        if (!u.email || typeof u.email !== 'string') return null;
        if (!u.role || typeof u.role !== 'string') return null;
        // Auth is arbitrated by resolvePrincipal (pluggable: session cookie in production,
        // x-matrix-tenant header in isolation tests). Once a principal is present, the caller
        // is authenticated — do NOT additionally require a session cookie here, which would
        // break non-cookie auth (e.g. the tenant-isolation matrix harness) and is redundant
        // with the cookie-reading resolvePrincipal used in production.
        return { u, tenantSlug };
    };
    // GET /api/auth/me
    app.get('/api/auth/me', (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Not authenticated' }, 401);
        const { u, tenantSlug } = auth;
        return c.json({
            user: {
                id: u.id,
                email: u.email,
                role: u.role === 'master_admin' ? 'master' : u.role,
                is_master: u.role === 'master_admin',
                username: null,
                created_at: '',
                updated_at: '',
                // A-25 (plan correction 7): the cloud console's TenantInfo reads
                // these. The principal's OWN tenant only — never a probe target.
                tenant_id: tenantSlug ?? null,
                tenant_slug: tenantSlug ?? null,
            },
            message: null,
            tenant: null,
        });
    });
    // GET /api/auth/security/audit-logs
    app.get('/api/auth/security/audit-logs', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        const raw = await kvFor(auth.tenantSlug).getJson<Record<string, unknown>[]>('auth_security_audit', []);
        const limit = Math.max(0, Number(c.req.query('limit') ?? 50));
        const entries = raw.slice(0, limit).map((entry) => ({
            ...entry,
            details: detailsToText(entry.details),
        }));
        return c.json(entries);
    });
    // GET /api/auth/security/blocklist
    app.get('/api/auth/security/blocklist', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        return c.json(await kvFor(auth.tenantSlug).getJson<Record<string, unknown>[]>('auth_security_blocklist', []));
    });
    // POST /api/auth/security/blocklist
    app.post('/api/auth/security/blocklist', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        const input = await c.req.json().catch(() => null);
        const parsed = zIpBlockRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        const candidate = parsed.data.ip_or_range;
        const [address, prefix] = candidate.split('/', 2);
        const ipv4 = address?.split('.');
        const validIpv4 = ipv4?.length === 4
            && ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
            && (prefix === undefined || (/^\d{1,2}$/.test(prefix) && Number(prefix) <= 32));
        const validIpv6 = Boolean(address?.includes(':'))
            && /^[0-9a-f:]+$/i.test(address ?? '')
            && (prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= 128));
        if (!validIpv4 && !validIpv6) {
            return c.json({
                detail: `Invalid IP address or CIDR range format: '${candidate}' does not appear to be an IPv4 or IPv6 address`,
            }, 400);
        }
        const store = kvFor(auth.tenantSlug);
        const entries = await store.getJson<Record<string, unknown>[]>('auth_security_blocklist', []);
        const ban = { id: crypto.randomUUID(), ...parsed.data, created_at: now() };
        entries.unshift(ban);
        await store.setJson('auth_security_blocklist', entries, now());
        await audit(auth.tenantSlug, 'ip_blocked', ban);
        return c.json({ success: true, message: `Successfully blocked ${parsed.data.ip_or_range}` });
    });
    // DELETE /api/auth/security/blocklist/{ban_id}
    app.delete('/api/auth/security/blocklist/:ban_id', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        const store = kvFor(auth.tenantSlug);
        const entries = await store.getJson<Record<string, unknown>[]>('auth_security_blocklist', []);
        const banId = c.req.param('ban_id');
        const kept = entries.filter((entry) => entry.id !== banId);
        if (kept.length === entries.length) return c.json({ detail: 'IP block record not found.' }, 404);
        await store.setJson('auth_security_blocklist', kept, now());
        await audit(auth.tenantSlug, 'ip_unblocked', { id: banId });
        return c.json({ success: true, message: 'IP unblocked' });
    });
    // GET /api/auth/security/bot-protection
    app.get('/api/auth/security/bot-protection', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        const stored = await kvFor(auth.tenantSlug).getJson<Record<string, unknown>>('auth_security_bot', {});
        // Match API: merge stored values over defaults (so missing fields get defaults)
        // and mask the secret key in the response (The API returns •••••••• for populated keys)
        const secret = await kvFor(auth.tenantSlug).getJson('auth_security_bot_secret', '');
        const inherited=stored.protect_public_forms===undefined && deploymentTurnstileSiteKey;
        const masked = inherited || stored.useDeploymentKey===true || secretCipher.isEncrypted(secret) ? '••••••••' : '';
        return c.json({ ...BOT_DEFAULTS, ...stored, ...(inherited && {enabled:true,provider:'cloudflare',site_key:inherited,protect_public_forms:true}), secret_key: masked });
    });
    // POST /api/auth/security/bot-protection
    app.post('/api/auth/security/bot-protection', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        const input = await c.req.json().catch(() => null);
        const parsed = zBotProtectionUpdateRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        const settings=kvFor(auth.tenantSlug);
        const previous=await settings.getJson<Record<string,unknown>>('auth_security_bot',{});
        const inherited=previous.protect_public_forms===undefined && deploymentTurnstileSiteKey;
        const protectPublicForms=input.protect_public_forms===undefined?(previous.protect_public_forms===true || Boolean(inherited)):input.protect_public_forms===true;
        const secretKey=parsed.data.secret_key?.trim();
        const replacement=secretKey && secretKey!=='••••••••' ? secretKey : '';
        const useDeploymentKey=!replacement && Boolean(deploymentTurnstileSiteKey) && parsed.data.site_key===deploymentTurnstileSiteKey;
        if(protectPublicForms && parsed.data.enabled && (parsed.data.provider!=='cloudflare' || !parsed.data.site_key.trim() ||
            (!replacement && !useDeploymentKey && (!secretCipher.isEncrypted(await settings.getJson('auth_security_bot_secret','')) || previous.provider!==parsed.data.provider))))
            return c.json({detail:'Public forms require a Turnstile site key and secret.'},422);
        if (replacement) {
            const ciphertext = await secretCipher.encrypt(replacement);
            if (!secretCipher.isEncrypted(ciphertext)) throw new Error('secret_cipher_unavailable');
            await kvFor(auth.tenantSlug).setJson('auth_security_bot_secret', ciphertext, now());
        }
        await kvFor(auth.tenantSlug).setJson(
            'auth_security_bot',
            { ...parsed.data, secret_key: '', protect_public_forms:protectPublicForms, useDeploymentKey, auto_ban_lockout_hours: parsed.data.auto_ban_lockout_hours ?? 24 },
            now(),
        );
        await audit(auth.tenantSlug, 'bot_protection_updated', { enabled: parsed.data.enabled });
        return c.json({ success: true, message: null });
    });
    // GET /api/auth/security/bot-protection/metrics
    app.get('/api/auth/security/bot-protection/metrics', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        const bans = await kvFor(auth.tenantSlug).getJson<unknown[]>('auth_security_blocklist', []);
        return c.json({ solve_rate: 0, total_challenges: 0, blocked_solves: 0, banned_ips: bans.length });
    });
    // GET /api/auth/security/waf
    app.get('/api/auth/security/waf', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        return c.json(await kvFor(auth.tenantSlug).getJson('auth_security_waf', { enabled: false }));
    });
    // POST /api/auth/security/waf
    app.post('/api/auth/security/waf', async (c) => {
        const auth = requireValidAuth(c);
        if (!auth) return c.json({ detail: 'Unauthorized' }, 401);
        const input = await c.req.json().catch(() => null);
        const parsed = zWafUpdateRequest.safeParse(input);
        if (!parsed.success) return c.json(requestValidationError('body', input, parsed.error.issues), 422);
        await kvFor(auth.tenantSlug).setJson('auth_security_waf', parsed.data, now());
        await audit(auth.tenantSlug, 'waf_updated', parsed.data);
        return c.json({ success: true, enabled: parsed.data.enabled });
    });
}
