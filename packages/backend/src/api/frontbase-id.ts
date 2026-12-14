import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { DbRunner } from '@frontbase/edge-infra';
import type { SecretCipher } from '../db/secret-cipher.js';
import type { ConsoleAuthVars } from '../mw/auth.js';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import { authRateLimitMiddleware } from './rate-limit-store.js';
import { KeyValueStore } from './store.js';

type App = Hono<{ Variables: ConsoleAuthVars }>;
const path = '/api/frontbase-id';
const namespace = ':frontbase-id:v1';
const localKey = 'installation';
const digest = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const account = z.string().regex(/^[a-f0-9]{32}$/);
const secret = z.string().regex(/^[a-f0-9]{48}$/);
const installation = z.string().uuid();
const certificate = z.object({ plan: z.literal('free'), installation, account, activated: z.string().datetime() });
const state = z.object({ installation, hidden: z.boolean(), link: certificate.extend({ token: secret }).optional() });
type State = z.infer<typeof state>;
type Account = {
    pending?: { hash: string; until: number };
    links: { installation: string; hash: string; activated: string }[];
};
const machine = z.object({ action: z.enum(['activate','sync','unlink','release','access']), installation, account, token: secret, code: secret.optional(), sha:z.string().regex(/^[a-f0-9]{64}$/).optional() });

async function readLocal(store: KeyValueStore, cipher: SecretCipher) {
    const row = await store.readJson<string>(localKey);
    if (!row) return null;
    if (!cipher.isEncrypted(row.value)) throw Error('invalid_registration');
    const value = state.parse(JSON.parse(await cipher.decrypt(row.value)));
    if (value.link && value.link.installation !== value.installation) throw Error('invalid_binding');
    return { raw: row.raw, value };
}

export async function installationCredential(db:DbRunner,cipher:SecretCipher) {
    const link=(await readLocal(new KeyValueStore(db,namespace),cipher))?.value.link;
    if(link)return {installation:link.installation,account:link.account,token:link.token};
}

export async function hideFrontbaseBranding(db: DbRunner, cipher: SecretCipher) {
    try {
        const row = await readLocal(new KeyValueStore(db, namespace), cipher);
        return !!row?.value.link && row.value.hidden;
    } catch { return false; }
}

// No browser session here. Only a one-time activation secret or the matching
// installation credential can authorize this exchange. Never return account PII.
export function registerIdExchange(app: App, db: DbRunner, now: () => string, release?: (sha:string,subject:string,check:boolean)=>Promise<Response>) {
    const store = new KeyValueStore(db, namespace);
    app.use(path + '/exchange', authRateLimitMiddleware(db, {
        now: () => Date.parse(now()), keyPrefix: 'id-exchange:',
        buckets: [{ method: 'POST', path: path + '/exchange', limit: 30, windowSeconds: 60 }],
    }));
    app.post(path + '/exchange', bodyLimit({ maxSize: 1024 }), async c => {
        c.header('Cache-Control', 'no-store');
        const parsed = machine.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) return c.json({ detail: 'Invalid request' }, 400);
        const { action, account, token, installation, code } = parsed.data;
        const row = await store.readJson<Account>(account);
        const denied = () => c.json({ status: 'invalid' }, 403);
        if (!row) return denied();
        const record = row.value;
        const hash = await digest(token);
        const link = record.links.find(l => l.installation === installation && l.hash === hash);
        const time = now();
        if (action === 'activate') {
            if (!code || !record.pending || record.pending.until <= Date.parse(time)
                || record.pending.hash !== await digest(code) || record.links.some(l => l.installation === installation)) return denied();
            delete record.pending;
            record.links.push({ installation, activated: time, hash });
        } else {
            if (!link) return denied();
            if (action==='release'||action==='access') {
                if(!release || !parsed.data.sha) return denied();
                try { return await release(parsed.data.sha,'installation:'+account+':'+installation,action==='access'); }
                catch { return c.json({detail:'Release unavailable'},503); }
            }
            if (action === 'sync') return c.json({ plan: 'free', installation, account, activated: link.activated });
            record.links = record.links.filter(l => l !== link);
        }
        if (!await store.compareJson(account, row.raw, record, time)) return c.json({ status: 'retry' }, 409);
        return c.json({ plan: 'free', installation, account, activated: time });
    });
}

