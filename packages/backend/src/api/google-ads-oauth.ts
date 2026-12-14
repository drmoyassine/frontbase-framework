import { Hono } from 'hono';
import type { DbRunner } from '@frontbase/edge-infra';
import type { SecretCipher } from '../db/secret-cipher.js';
import { json, type OAuthActor } from '../provider-oauth.js';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import { installationType, validCredential, managerId } from './installed-mcp.js';

type Row = Record<string, unknown>;
export type AdsClient = { clientId: string; clientSecret: string };
const base = '/api/provider-oauth/google-ads';
const scope = 'https://www.googleapis.com/auth/adwords';
const encode = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (s: string) => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));

export async function readInstallation(cipher: SecretCipher, row: Row): Promise<Row> {
    if (!row.config || !cipher.isEncrypted(String(row.config))) throw Error('invalid_mcp_config');
    const parsed = JSON.parse(await cipher.decrypt(String(row.config))) as Row;
    const binding = JSON.stringify([row.tenant_slug, row.id, row.url]);
    if (parsed.binding !== binding && (parsed.binding != null || installationType(String(row.url)) !== 'remote'))
        throw Error('invalid_mcp_binding');
    return parsed;
}

export function googleAdsOAuth(deps: {
    origin: string; client: AdsClient; runner: DbRunner; cipher: SecretCipher; fetch: ApiFetch;
    authorize: (req: Request) => Promise<OAuthActor | null>; now?: () => number;
}) {
    const { origin, runner, cipher, client } = deps;
    const now = deps.now ?? Date.now;
    const redirect = origin + base + '/callback';
    const secure = origin.startsWith('https://');
    if (!client.clientId || !client.clientSecret || new URL(origin).origin !== origin ||
        (!secure && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) throw Error('invalid_ads_client');
    const cookie = (secure ? '__Host-' : '') + 'fb_google_ads';
    const attrs = '; HttpOnly; Path=/; SameSite=Lax' + (secure ? '; Secure' : '');

    async function load(tenant: string, id: string) {
        const [row] = await runner.query('SELECT * FROM mcp_servers WHERE tenant_slug = ? AND id = ?', [tenant, id]);
        if (!row || !['planner','search','rest'].includes(installationType(String(row.url)))) throw Error('unavailable');
        return { row, config: await readInstallation(cipher, row) };
    }
    // Consume state and rotate credentials with compare-and-swap. Never resurrect a deleted installation.
    async function save(row: Row, config: Row) {
        const sealed = await cipher.encrypt(JSON.stringify(config));
        if (!cipher.isEncrypted(sealed)) throw Error('unavailable');
        const updated = await runner.query(
            'UPDATE mcp_servers SET config = ?, updated_at = ? WHERE tenant_slug = ? AND id = ? AND url = ? AND config = ? RETURNING id',
            [sealed, new Date(now()).toISOString(), row.tenant_slug, row.id, row.url, row.config]);
        if (!updated.length) throw Error('installation_changed');
        return { ...row, config: sealed };
    }
    async function exchange(url: string, grant: Record<string, string>) {
        const result = await json(await guardedExternalFetch(deps.fetch, 'https://oauth2.googleapis.com/token', {
            method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ ...grant, client_id: client.clientId, client_secret: client.clientSecret }).toString(),
        }));
        const refresh = result.refresh_token ?? grant.refresh_token;
        if (!validCredential(url, result.access_token) || result.token_type?.toLowerCase() !== 'bearer' ||
            typeof refresh !== 'string' || !refresh || refresh.length > 16384 ||
            !Number.isSafeInteger(result.expires_in) || result.expires_in <= 60 ||
            (result.scope !== undefined && !String(result.scope).split(' ').includes(scope))) throw Error('invalid_grant');
        return { token: result.access_token as string, refresh, expires: now() + result.expires_in * 1000, clientId: client.clientId };
    }

    const app = new Hono();
    app.use(base + '/*', async (c, next) => {
        c.header('Cache-Control', 'no-store');
        c.header('Referrer-Policy', 'no-referrer');
        c.header('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
        if (new URL(c.req.url).origin !== origin) return c.json({ error: 'refused' }, 403);
        return next();
    });
    app.get(base + '/callback', c => c.html('<!doctype html><title>Google Ads</title><p id="status">Connecting Google Ads…</p><script src="/api/provider-oauth/callback.js"></script>'));
    app.get(base + '/available', async c => c.json({ available: !!await deps.authorize(c.req.raw) }));
    app.post(base + '/:action', async c => {
        const refuse = () => c.json({ error: 'google_ads_connection_refused' }, 403);
        try {
            if (c.req.header('origin') !== origin || c.req.header('content-type')?.split(';')[0] !== 'application/json') return refuse();
            const actor = await deps.authorize(c.req.raw);
            if (!actor?.subject || !actor.tenant) return refuse();
            const input = await json(new Response(c.req.raw.body), 8192);
            const action = c.req.param('action');
            if (action === 'start' || action === 'disconnect') {
                if (typeof input.id !== 'string' || !/^[a-f0-9-]{36}$/.test(input.id)) return refuse();
                const { row, config } = await load(actor.tenant, input.id);
                if (config.auth_type !== 'google_oauth') return refuse();
                if (action === 'disconnect') {
                    delete config.token;
                    delete config.googleGrant;
                    delete config.googlePending;
                    delete config.searchProposal;
                    await save(row, config);
                    return c.json({ disconnected: true });
                }
                const state = input.id + '.' + random();
                const verifier = random();
                config.googlePending = { verifier, state: await digest(state), subject: actor.subject,
                    expires: now() + 600000, clientId: client.clientId };
                await save(row, config);
                c.header('Set-Cookie', cookie + '=' + state + attrs + '; Max-Age=600');
                const params = new URLSearchParams({
                    client_id: client.clientId, redirect_uri: redirect, response_type: 'code',
                    scope, access_type: 'offline', prompt: 'consent', state,
                    code_challenge: await digest(verifier), code_challenge_method: 'S256',
                });
                return c.json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params });
            }
            if (action !== 'finish' || typeof input.code !== 'string' || !input.code || input.code.length > 4096 ||
                typeof input.state !== 'string' || !/^[a-f0-9-]{36}\.[\w-]{43}$/.test(input.state)) return refuse();
            const cookies = (c.req.header('cookie') ?? '').split(';').map(s => s.trim()).filter(s => s.startsWith(cookie + '='));
            if (cookies.length !== 1 || cookies[0] !== cookie + '=' + input.state) return refuse();
            const { row, config } = await load(actor.tenant, input.state.slice(0, 36));
            const pending = config.googlePending as Row | undefined;
            if (!pending || pending.subject !== actor.subject || pending.clientId !== client.clientId ||
                pending.state !== await digest(input.state) || Number(pending.expires) <= now()) return refuse();
            delete config.googlePending;
            const claimed = await save(row, config);
            c.header('Set-Cookie', cookie + '=' + attrs + '; Max-Age=0');
            const grant = await exchange(String(row.url), { grant_type: 'authorization_code', code: input.code,
                redirect_uri: redirect, code_verifier: String(pending.verifier) });
            const accounts = await json(await guardedExternalFetch(deps.fetch,
                'https://googleads.googleapis.com/v26/customers:listAccessibleCustomers',
                { headers: { authorization: 'Bearer ' + grant.token } }));
            const customer=String(row.url).split('/').pop()!, manager=managerId(String(row.url));
            if (!Array.isArray(accounts.resourceNames) || !accounts.resourceNames.includes('customers/' + (manager??customer))) return refuse();
            if (manager) {
                const access=await json(await guardedExternalFetch(deps.fetch,
                    'https://googleads.googleapis.com/v26/customers/'+customer+'/googleAds:search',{
                        method:'POST',headers:{authorization:'Bearer '+grant.token,'login-customer-id':manager,'content-type':'application/json'},
                        body:JSON.stringify({query:'SELECT customer.id FROM customer LIMIT 1'}),
                    }));
                if(access.results?.[0]?.customer?.id!==customer) return refuse();
            }
            const { token, ...googleGrant } = grant;
            delete config.searchProposal;
            await save(claimed, { ...config, token, googleGrant });
            return c.json({ returnPath: '/frontbase-admin/' });
        } catch { return refuse(); }
    });

    const refreshing = new Map<string, Promise<string>>();
    async function access(row: Row, config: Row): Promise<string> {
        const grant = config.googleGrant as Row | undefined;
        if (!grant || grant.clientId !== client.clientId || typeof grant.refresh !== 'string') throw Error('reconnect_required');
        if (Number(grant.expires) > now() + 60000) return String(config.token);
        const key = JSON.stringify([row.tenant_slug, row.id, row.config]);
        let task = refreshing.get(key);
        if (!task) {
            task = (async () => {
                const { token, ...googleGrant } = await exchange(String(row.url), {
                    grant_type: 'refresh_token', refresh_token: String(grant.refresh),
                });
                await save(row, { ...config, token, googleGrant });
                return token;
            })().finally(() => refreshing.delete(key));
            refreshing.set(key, task);
        }
        return task;
    }
    return { app, access };
}
