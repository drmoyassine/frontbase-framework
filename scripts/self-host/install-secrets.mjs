import { randomBytes } from 'node:crypto';

export function createInstallSecrets() {
    const random = () => randomBytes(32).toString('hex');
    return {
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
}
