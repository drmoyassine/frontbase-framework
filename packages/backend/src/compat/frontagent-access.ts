import type { DbRunner } from '@frontbase/edge-infra';

export const frontAgentKeyScope = 'frontagent';
export const frontAgentApiPath = '/api/frontagent/v1';
export const frontAgentMcpPath = '/api/frontagent/mcp';

export async function edgeApiKeyHash(value: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
    return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Only a live, deliberately scoped access key establishes the workspace. */
export async function resolveFrontAgentKey(runner: DbRunner, authorization: string | null, now = Date.now()) {
    const token = /^Bearer (fb_sk_[0-9a-f]{48})$/i.exec(authorization ?? '')?.[1];
    if (!token) return null;
    const rows = await runner.query(
        `SELECT tenant_slug, expires_at FROM edge_api_keys
         WHERE key_hash = ? AND scope = ? AND is_active = 1 LIMIT 2`,
        [await edgeApiKeyHash(token), frontAgentKeyScope],
    );
    if (rows.length !== 1) return null;
    const row = rows[0]!;
    if (row.expires_at != null && !(Date.parse(String(row.expires_at)) > now)) return null;
    return typeof row.tenant_slug === 'string' && row.tenant_slug ? row.tenant_slug : null;
}
