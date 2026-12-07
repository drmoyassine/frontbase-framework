import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const template = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
const random = () => randomBytes(32).toString('hex');
const secrets = {
    SESSION_SECRET: random(),
    SETUP_TOKEN: random(),
    SETUP_EXPIRES_AT: new Date(Date.now() + 86_400_000).toISOString(),
    FRONTBASE_POSTGRES_ADMIN_PASSWORD: random(),
    FRONTBASE_POSTGRES_PASSWORD: random(),
    FRONTBASE_GARAGE_RPC_SECRET: random(),
    FRONTBASE_GARAGE_ACCESS_KEY: 'GK' + randomBytes(16).toString('hex'),
    FRONTBASE_GARAGE_SECRET_KEY: random(),
    FRONTBASE_REDIS_PASSWORD: random(),
    FRONTBASE_QUEUE_CALLBACK_SECRET: random(),
};
const env = Object.entries(secrets).reduce((content, [key, value]) => {
    const field = new RegExp('^# ' + key + '=$', 'm');
    if (!field.test(content)) throw new Error('Missing environment template field ' + key);
    return content.replace(field, key + '=' + value);
}, template.replaceAll('\r\n', '\n'));

try {
    writeFileSync('.env', env, { flag: 'wx', mode: 0o600 });
    console.log('Created .env with unique secrets for this installation.');
} catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.error('.env already exists. Keep its secrets and database settings. See the Docker upgrade guide.');
    process.exitCode = 1;
}
