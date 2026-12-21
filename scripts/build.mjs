import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stageDockerNotices } from './runtime-notices.mjs';
import { buildTarget } from './build-target.mjs';

const args = process.argv.slice(2);
const target = buildTarget(args);
const cwd = fileURLToPath(new URL('../', import.meta.url));
function run(command, args) {
    const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
}

// pnpm run supplies its JS entry. Avoid shell expansion of the dependency filter.
function pnpm(...args) {
    if (!process.env.npm_execpath) throw new Error('Use pnpm build to invoke the workspace build');
    run(process.execPath, [process.env.npm_execpath, ...args]);
}
if (target === 'all') {
    pnpm('-r', 'build');
} else {
    // Build workspace dependencies first, without the other examples or npm staging.
    pnpm('--filter', '@frontbase/example-cf-full^...', '--filter', '@frontbase/frontagent...', 'run', 'build');
    run(process.execPath, ['examples/cf-full/build.mjs', ...args]);
    if (target === 'docker') {
        stageDockerNotices(cwd, fileURLToPath(new URL('../examples/cf-full/dist/notices/', import.meta.url)));
    }
}
