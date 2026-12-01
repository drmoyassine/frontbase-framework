import type { DbRunner } from '@frontbase/edge-infra';
import { publicationHash } from './publication-hash.js';

export type FormBotProtection = { siteKey: string; secret: string };
export type AttachmentScanner = (bytes: ArrayBuffer) => Promise<'clean' | 'infected'>;

// A single conditional write reserves a slot before the form body is parsed.
async function reserve(db: DbRunner, key: string, now: number, limit: number) {
    const cutoff = new Date(now - 60_000).toISOString();
    return (await db.query(`
        INSERT INTO rate_limit_counters (bucket_key, window_start, count) VALUES (?, ?, 1)
        ON CONFLICT(bucket_key) DO UPDATE SET
            window_start = CASE WHEN rate_limit_counters.window_start <= ? THEN excluded.window_start ELSE rate_limit_counters.window_start END,
            count = CASE WHEN rate_limit_counters.window_start <= ? THEN 1 ELSE rate_limit_counters.count + 1 END
        WHERE rate_limit_counters.window_start <= ? OR rate_limit_counters.count < ?
        RETURNING count
    `, [key, new Date(now).toISOString(), cutoff, cutoff, cutoff, limit])).length === 1;
}

export async function allowFormRequest(db: DbRunner, owner: string, operation: 'submit' | 'availability', now: number,
    visitor: string | undefined, secret: string): Promise<boolean> {
    const prefix = 'form:' + operation + ':' + encodeURIComponent(owner) + ':';
    // A shared limit remains a backstop, including on hosts without a trusted IP.
    if (visitor && !await reserve(db, prefix + await publicationHash([secret, owner, visitor]), now, operation === 'submit' ? 12 : 30)) return false;
    const allowed = await reserve(db, prefix + 'site', now, 60);
    // Bound durable visitor-counter accumulation on every active site.
    if (allowed && Math.random() < 0.025) {
        await db.exec("DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'form:%' AND window_start < ?", [new Date(now - 3600_000).toISOString()])
            .catch(()=>console.warn('[frontbase] form rate-limit cleanup pending'));
    }
    return allowed;
}

export async function verifyFormTurnstile(secret: string, token: string, hostname: string, http = fetch): Promise<'valid' | 'invalid' | 'unavailable'> {
    if (!token || token.length > 2048) return 'invalid';
    try {
        const response = await http('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            // Workers without fetch_redirect_error still refuse 3xx via manual mode.
            method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ secret, response: token }),
        });
        if (!response.ok) return 'unavailable';
        const verdict = await response.json() as { success?: boolean; hostname?: string; action?: string; 'error-codes'?: string[] };
        if (verdict['error-codes']?.some(code => ['internal-error', 'invalid-input-secret', 'missing-input-secret'].includes(code))) return 'unavailable';
        return verdict.success === true && verdict.hostname === hostname && verdict.action === 'frontbase_form' ? 'valid' : 'invalid';
    } catch {
        return 'unavailable';
    }
}

/** This endpoint is configured by the deployment operator, never by a form or a visitor. */
export function createAttachmentScanner(url: string | undefined, token: string | undefined, http = fetch): AttachmentScanner | undefined {
    if (!url || !token) return;
    const endpoint = new URL(url);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw Error('invalid_scanner_endpoint');
    return async bytes => {
        const response = await http(endpoint, {
            method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(12_000),
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
            body: bytes,
        });
        if (response.status === 204) return 'clean';
        if (response.status === 422) return 'infected';
        throw Error('scanner_unavailable');
    };
}
