import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { scopedDeploymentStorage, sigv4StorageProvider, type DbRunner, type StorageProviderFactory } from '@frontbase/edge-infra';
import { requestHostedCompletion } from './hosted-frontagent.js';

type Env = Record<string, string | undefined>;
const sqlite = 'file:/data/app.db';
const postgresMarker = '/data/.compose-postgres';
const garageEndpoint = 'http://s3-garage:3900';
const storagePath = '/_frontbase/garage';
const garageBucket = 'frontbase';
const garageNamespace = 'docker';
const garageObjectPrefix = `/${garageBucket}/frontbase/v1/${Buffer.from(garageNamespace).toString('base64url')}/`;
const model = 'qwen3.5-0.8b';

function secret(env: Env, key: string): string {
    if (!env[key] || env[key]!.length < 24) {
        throw new Error(`Set ${key} in .env or run scripts/self-host/init-env.mjs for a new install.`);
    }
    return env[key]!;
}

/** Compose supplies fixed host bindings. Explicit provider configuration wins. */
export function composeServices(input: Env) {
    const env = { ...input };
    const switches = ['POSTGRES', 'GARAGE', 'REDIS', 'AGENT'] as const;
    for (const service of switches) {
        if (!['0', '1'].includes(env[`FRONTBASE_${service}_REPLICAS`] ?? '1')) {
            throw new Error(`FRONTBASE_${service}_REPLICAS must be 0 or 1.`);
        }
    }
    const enabled = (service: typeof switches[number]) => env[`FRONTBASE_${service}_REPLICAS`] !== '0';
    let bundledPostgres = false;
    if (env.APP_DB_URL === '@compose-default') {
        if (env.APP_DB_POSTGREST_URL || env.APP_DB_POSTGREST_TOKEN || env.APP_DB_D1_DATABASE_ID || env.APP_DB_D1_ACCOUNT_ID) {
            delete env.APP_DB_URL;
        } else if (existsSync(postgresMarker) || (enabled('POSTGRES') && !existsSync('/data/app.db'))) {
            if (!enabled('POSTGRES')) {
                throw new Error('This volume uses bundled PostgreSQL. Configure APP_DB_URL explicitly before disabling it.');
            }
            const password = encodeURIComponent(secret(env, 'FRONTBASE_POSTGRES_PASSWORD'));
            env.APP_DB_URL = `postgresql://frontbase:${password}@postgres:5432/frontbase?connect_timeout=3`;
            bundledPostgres = true;
        } else {
            env.APP_DB_URL = sqlite;
        }
    }

    if (enabled('REDIS')) {
        const redisUrl = `redis://:${encodeURIComponent(secret(env, 'FRONTBASE_REDIS_PASSWORD'))}@redis:6379`;
        if (!env.FRONTBASE_CACHE && !env.FRONTBASE_CACHE_URL) {
            env.FRONTBASE_CACHE = JSON.stringify({ provider: 'redis', url: redisUrl + '/1' });
        }
        if (!env.FRONTBASE_QUEUE && !env.BULLMQ_REDIS_URL && !env.QSTASH_TOKEN) {
            secret(env, 'FRONTBASE_QUEUE_CALLBACK_SECRET');
            env.FRONTBASE_QUEUE = JSON.stringify({ provider: 'bullmq', url: redisUrl + '/0' });
        }
    }
    if (Boolean(env.STORAGE_ACCESS_KEY_ID) !== Boolean(env.STORAGE_SECRET_ACCESS_KEY)) {
        throw new Error('Set both external STORAGE credentials or remove them to use bundled Garage.');
    }
    const garage = enabled('GARAGE') && !env.STORAGE_ACCESS_KEY_ID
        ? garageBinding(secret(env, 'FRONTBASE_GARAGE_ACCESS_KEY'), secret(env, 'FRONTBASE_GARAGE_SECRET_KEY'))
        : undefined;
    return { env, bundledPostgres, garage, workspaceAI: enabled('AGENT') ? workspaceAI : undefined };
}

