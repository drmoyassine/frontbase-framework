import { scopedDeploymentStorage, sigv4StorageProvider, StorageBucketError, type DbRunner, type StorageProviderFactory } from '@frontbase/edge-infra';

const endpoint = 'http://s3-garage:3900';
const physicalBucket = 'frontbase';
const objectsPath = '/api/storage/objects';
const legacyPath = '/_frontbase/garage';
const objectRoot = '/' + physicalBucket + '/frontbase/v1/';
const registryPrefix = 'docker-garage-bucket:';
const uploadLimit = 10 * 1024 * 1024;
const b64 = (value: string) => Buffer.from(value).toString('base64url');
const unb64 = (value: string) => Buffer.from(value, 'base64url').toString();
const bucketName = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const opaqueNamespace = /^docker-bucket-[a-f0-9-]{36}$/;
const mediaType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+*-]+$/i;
const inlineType = /^(image\/(avif|gif|jpeg|png|webp|x-icon|vnd\.microsoft\.icon)|audio\/(mpeg|ogg|wav)|video\/(mp4|webm|ogg))$/i;

type Bucket = { name: string; namespace: string; public: boolean; createdAt?: string; fileSizeLimit?: number; allowedMimeTypes?: string[] };
const defaults: Bucket[] = [
    { name: 'files', namespace: 'docker', public: false },
    { name: 'public', namespace: 'docker-public', public: true },
];
const exposed = (bucket: Bucket) => ({
    id: bucket.name, name: bucket.name, public: bucket.public, created_at: bucket.createdAt,
    file_size_limit: bucket.fileSizeLimit, allowed_mime_types: bucket.allowedMimeTypes,
    deployment_managed: !bucket.createdAt, can_empty: false, max_signed_url_expiry: 3600,
});

function validateLimits(size?: number, types?: string[]) {
    if (size !== undefined && (!Number.isSafeInteger(size) || size <= 0 || size > uploadLimit)) {
        throw new StorageBucketError(400, 'Choose a file size limit up to 10 MiB.');
    }
    if (types !== undefined && (!Array.isArray(types) || types.length > 40 || types.some(type => typeof type !== 'string' || !mediaType.test(type)))) {
        throw new StorageBucketError(400, 'Choose valid MIME types.');
    }
}

function validateUpload(bucket: Bucket, bytes: number, type: string | undefined) {
    if (bucket.fileSizeLimit !== undefined && bytes > bucket.fileSizeLimit) throw new Error('File exceeds the bucket size limit.');
    const mime = (type ?? 'application/octet-stream').split(';')[0]!.trim().toLowerCase();
    if (bucket.allowedMimeTypes?.length && !bucket.allowedMimeTypes.some(allowed =>
        mime === allowed || (allowed.endsWith('/*') && mime.startsWith(allowed.slice(0, -1))))) {
        throw new Error('This file type is disabled for the bucket.');
    }
}