export function registerFrontbaseId(app: App, db: DbRunner, cipher: SecretCipher, cloud: boolean, request: ApiFetch, now: () => string) {
    const store = new KeyValueStore(db, namespace);
    app.use(path, bodyLimit({ maxSize: 1024 }));
    app.on(['GET','POST'], path, async c => {
        c.header('Cache-Control','no-store');
        const user = c.get('principal').user as { id?: string; sub?: string; role?: string; email?: string };
        const subject = user.sub ?? user.id;
        const tenant = c.get('principal').tenant;
        const master = tenant === '_root' && user.role === 'master_admin';
        const customer = tenant && !tenant.startsWith('_') && user.role !== 'master_admin';
        const owner = tenant === '_default' && user.role === 'owner';
        if (!subject || !(master || (cloud ? customer : owner)))
            return c.json({ detail: 'Installation owner access required.' }, 403);
        const get = c.req.method === 'GET';
        const origin = c.req.header('Origin'), endpoint = new URL(c.req.url);
        const proxied = endpoint.protocol === 'http:' && c.req.header('Sec-Fetch-Site') === 'same-origin'
            && origin === 'https://' + endpoint.host;
        if (!get && ((!proxied && origin !== endpoint.origin) || c.req.header('X-Frontbase-ID') !== '1'))
            return c.json({ detail: 'Invalid request origin.' }, 403);
        const input = get ? {} : await c.req.json().catch(() => null);
        const invalid = () => c.json({ detail: 'Invalid action or activation code.' }, 400);
        const retry = () => c.json({ detail: 'State changed. Refresh and try again.' }, 409);
        if (!input || typeof input !== 'object') return invalid();
        const time = now();
        if (cloud) {
            // Local operator IDs and Supabase subjects have independent issuers.
            const issuer = master ? 'frontbase-operator-id:' : 'frontbase-id:';
            const id = (await digest(issuer + subject)).slice(0,32);
            const row = await store.readJson<Account>(id);
            const record: Account = row?.value ?? { links: [] };
            const view = () => ({ email: user.email, account: id.slice(0,8), links: record.links.map(({ installation, activated }) => ({ installation, activated })) });
            if (get) return c.json(view());
            let code;
            if (input.action === 'issue') {
                const value = random();
                record.pending = { hash: await digest(value), until: Date.parse(time) + 600000 };
                code = id + '.' + value;
            } else if (input.action === 'revoke' && installation.safeParse(input.installation).success) {
                record.links = record.links.filter(l => l.installation !== input.installation);
            } else return invalid();
            if (!await store.compareJson(id, row?.raw ?? null, record, time)) return retry();
            return c.json({ ...view(), code });
        }

        const row = await readLocal(store, cipher);
        const local: State = row?.value ?? { installation: crypto.randomUUID(), hidden: false };
        const view = () => ({ installation: local.link?.installation, plan: local.link?.plan,
            account: local.link?.account.slice(0,8), activated: local.link?.activated, hidden: local.hidden });
        if (get) return c.json(view());
        if (input.action === 'branding' && local.link && typeof input.hidden === 'boolean') {
            local.hidden = input.hidden;
        } else if (input.action === 'forget' && local.link) {
            delete local.link;
            local.hidden = false;
        } else {
            const action = input.action;
            const parts = typeof input.code === 'string' ? input.code.split('.') : [];
            const activating = action === 'activate';
            if (activating ? local.link || parts.length !== 2 : !local.link || !['sync','unlink'].includes(action)) return invalid();
            const body = machine.safeParse({ action, installation: local.installation,
                token: local.link?.token ?? random(), account: local.link?.account ?? parts[0], code: activating ? parts[1] : undefined });
            if (!body.success) return invalid();
            const unavailable = () => c.json({ detail: 'Frontbase ID unavailable. Local settings are unchanged.' }, 503);
            try {
                const response = await guardedExternalFetch(request, 'https://app.frontbase.dev' + path + '/exchange', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body.data), redirect: 'error',
                });
                const data = await response.json() as { status?: string };
                if (response.status === 403 && data?.status === 'invalid') {
                    if (activating) return c.json({ detail: 'Code expired or already used. Generate a new code.' }, 400);
                    delete local.link;
                } else {
                    const grant = certificate.safeParse(data);
                    if (!response.ok || !grant.success || grant.data.installation !== local.installation || grant.data.account !== body.data.account) return unavailable();
                    if (action === 'unlink') delete local.link;
                    else local.link = { ...grant.data, token: body.data.token };
                }
                if (!local.link) local.hidden = false;
            } catch { return unavailable(); }
        }
        const encrypted = await cipher.encrypt(JSON.stringify(local));
        if (!cipher.isEncrypted(encrypted)) return c.json({ detail: 'Encryption required.' }, 503);
        if (!await store.compareJson(localKey, row?.raw ?? null, encrypted, time)) return retry();
        return c.json(view());
    });
}
