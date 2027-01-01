import { stockProfile } from '../../../packages/agent/dist/model-registry.js';
import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import type { WorkspaceAI } from '@frontbase/backend';
import type { DbRunner } from '@frontbase/edge-infra';
import { requestHostedCompletion } from './hosted-frontagent.js';
import { createGarageStorage } from './garage-storage.js';

type Env = Record<string, string | undefined>;
const sqlite = 'file:/data/app.db';
const postgresMarker = '/data/.compose-postgres';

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
    // Match the single llama-server slot configured in start-frontagent.sh.
    const contextWindow = Number(env.FRONTAGENT_CONTEXT || 4096);
    if (enabled('AGENT') && (!Number.isSafeInteger(contextWindow) || contextWindow <= 0)) {
        throw new Error('Set FRONTAGENT_CONTEXT to a positive number of tokens.');
    }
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
    const garageCredentials = enabled('GARAGE') && !env.STORAGE_ACCESS_KEY_ID
        ? { accessKey: secret(env, 'FRONTBASE_GARAGE_ACCESS_KEY'), secretKey: secret(env, 'FRONTBASE_GARAGE_SECRET_KEY') }
        : undefined;
    return { env, bundledPostgres,
        garage: (runner: DbRunner) => garageCredentials && createGarageStorage(runner, garageCredentials.accessKey, garageCredentials.secretKey),
        workspaceAI: enabled('AGENT') ? dockerBinding(env, contextWindow) : undefined };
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

function dockerBinding(env:Env,contextWindow:number):WorkspaceAI {
    const selected=stockProfile(env.FRONTAGENT_PROFILE || 'qwen');
    const vision=env.FRONTAGENT_VISION==='1';
    if (!['0','1'].includes(env.FRONTAGENT_VISION ?? '0') || (vision && !selected.projector))
        throw Error('Invalid vision setting for the selected Docker profile.');
    const model=selected.alias;
    return {
        model, contextWindow, vision,
        hosted: true,
        reviewClock(tick) {
            // No browser connection is required. Do not overlap local ticks or
            // keep a stopped host alive. Database claims also protect replicas.
            const poll = async () => {
                try { await tick(); }
                catch { console.warn('FrontAgent schedule check unavailable'); }
                finally { setTimeout(poll, 15000).unref(); }
            };
            setTimeout(poll, 1000).unref();
        },
        label: 'FrontAgent · Docker Hosted · ' + selected.model.replace(' Q4_K_M',''),
        async run(selected, input, signal) {
            if (selected !== model) throw new Error('Unknown hosted model');
            const response = await requestHostedCompletion(model, input, signal);
            if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
                await response.body?.cancel();
                throw new Error('Hosted model unavailable');
            }
            return response.body;
        },
    };
}
