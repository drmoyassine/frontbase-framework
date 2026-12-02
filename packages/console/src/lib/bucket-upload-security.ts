export interface BucketUploadSecurityStatus {
    source: 'bucket' | 'deployment' | 'missing' | 'unavailable';
    accountId?: string;
    accountName?: string;
    canImport: boolean;
}

export const bucketUploadSecurityKey = (provider: string, bucket: string) =>
    ['bucket-upload-security', provider, bucket] as const;

export const uploadSecurityProviderParam = 'uploadSecurityProvider';
export const uploadSecurityBucketParam = 'uploadSecurityBucket';
const consoleBase = import.meta.env.BASE_URL.replace(/\/$/, '');

export const connectedAccountsHref = consoleBase + '/settings?tab=accounts';
export function bucketUploadSecurityHref(provider: string, bucket: string) {
    const params = new URLSearchParams({ [uploadSecurityProviderParam]: provider, [uploadSecurityBucketParam]: bucket });
    return consoleBase + '/storage?' + params;
}

export async function bucketUploadSecurity(provider: string, bucket: string, init?: RequestInit): Promise<BucketUploadSecurityStatus> {
    const response = await fetch('/api/storage/buckets/' + encodeURIComponent(bucket)
        + '/upload-security?provider_id=' + encodeURIComponent(provider), init);
    if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(typeof error?.detail === 'string' ? error.detail : 'Upload security settings are unavailable.');
    }
    return response.json();
}

export function uploadSecurityLabel(status: BucketUploadSecurityStatus) {
    switch (status.source) {
        case 'bucket': return 'Scanner: ' + status.accountName;
        case 'deployment': return 'Using deployment scanner';
        case 'missing': return 'Scanner required';
        case 'unavailable': return 'Selected scanner unavailable';
    }
}
