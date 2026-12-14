import { chownSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { garageVolumeInitialized } from './garage-state.mjs';
import { createInstallSecrets } from './install-secrets.mjs';

const generated = createInstallSecrets();
const env = process.env;

function readCredentials(service) {
    try {
        return JSON.parse(readFileSync(`/credentials/${service}/values.json`, 'utf8'));
    } catch (error) {
        if (error.code !== 'ENOENT') throw new Error(`Cannot read saved ${service} credentials.`);
        return {};
    }
}

function credentials(service, keys, initialized = false) {
    const saved = readCredentials(service);
    return Object.fromEntries(keys.map(key => {
        const value = env[key] || saved[key];
        if (initialized && !value) {
            throw new Error(`Set the existing ${key} in the Compose environment to adopt the initialized ${service} volume.`);
        }
        return [key, value || generated[key]];
    }));
}

function writePrivateFile(directory, name, content, uid) {
    const temporary = mkdtempSync(join(directory, '.write-'));
    const file = join(temporary, name);
    try {
        writeFileSync(file, content, { mode: 0o600 });
        if (uid) chownSync(file, uid, uid);
        renameSync(file, join(directory, name));
    } finally {
        if (existsSync(file)) unlinkSync(file);
        rmdirSync(temporary);
    }
}

function saveCredentials(service, saved, runtime, uid = 0) {
    const directory = `/credentials/${service}`;
    writePrivateFile(directory, 'values.json', JSON.stringify(saved), 0);
    const assignments = Object.entries(runtime).map(([key, value]) => `${key}='${value.replaceAll("'", "'\\''")}'`);
    writePrivateFile(directory, 'credentials.env', assignments.join('\n') + '\n', uid);
}

function enabled(service) {
    const key = `FRONTBASE_${service}_REPLICAS`;
    const value = env[key];
    if (value !== '0' && value !== '1') throw new Error(`${key} must be 0 or 1.`);
    return value === '1';
}

function hasFiles(path) {
    return existsSync(path) && readdirSync(path).length > 0;
}

try {
    const postgres = enabled('POSTGRES') && credentials('postgres', [
        'FRONTBASE_POSTGRES_ADMIN_PASSWORD', 'FRONTBASE_POSTGRES_PASSWORD',
    ], existsSync('/previous/postgres/PG_VERSION'));
    const garage = enabled('GARAGE') && credentials('garage', [
        'FRONTBASE_GARAGE_RPC_SECRET', 'FRONTBASE_GARAGE_ACCESS_KEY', 'FRONTBASE_GARAGE_SECRET_KEY',
    ], garageVolumeInitialized('/previous/garage'));
    const redis = enabled('REDIS') && credentials('redis', ['FRONTBASE_REDIS_PASSWORD'],
        hasFiles('/previous/redis/appendonlydir') || existsSync('/previous/redis/dump.rdb'));
    const saved = readCredentials('frontbase');
    const setupToken = env.SETUP_TOKEN || saved.SETUP_TOKEN || generated.SETUP_TOKEN;
    const defaultExpiry = env.SETUP_TOKEN ? '' : generated.SETUP_EXPIRES_AT;
    const tools = { FRONTBASE_TOOLS_KEY: saved.FRONTBASE_TOOLS_KEY || crypto.randomUUID()+crypto.randomUUID() };
    saveCredentials('tools',tools,tools,1000);
    const app = {
        ...tools,
        SESSION_SECRET: env.SESSION_SECRET?.trim() || saved.SESSION_SECRET || '',
        SETUP_TOKEN: setupToken,
        SETUP_EXPIRES_AT: env.SETUP_EXPIRES_AT || (setupToken === saved.SETUP_TOKEN ? saved.SETUP_EXPIRES_AT : defaultExpiry),
        FRONTBASE_QUEUE_CALLBACK_SECRET: env.FRONTBASE_QUEUE_CALLBACK_SECRET || saved.FRONTBASE_QUEUE_CALLBACK_SECRET || generated.FRONTBASE_QUEUE_CALLBACK_SECRET,
    };

    if (postgres) saveCredentials('postgres', postgres, {
        POSTGRES_PASSWORD: postgres.FRONTBASE_POSTGRES_ADMIN_PASSWORD,
        FRONTBASE_POSTGRES_PASSWORD: postgres.FRONTBASE_POSTGRES_PASSWORD,
    });
    if (garage) saveCredentials('garage', garage, {
        GARAGE_RPC_SECRET: garage.FRONTBASE_GARAGE_RPC_SECRET,
        GARAGE_DEFAULT_ACCESS_KEY: garage.FRONTBASE_GARAGE_ACCESS_KEY,
        GARAGE_DEFAULT_SECRET_KEY: garage.FRONTBASE_GARAGE_SECRET_KEY,
    });
    if (redis) saveCredentials('redis', redis, redis);
    saveCredentials('frontbase', app, {
        ...app,
        ...(postgres && { FRONTBASE_POSTGRES_PASSWORD: postgres.FRONTBASE_POSTGRES_PASSWORD }),
        ...(garage && {
            FRONTBASE_GARAGE_ACCESS_KEY: garage.FRONTBASE_GARAGE_ACCESS_KEY,
            FRONTBASE_GARAGE_SECRET_KEY: garage.FRONTBASE_GARAGE_SECRET_KEY,
        }),
        ...redis,
    }, 1000); // The application image runs as the non-root node user.
    console.log('Frontbase Compose credentials are ready.');
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
