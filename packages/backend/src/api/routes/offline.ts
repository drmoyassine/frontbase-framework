import {noteVectorFormat} from '@frontbase/agent/browser-models';
import type {Context} from 'hono';
import {z} from 'zod';
import {rateLimitGuard, type DbRunner} from '@frontbase/edge-infra';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import {resolveCloudProject, workspaceManager} from '../../db/cloud-projects.js';
import type {SecretCipher} from '../../db/secret-cipher.js';
import {createD1RateLimitCache} from '../rate-limit-store.js';
import {APP_USER_COOKIE, AppUserSessions} from '../app-user-sessions.js';
import {appUserToken, configuredMenuAudienceAccounts} from '../menu-audience-host.js';
import {supabaseMenuAudiencePorts} from '../menu-audience-supabase.js';
import {publicVisitorProfile} from '../agent-revisions.js';
import type {ApiFetch} from '../external-http.js';
import {KeyValueStore} from '../store.js';
import {maxBatchBytes, offlineRequest, offlineSigner, OfflineStore} from '../offline-store.js';
import {sameAppOrigin} from './app-users.js';

type Ctx = Context<{Variables: ConsoleAuthVars}>;
type Identity = {tenant: string; parts: string[]; workspace?: true};
const guestCookie = '__Host-fb-offline';
const guestLifetime = 365 * 24 * 60 * 60;
const claim = z.object({
    purpose: z.literal('offline-visitor-v1'), id: z.string().uuid(),
    host: z.string(), expires: z.number().int(),
}).strict();

function cookies(request: Request, name: string) {
    return (request.headers.get('cookie') ?? '').split(';').map(part => part.trim())
        .filter(part => part.startsWith(name + '=')).map(part => part.slice(name.length + 1));
}

// A supplied but invalid login must never turn into a guest session.
async function guestId(c: Ctx, cipher: SecretCipher, now: number) {
    const host = new URL(c.req.url).host;
    const tokens = cookies(c.req.raw, guestCookie);
    if (tokens.length) {
        if (tokens.length !== 1 || tokens[0]!.length > 1024) return null;
        try {
            const token = decodeURIComponent(tokens[0]!);
            if (!cipher.isEncrypted(token)) return null;
            const session = claim.parse(JSON.parse(await cipher.decrypt(token)));
            return session.host === host && session.expires > now ? session.id : null;
        } catch { return null; }
    }
    const id = crypto.randomUUID();
    const encrypted = await cipher.encrypt(JSON.stringify({
        purpose:'offline-visitor-v1', id, host, expires: now + guestLifetime * 1000,
    }));
    if (!cipher.isEncrypted(encrypted)) throw Error('offline_encryption_required');
    c.header('Set-Cookie', guestCookie + '=' + encodeURIComponent(encrypted) +
        '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + guestLifetime);
    return id;
}

async function boundedBody(req: Request) {
    if (Number(req.headers.get('Content-Length')) > maxBatchBytes) return undefined;
    const reader = req.body?.getReader();
    if (!reader) return null;
    const text = new TextDecoder('utf-8', {fatal:true});
    let input = '', size = 0;
    try {
        for (;;) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.byteLength;
            if (size > maxBatchBytes) { await reader.cancel(); return undefined; }
            input += text.decode(part.value, {stream:true});
        }
        const parsed = JSON.parse(input + text.decode());
        if (Array.isArray(parsed?.changes) && parsed.changes.length > 16) return null;
        return parsed as unknown;
    } catch { return null; }
}