export function createGarageStorage(runner: DbRunner, accessKeyId: string, secretAccessKey: string, transport: typeof fetch = fetch) {
    const base = sigv4StorageProvider({
        endpoint, region: 'garage', accessKeyId, secretAccessKey,
        fetch: (url, init) => transport(url, { ...init, redirect: 'error' }),
    });
    // The fixed physical bucket retains the existing app key. Immutable
    // namespaces isolate buckets, even if a deleted bucket name is reused.
    const factory = (tenant: string, bucket: Bucket) => scopedDeploymentStorage(base, physicalBucket, bucket.namespace)(tenant);
    const queue = new Map<string, Promise<void>>();
    async function sequential<T>(tenant: string, work: () => Promise<T>): Promise<T> {
        const previous = queue.get(tenant) ?? Promise.resolve();
        let release!: () => void;
        const next = new Promise<void>(resolve => { release = resolve; });
        queue.set(tenant, next);
        await previous;
        try { return await work(); }
        finally {
            release();
            if (queue.get(tenant) === next) queue.delete(tenant);
        }
    }

    async function list(tenant: string): Promise<Bucket[]> {
        const rows = await runner.query('SELECT value FROM settings WHERE tenant_slug = ? AND key LIKE ? ORDER BY key', [tenant, registryPrefix + '%']);
        return [...defaults, ...rows.map(row => JSON.parse(String(row.value)) as Bucket)];
    }

    async function find(tenant: string, name: string): Promise<Bucket> {
        const builtin = defaults.find(bucket => bucket.name === name);
        if (builtin) return builtin;
        const [row] = await runner.query('SELECT value FROM settings WHERE tenant_slug = ? AND key = ?', [tenant, registryPrefix + name]);
        if (!row) throw new StorageBucketError(404, 'Bucket not found.');
        return JSON.parse(String(row.value)) as Bucket;
    }

    function signedPath(presigned: string) {
        const url = new URL(presigned);
        return objectsPath + '/signed' + url.pathname + url.search;
    }
    function publicPath(tenant: string, bucket: Bucket, key: string) {
        return objectsPath + '/public/' + b64(tenant) + '/' + b64(bucket.namespace) + '/' + key.split('/').map(encodeURIComponent).join('/');
    }

    const providerFor: StorageProviderFactory = tenant => {
        const scope = async <T>(name: string, run: (provider: ReturnType<typeof factory>, bucket: Bucket) => Promise<T>): Promise<T> => {
            const bucket = await find(tenant, name);
            return run(factory(tenant, bucket), bucket);
        };
        const write = <T>(name: string, run: (provider: ReturnType<typeof factory>, bucket: Bucket) => Promise<T>) =>
            sequential(tenant, () => scope(name, run));
        return {
            async put(opts) { return write(opts.bucket, (provider, bucket) => {
                validateUpload(bucket, opts.bytes.byteLength, opts.contentType);
                return provider.put({ ...opts, bucket: 'files' });
            }); },
            get: (bucket, key) => scope(bucket, provider => provider.get('files', key)),
            delete: (bucket, key) => write(bucket, provider => provider.delete('files', key)),
            deleteFiles: (bucket, keys) => write(bucket, provider => provider.deleteFiles!('files', keys)),
            createFolder: (bucket, path) => write(bucket, provider => provider.createFolder!('files', path)),
            move: (bucket, from, to) => write(bucket, provider => provider.move!('files', from, to)),
            listFiles: (bucket, path, options) => scope(bucket, provider => provider.listFiles!('files', path, options)),
            signedUrl: (bucket, key, expiry) => scope(bucket, async provider => signedPath(await provider.signedUrl('files', key, expiry))),
            signedUploadUrl: (bucket, key, type, expiry) => scope(bucket, async (provider, item) => {
                validateUpload(item, 0, type);
                return signedPath(await provider.signedUploadUrl('files', key, type, expiry));
            }),
            publicUrl: (bucket, key) => scope(bucket, async (provider, item) => {
                const signed = await provider.signedUrl('files', key);
                return item.public ? publicPath(tenant, item, key) : signedPath(signed);
            }),
            listBuckets: async () => (await list(tenant)).map(exposed),
            getBucket: async name => exposed(await find(tenant, name)),
            createBucket: input => sequential(tenant, async () => {
                if (!bucketName.test(input.name)) throw new StorageBucketError(400, 'Use 3–63 lowercase letters, digits or hyphens.');
                validateLimits(input.fileSizeLimit, input.allowedMimeTypes);
                if ((await list(tenant)).some(bucket => bucket.name === input.name)) throw new StorageBucketError(409, 'A bucket with this name already exists.');
                const bucket: Bucket = {
                    name: input.name, namespace: 'docker-bucket-' + crypto.randomUUID(), public: input.isPublic === true,
                    fileSizeLimit: input.fileSizeLimit, allowedMimeTypes: input.allowedMimeTypes?.map(type => type.toLowerCase()),
                    createdAt: new Date().toISOString(),
                };
                const rows = await runner.query('INSERT INTO settings (tenant_slug, key, value, updated_at) VALUES (?,?,?,?) ON CONFLICT (tenant_slug,key) DO NOTHING RETURNING key',
                    [tenant, registryPrefix + bucket.name, JSON.stringify(bucket), bucket.createdAt]);
                if (!rows.length) throw new StorageBucketError(409, 'A bucket with this name already exists.');
                return exposed(bucket);
            }),
            updateBucket: (name, input) => write(name, async (provider, bucket) => {
                if (!bucket.createdAt) throw new StorageBucketError(409, 'Default buckets are managed by the deployment.');
                validateLimits(input.fileSizeLimit, input.allowedMimeTypes);
                if (input.isPublic && !bucket.public && !input.confirmPublic && (await provider.listFiles!('files', '', { limit: 1 })).length) {
                    throw new StorageBucketError(409, 'Confirm that existing files will be public.');
                }
                const updated = { ...bucket, public: input.isPublic ?? bucket.public,
                    fileSizeLimit: input.fileSizeLimit, allowedMimeTypes: input.allowedMimeTypes?.map(type => type.toLowerCase()) };
                await runner.exec('UPDATE settings SET value = ?, updated_at = ? WHERE tenant_slug = ? AND key = ?',
                    [JSON.stringify(updated), new Date().toISOString(), tenant, registryPrefix + name]);
            }),
            deleteBucket: name => write(name, async (provider, bucket) => {
                if (!bucket.createdAt) throw new StorageBucketError(409, 'Default buckets are managed by the deployment.');
                if ((await provider.listFiles!('files', '', { limit: 1 })).length) throw new StorageBucketError(409, 'Remove the files before deleting this bucket.');
                await runner.exec('DELETE FROM settings WHERE tenant_slug = ? AND key = ?', [tenant, registryPrefix + name]);
            }),
            async emptyBucket() { throw new StorageBucketError(409, 'Remove individual files before deleting this bucket.'); },
        };
    };
    providerFor.deploymentBinding = {
        ...scopedDeploymentStorage(base, physicalBucket, 'docker').deploymentBinding!,
        name: 'Garage (deployment)', supportsBucketManagement: true,
    };

    async function relay(target: string, request: Request, isPublic: boolean, body?: Uint8Array<ArrayBuffer>) {
        const upstream = await transport(target, {
            method: request.method, headers: body ? { 'content-type': request.headers.get('content-type') ?? 'application/octet-stream' } : undefined,
            body, redirect: 'error', signal: request.signal,
        });
        if (!upstream.ok) {
            await upstream.body?.cancel();
            return new Response(null, { status: upstream.status === 403 && !isPublic ? 403 : 404 });
        }
        const type = upstream.headers.get('content-type') ?? 'application/octet-stream';
        const headers = new Headers({
            'content-type': type, 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer',
            'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff',
        });
        if (!isPublic || !inlineType.test(type)) headers.set('content-disposition', 'attachment');
        return new Response(upstream.body, { status: upstream.status, headers });
    }

    return { providerFor, async access(request: Request): Promise<Response | undefined> {
        const url = new URL(request.url);
        const old = url.pathname.startsWith(legacyPath + '/');
        if (!old && !url.pathname.startsWith(objectsPath + '/')) return undefined;
        const missing = () => new Response(null, { status: 404 });
        try {
            if (url.pathname.startsWith(objectsPath + '/public/') && request.method === 'GET') {
                const [tenantId, namespaceId, ...segments] = url.pathname.slice((objectsPath + '/public/').length).split('/');
                if (!tenantId || !namespaceId || !segments.length) return missing();
                const tenant = unb64(tenantId), namespace = unb64(namespaceId);
                if (b64(tenant) !== tenantId || b64(namespace) !== namespaceId || tenant.length > 256 ||
                    (namespace !== 'docker-public' && !opaqueNamespace.test(namespace))) return missing();
                return await sequential(tenant, async () => {
                    const bucket = (await list(tenant)).find(item => item.namespace === namespace && item.public);
                    if (!bucket) return missing();
                    const key = segments.map(decodeURIComponent).join('/');
                    const target = await factory(tenant, bucket).signedUrl('files', key, 60);
                    return relay(target, request, true);
                });
            }
            const key = old ? url.pathname.slice(legacyPath.length) : url.pathname.slice((objectsPath + '/signed').length);
            if ((!old && !url.pathname.startsWith(objectsPath + '/signed/')) || !key.startsWith(objectRoot) ||
                !['GET', 'PUT'].includes(request.method) || !url.searchParams.has('X-Amz-Signature') ||
                !url.searchParams.has('X-Amz-Credential')) return missing();
            const [namespaceId, tenantId, area, ...parts] = key.slice(objectRoot.length).split('/');
            if (!namespaceId || !tenantId || area !== 'files' || !parts.length) return missing();
            const namespace = unb64(namespaceId), tenant = unb64(tenantId);
            if (b64(namespace) !== namespaceId || b64(tenant) !== tenantId || tenant.length > 256 ||
                (old && namespace !== 'docker') ||
                (!defaults.some(bucket => bucket.namespace === namespace) && !opaqueNamespace.test(namespace))) return missing();
            // Download the request body before taking the bucket lock. A slow
            // upload must not stall unrelated bucket operations.
            const body = request.method === 'PUT' ? await readUpload(request, uploadLimit) : undefined;
            if (request.method === 'PUT' && !body) return new Response(null, { status: 413 });
            return await sequential(tenant, async () => {
                const bucket = defaults.find(item => item.namespace === namespace) ??
                    (await list(tenant)).find(item => item.namespace === namespace);
                if (!bucket) return missing();
                if (body) {
                    if (bucket.fileSizeLimit !== undefined && body.byteLength > bucket.fileSizeLimit) return new Response(null, { status: 413 });
                    try { validateUpload(bucket, body.byteLength, request.headers.get('content-type') ?? undefined); }
                    catch { return new Response(null, { status: 415 }); }
                }
                return relay(endpoint + key + url.search, request, false, body);
            });
        } catch {
            return new Response(null, { status: 503 });
        }
    } };
}

async function readUpload(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
    if (Number(request.headers.get('content-length')) > limit) return undefined;
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    if (reader) {
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                length += value.byteLength;
                if (length > limit) { await reader.cancel(); return undefined; }
                chunks.push(value);
            }
        } finally { reader.releaseLock(); }
    }
    const result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return result;
}
