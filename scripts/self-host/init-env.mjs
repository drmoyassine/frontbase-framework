import { readFileSync, writeFileSync } from 'node:fs';
import { createInstallSecrets } from './install-secrets.mjs';

const template = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
const secrets = createInstallSecrets();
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