export async function waitForComposePostgres(runner: DbRunner) {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
        try {
            await runner.query('SELECT 1');
            return;
        } catch {
            await wait(1000);
        }
    }
    throw new Error('Bundled PostgreSQL did not accept the Frontbase application login. Check the database service and .env.');
}

export function markComposePostgres() {
    writeFileSync(postgresMarker, 'postgres\n', { mode: 0o600 });
}

const workspaceAI = {
    model,
    hosted: true,
    label: 'FrontAgent · Docker Hosted · Qwen3.5-0.8B',
    async run(selected: string, input: { messages: { role: string; content: string }[]; stream: true; max_tokens: number }, signal?: AbortSignal) {
        if (selected !== model) throw new Error('Unknown hosted model');
        const response = await requestHostedCompletion(model, input, signal);
        if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
            await response.body?.cancel();
            throw new Error('Hosted model unavailable');
        }
        return response.body;
    },
};

function garageBinding(accessKeyId: string, secretAccessKey: string) {
    // This transport is dedicated to the fixed Docker service. It is never
    // used by connected accounts, workflows, or user-configured endpoints.
    const base = sigv4StorageProvider({
        endpoint: garageEndpoint, region: 'garage', accessKeyId, secretAccessKey,
        fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
    });
    const scoped = scopedDeploymentStorage(base, garageBucket, garageNamespace);
    const sameOrigin = (presigned: string) => {
        const url = new URL(presigned);
        return storagePath + url.pathname + url.search;
    };
    const providerFor: StorageProviderFactory = (tenant, request) => {
        const provider = scoped(tenant, request);
        return {
            ...provider,
            async signedUrl(...args) { return sameOrigin(await provider.signedUrl(...args)); },
            async signedUploadUrl(...args) { return sameOrigin(await provider.signedUploadUrl(...args)); },
        };
    };
    providerFor.deploymentBinding = { ...scoped.deploymentBinding!, name: 'Garage (deployment)' };
    return {
        providerFor,
        async access(request: Request): Promise<Response | undefined> {
            const url = new URL(request.url);
            if (!url.pathname.startsWith(storagePath + '/')) return undefined;
            const key = url.pathname.slice(storagePath.length);
            const eligible = (request.method === 'GET' || request.method === 'PUT')
                && key.startsWith(garageObjectPrefix)
                && url.searchParams.has('X-Amz-Signature')
                && url.searchParams.has('X-Amz-Credential');
            if (!eligible) return new Response(null, { status: 404 });
            const headers = new Headers();
            let body: Uint8Array<ArrayBuffer> | undefined;
            if (request.method === 'PUT') {
                body = await readUpload(request);
                if (!body) return new Response(null, { status: 413 });
                headers.set('content-type', request.headers.get('content-type') ?? 'application/octet-stream');
            }
            try {
                const response = await fetch(garageEndpoint + key + url.search, {
                    method: request.method, headers, body, redirect: 'error', signal: request.signal,
                });
                if (!response.ok) {
                    await response.body?.cancel();
                    return new Response(null, { status: response.status === 403 ? 403 : 404 });
                }
                return new Response(response.body, { status: response.status, headers: {
                    'content-type': response.headers.get('content-type') ?? 'application/octet-stream',
                    'cache-control': 'private, no-store',
                    'referrer-policy': 'no-referrer',
                    'content-disposition': 'attachment',
                    'content-security-policy': "default-src 'none'; sandbox",
                    'x-content-type-options': 'nosniff',
                } });
            } catch {
                return new Response(null, { status: 503 });
            }
        },
    };
}

async function readUpload(request: Request): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const limit = 10 * 1024 * 1024;
    if (Number(request.headers.get('content-length')) > limit) return undefined;
    const reader = request.body?.getReader();
    if (!reader) return new Uint8Array();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > limit) {
                await reader.cancel();
                return undefined;
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    return new Uint8Array(Buffer.concat(chunks, length));
}
