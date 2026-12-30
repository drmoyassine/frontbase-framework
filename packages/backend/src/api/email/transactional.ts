import { checkedExternalUrl, guardedExternalFetch } from '../external-http.js';
import { createResendSender } from './resend.js';
import { createAccountMail, createPasswordResetDelivery, type ResetMailOptions, type TransactionalMessage, type TransactionalSender } from './messages.js';

export interface TransactionalEmailEnv {
    FRONTBASE_EMAIL?: { send(message: TransactionalMessage & { from: string }): Promise<unknown> };
    FRONTBASE_MAIL_FROM?: string;
    FRONTBASE_MAIL_PROVIDER?: string;
    FRONTBASE_MAIL_RECIPIENTS?: string;
    FRONTBASE_TEAM_EMAIL?: string;
    FRONTBASE_TEAM_ORIGIN?: string;
    FRONTBASE_TEAM_NAME?: string;
    MAILGUN_DOMAIN?: string;
    MAILGUN_API_KEY?: string;
    MAILGUN_REGION?: string;
    FRONTBASE_MAIL_API_URL?: string;
    FRONTBASE_MAIL_API_TOKEN?: string;
    RESEND_API_KEY?: string;
    RESEND_FROM?: string;
}

export type TeamMail = {
    provider: 'cloudflare' | 'resend' | 'mailgun' | 'custom' | 'none';
    status: 'unconfigured' | 'invalid' | 'restricted' | 'disabled' | 'configured';
    send?: TransactionalSender;
};

// Preserve the old preference order when no provider is named. Mailgun is opt-in.
// A missing credential for a named provider must never trigger fallback.
function chooseProvider(env: TransactionalEmailEnv): TeamMail['provider'] {
    const selected = env.FRONTBASE_MAIL_PROVIDER?.trim().toLowerCase();
    if (selected) {
        switch (selected) {
            case 'cloudflare': case 'resend': case 'mailgun': case 'custom': return selected;
            default: return 'none';
        }
    }
    if (env.FRONTBASE_MAIL_API_URL?.trim() || env.FRONTBASE_MAIL_API_TOKEN?.trim()) return 'custom';
    if (env.FRONTBASE_EMAIL && env.FRONTBASE_MAIL_FROM?.trim()) return 'cloudflare';
    if (env.RESEND_API_KEY) return 'resend';
    return env.FRONTBASE_EMAIL ? 'cloudflare' : 'none';
}

// Mailgun accepts multiple addresses in a single to field. These transports
// handle only individual notifications, including password reset links.
function singleDestination(to: string, subject: string): boolean {
    return /^[^\s@,;:<>]+@[^\s@,;:<>]+\.[^\s@,;:<>]+$/.test(to) && !/[\x00-\x1f\x7f]/.test(to + subject);
}

function httpSender(endpoint: URL, fetchImpl: typeof fetch, request: (message: TransactionalMessage) => RequestInit): TransactionalSender {
    return async message => {
        try {
            const response = await guardedExternalFetch(fetchImpl, endpoint, { ...request(message), method: 'POST' });
            void response.body?.cancel().catch(() => {});
            if (response.ok) return;
        } catch {
            // Neither the provider body nor transport errors may escape.
        }
        throw Error('account_mail_delivery_failed');
    };
}

