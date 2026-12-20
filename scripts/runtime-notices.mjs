import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzleNotice } from './stage-verified-drizzle.mjs';

export const agentNotice = 'The bundled Supabase SDK retains its upstream JavaScript and license. The WebAuthn declaration contains the release compatibility correction.';

// Keep attribution identical across npm and Docker without staging the npm trees.
export function stageNotices(root, output) {
    mkdirSync(output, { recursive: true });
    cpSync(resolve(root, 'LICENSE'), resolve(output, 'LICENSE'));
    cpSync(resolve(root, 'packages/liteparse/node_modules/xlsx/LICENSE'), resolve(output, 'LICENSE-SHEETJS'));
    writeFileSync(resolve(output, 'NOTICE'), drizzleNotice + '\n'
        + 'Bundled @supabase/auth-js 2.117.3 with a declaration-only WebAuthn compatibility correction. The upstream license and JavaScript are retained.\n');
}

export function stageDockerNotices(root, output) {
    stageNotices(root, output);
    writeFileSync(resolve(output, 'NOTICE-agent'), agentNotice + '\n');
    writeFileSync(resolve(output, 'NOTICE-backend'), drizzleNotice + '\n');
}