export function createOfflineRoutes(
    db: DbRunner, cipher: SecretCipher, secret: string, now: () => string,
    fetchImpl: ApiFetch, cloud: boolean, hosted: boolean, siteFor?: (request: Request) => Promise<string | undefined>,
) {
    const sign = offlineSigner(secret);
    const cache = createD1RateLimitCache(db, 60, () => Date.parse(now()));
    const accounts = configuredMenuAudienceAccounts(db, cipher);
    const ports = supabaseMenuAudiencePorts(accounts, fetchImpl);
    const limited = (id: string, limit: number) => rateLimitGuard({limit, windowSeconds:60, cache}, {
        tenant:'offline-sync', user:{id, email:'', name:'', firstName:'', lastName:'', role:'visitor'},
    });

    async function workspace(c: Ctx): Promise<Identity | null> {
        const principal = c.get('principal');
        const user = principal.user as {id?:string; sub?:string; role?:string} | null;
        const id = user?.id ?? user?.sub;
        if (!id || !workspaceManager(user?.role)) return null;
        const selected = c.req.header('X-Project-Id');
        if (!cloud && selected && selected !== 'default') return null;
        const tenant = cloud ? (await resolveCloudProject(db, principal, selected))?.namespace : c.get('tenant');
        return tenant ? {tenant, parts:['workspace', id], workspace:true} : null;
    }

    async function visitor(c: Ctx, tenant: string, id: string): Promise<Identity | null> {
        const request = c.req.raw;
        const current = Date.parse(now());
        if (request.headers.has('Authorization') || cookies(request, APP_USER_COOKIE).length) {
            const raw = appUserToken(request);
            if (!raw) return null;
            const project = await new KeyValueStore(db, tenant).getJson<{
                usersConfig?: {enabled?: boolean; authDataSourceId?: string}
            }>('project', {});
            const cfg = project.usersConfig;
            if (cfg?.enabled !== true || typeof cfg.authDataSourceId !== 'string') return null;
            const provider = cfg.authDataSourceId;
            const token = request.headers.has('Authorization') ? raw :
                await new AppUserSessions(db, tenant, cipher).get(raw, provider, current);
            if (!token) return null;
            const account = await accounts(tenant, provider);
            if (account?.provider !== 'supabase') return null;
            const subject = await ports.verify(account, token).catch(() => null);
            return subject ? {tenant, parts:['visitor', id, 'account', provider, subject.id]} : null;
        }
        const guest = await guestId(c, cipher, current);
        return guest ? {tenant, parts:['visitor', id, 'anonymous', guest]} : null;
    }

    async function post(c: Ctx, kind: 'visitor' | 'workspace') {
        c.header('Cache-Control', 'private, no-store');
        c.header('Vary', 'Origin, Cookie, Authorization, X-Project-Id');
        if (!sameAppOrigin(c.req.raw) || (c.req.header('Sec-Fetch-Site') ?? 'same-origin') !== 'same-origin')
            return c.json({detail:'Same origin required'}, 403);
        if (new URL(c.req.url).search) return c.json({detail:'Invalid sync request'}, 400);
        if (c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
            return c.json({detail:'Expected JSON'}, 415);
        try {
            let identity: Identity | null;
            if (kind === 'workspace') {
                identity = await workspace(c);
                if (!identity) return c.json({detail:'Workspace unavailable'}, 403);
            } else {
                const id = z.string().uuid().safeParse(c.req.param('id'));
                const owner = cloud ? await siteFor?.(c.req.raw) : '_root';
                if (!id.success || !owner || !/^[a-zA-Z0-9_-]{1,100}$/.test(owner)
                    || (c.req.header('X-Project-Id') ?? 'default') !== 'default')
                    return c.json({detail:'Visitor unavailable'}, 404);
                // Bound public requests even when a caller repeatedly drops the guest cookie.
                if (await limited('visitor:' + owner, 600)) return c.json({detail:'Try again later'}, 429);
                const profile = await publicVisitorProfile(new KeyValueStore(db, owner), id.data, owner);
                if (!profile || (profile.runtime === 'docker' && (cloud || !hosted)))
                    return c.json({detail:'Visitor unavailable'}, 404);
                identity = await visitor(c, owner, id.data);
                if (!identity) return c.json({detail:'Session unavailable'}, 401);
            }

            const {tenant, parts} = identity;
            const scope = await sign('offline-scope-v1', tenant, ...parts);
            if (await limited(scope, 120)) return c.json({detail:'Try again later'}, 429);
            const raw = await boundedBody(c.req.raw);
            if (raw === undefined) return c.json({detail:'Sync request too large'}, 413);
            const parsed = offlineRequest.safeParse(raw);
            if (!parsed.success) return c.json({detail:'Invalid sync request'}, 400);
            const input = parsed.data;
            if (input.noteVectors && !identity.workspace) return c.json({detail:'Workspace required'}, 403);
            if ((input.scope !== undefined || input.changes.length || input.cursor) && input.scope !== scope)
                return c.json({detail:'Verify this account before syncing'}, 409);
            const result = await new OfflineStore(db, cipher, sign, tenant, scope).sync(input, now());
            return c.json(identity.workspace
                ? {...result, noteVectorFormat, storageKey:await sign('offline-storage-v1', tenant, ...parts)}
                : result);
        } catch {
            return c.json({detail:'Sync unavailable'}, 503);
        }
    }
    return {
        workspace:(c:Ctx) => post(c, 'workspace'), visitor:(c:Ctx) => post(c, 'visitor'),
        workspaceScope:(tenant:string,id:string)=>sign('offline-scope-v1',tenant,'workspace',id),
    };
}