function selectSender(env: TransactionalEmailEnv, fetchImpl: typeof fetch) {
    const provider = chooseProvider(env);
    const from = (provider === 'resend' ? env.RESEND_FROM : env.FRONTBASE_MAIL_FROM)?.trim();
    if (from && /[\r\n]/.test(from)) return;

    if (provider === 'resend') {
        const apiKey = env.RESEND_API_KEY?.trim();
        if (!apiKey || /[\r\n]/.test(apiKey)) return;
        return {
            send: createResendSender({ apiKey, from, fetchImpl }),
            accountMail: Boolean(from),
        };
    }
    if (!from) return;

    if (provider === 'custom') {
        const apiUrl = env.FRONTBASE_MAIL_API_URL?.trim();
        const token = env.FRONTBASE_MAIL_API_TOKEN?.trim();
        if (!apiUrl || !token || /[\r\n]/.test(token)) return;
        let endpoint: URL;
        try { endpoint = checkedExternalUrl(apiUrl); }
        catch { return; }
        if (endpoint.search || endpoint.hash) return;
        const send = httpSender(endpoint, fetchImpl, message => ({
            headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
            body: JSON.stringify({ ...message, from }),
        }));
        return { send, accountMail: true };
    }

    if (provider === 'mailgun') {
        const domain = env.MAILGUN_DOMAIN?.trim().toLowerCase();
        const apiKey = env.MAILGUN_API_KEY?.trim();
        const region = env.MAILGUN_REGION?.trim().toLowerCase() ?? 'us';
        if (!apiKey || !/^[\x21-\x7e]+$/.test(apiKey) || !domain || domain.length > 253
            || !domain.includes('.') || !domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
            || (region !== 'us' && region !== 'eu')) return;
        const origin = region === 'eu' ? 'https://api.eu.mailgun.net' : 'https://api.mailgun.net';
        const endpoint = new URL('/v3/' + domain + '/messages', origin);
        const send = httpSender(endpoint, fetchImpl, ({ to, subject, text, html }) => {
            if (!singleDestination(to, subject)) throw Error('invalid_mailgun_message');
            const body = new FormData();
            for (const [key, value] of Object.entries({ from, to, subject, text, html })) body.set(key, value);
            body.set('o:tracking', 'no');
            body.set('o:tracking-clicks', 'no');
            body.set('o:tracking-opens', 'no');
            return { headers: { authorization: 'Basic ' + btoa('api:' + apiKey) }, body };
        });
        return { send, accountMail: true };
    }

    const binding = env.FRONTBASE_EMAIL;
    if (provider === 'cloudflare' && typeof binding?.send === 'function') {
        const send: TransactionalSender = async (message) => {
            try { await binding.send({ ...message, from }); }
            catch { throw Error('account_mail_delivery_failed'); }
        };
        return { send, accountMail: true };
    }
}

/** Host configuration only. This cannot establish sender verification or inbox delivery. */
// A link carries a bearer secret. Never construct an emailed URL from request headers.
export function teamActivationUrl(value:string|undefined) {
    if(!value || !/^https:\/\/[^/?#@\\\s]+\/?$/i.test(value))return;
    try {
        const url=new URL(value);
        if(url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash)
            return url.origin+'/frontbase-admin/activate-team';
    } catch { /* fail closed for bad host configuration */ }
}

export function createTeamMail(
    env: TransactionalEmailEnv,
    teamOrigin: string | undefined,
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init),
): TeamMail {
    const provider = chooseProvider(env);
    if (provider === 'none') return { provider, status: env.FRONTBASE_MAIL_PROVIDER?.trim() ? 'invalid' : 'unconfigured' };
    const sender = selectSender(env, fetchImpl);
    if (!sender?.accountMail) return { provider, status: 'invalid' };
    // The binding does not expose its allowed destinations to Worker code.
    const scope = env.FRONTBASE_MAIL_RECIPIENTS;
    if ((scope && scope !== 'any') || (provider === 'cloudflare' && scope !== 'any')) return { provider, status: 'restricted' };
    if (env.FRONTBASE_TEAM_EMAIL !== '1') return { provider, status: 'disabled' };
    if (!teamActivationUrl(teamOrigin)) return { provider, status: 'invalid' };
    const send: TransactionalSender = async message => {
        if (!singleDestination(message.to, message.subject)) throw Error('invalid_team_email');
        await sender.send(message);
    };
    return { provider, status: 'configured', send };
}

export function createTransactionalMail(
    env: TransactionalEmailEnv,
    reset: ResetMailOptions,
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init),
) {
    const sender = selectSender(env, fetchImpl);
    if (!sender) return {};
    return {
        inquiryMail: sender.send,
        passwordResetDelivery: createPasswordResetDelivery(sender.send, reset),
        ...(sender.accountMail ? { accountMail: createAccountMail(sender.send) } : {}),
    };
}
