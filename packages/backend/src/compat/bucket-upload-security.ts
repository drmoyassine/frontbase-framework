import type { Phase2Store } from '../db/phase2-store.js';
import type { SecretCipher } from '../db/secret-cipher.js';
import { checkedExternalUrl, guardedExternalFetch, type CompatFetch } from './external-http.js';
import { createAttachmentScanner } from './form-protection.js';

export const scannerProvider = 'malware_scanner';
const deploymentAccountId = 'frontbase-deployment-scanner';
const settingPrefix = 'form_upload_scanner:';
const bucketKey = (provider: string, bucket: string) =>
    settingPrefix + encodeURIComponent(provider) + ':' + encodeURIComponent(bucket);

export interface ScannerCredentials { api_url: string; access_token: string }

export function scannerCredentials(config: Record<string, unknown>): ScannerCredentials {
    const { api_url, access_token } = config;
    if (typeof api_url !== 'string' || api_url.length > 2048 || typeof access_token !== 'string' ||
        !/^[\x21-\x7e]{16,4096}$/.test(access_token)) throw Error('invalid_scanner_credentials');
    const endpoint = checkedExternalUrl(api_url);
    if (endpoint.search || endpoint.hash) throw Error('invalid_scanner_credentials');
    return { api_url: endpoint.href, access_token };
}

export function connectedScanner(config: Record<string, unknown>, http: CompatFetch) {
    const { api_url, access_token } = scannerCredentials(config);
    return createAttachmentScanner(api_url, access_token, (input, init) => guardedExternalFetch(http, input, init))!;
}

export async function testScannerConnection(config: Record<string, unknown>, http: CompatFetch): Promise<boolean> {
    try {
        const sample = new TextEncoder().encode('%PDF-1.4\n% Frontbase scanner connection check\n%%EOF\n');
        return await connectedScanner(config, http)(sample.buffer) === 'clean';
    } catch {
        return false;
    }
}

export async function scannerAccountInUse(store: Phase2Store, id: string) {
    return (await store.listSettings()).some(entry => String(entry.key).startsWith(settingPrefix) && entry.value === id);
}

export function createBucketUploadSecurity(p2: (tenant: string) => Phase2Store, cipher: SecretCipher,
    http: CompatFetch, now: () => string, deployment: { scannerUrl?: string; scannerToken?: string } | undefined,
    allowImport: boolean) {
    const legacy = createAttachmentScanner(deployment?.scannerUrl, deployment?.scannerToken, http);
    const canImport = Boolean(legacy && allowImport);
    async function account(tenant: string, id: string) {
        const store = p2(tenant);
        const row = await store.getEdgeResource(id);
        if (row?.kind !== 'provider' || row.provider !== scannerProvider || row.status !== 'active') return null;
        const config = await store.getEdgeResourceConfig(id);
        if (!config) return null;
        try {
            const credentials = scannerCredentials(config);
            return { credentials, name: String(row.name), scan: connectedScanner({ ...credentials }, http) };
        } catch {
            return null;
        }
    }
    async function resolve(tenant: string, provider: string, bucket: string) {
        const accountId = await p2(tenant).getSetting(bucketKey(provider, bucket));
        if (accountId === null) return legacy ? { source: 'deployment' as const, scan: legacy } : { source: 'missing' as const };
        try {
            const selected = await account(tenant, accountId);
            if (selected) return { source: 'bucket' as const, accountId, accountName: selected.name, scan: selected.scan };
        } catch { /* A saved bucket policy never falls back to the deployment scanner. */ }
        return { source: 'unavailable' as const, accountId };
    }
    return {
        async status(tenant: string, provider: string, bucket: string) {
            const { scan: _scan, ...status } = await resolve(tenant, provider, bucket);
            return { ...status, canImport };
        },
        async scanFor(tenant: string, provider: string, bucket: string) {
            return (await resolve(tenant, provider, bucket)).scan;
        },
        async assign(tenant: string, provider: string, bucket: string, scannerId: string) {
            const store = p2(tenant);
            let accountId = scannerId;
            if (scannerId === 'deployment') {
                if (!canImport) throw Error('deployment_scanner_unavailable');
                const config = scannerCredentials({ api_url: deployment?.scannerUrl, access_token: deployment?.scannerToken });
                if (!await testScannerConnection({ ...config }, http)) throw Error('scanner_connection_failed');
                const encrypted = await cipher.encrypt(JSON.stringify(config));
                if (!cipher.isEncrypted(encrypted)) throw Error('scanner_credentials_unavailable');
                accountId = deploymentAccountId;
                const existing = await store.getEdgeResource(accountId);
                if (existing && existing.provider !== scannerProvider) throw Error('scanner_account_exists');
                await store.upsertEdgeResource({ id: accountId, kind: 'provider', provider: scannerProvider,
                    name: existing ? String(existing.name) : 'Deployment malware scanner', config: encrypted }, now());
            } else {
                const selected = await account(tenant, accountId);
                if (!selected || !await testScannerConnection({ ...selected.credentials }, http)) throw Error('scanner_connection_failed');
            }
            await store.upsertSetting(bucketKey(provider, bucket), accountId, now());
        },
    };
}

export type BucketUploadSecurity = ReturnType<typeof createBucketUploadSecurity>;
