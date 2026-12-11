import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { DeployOptions } from './deploy.js';

export function isFullProject(cwd: string): boolean {
    const file = join(cwd, 'package.json');
    if (!existsSync(file)) return false;
    const project = JSON.parse(readFileSync(file, 'utf8'));
    return project.frontbase?.full === 1;
}

async function chooseServices(cwd: string) {
    const { readLine } = await import('./interactive.js');
    const env = join(cwd, '.env');
    if (existsSync(env)) throw new Error('Edit the existing .env to change services, or deploy without --interactive.');
    if (!process.stdin.isTTY) throw new Error('--interactive requires a terminal');
    const values = [];
    for (const [key, label] of [['POSTGRES', 'PostgreSQL (otherwise SQLite)'], ['AGENT', 'FrontAgent'],
        ['GARAGE', 'Garage S3'], ['REDIS', 'Redis and BullMQ']]) {
        let reply: string;
        do {
            reply = (await readLine('Include ' + label + '? [Y/n] ', false)).trim().toLowerCase();
        } while (!['', 'y', 'yes', 'n', 'no'].includes(reply));
        values.push('FRONTBASE_' + key + '_REPLICAS=' + (reply.startsWith('n') ? '0' : '1'));
    }
    writeFileSync(env, values.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
}

// Only fixed commands use the Windows shell. User paths are passed to Node
// as discrete arguments, never interpolated into a command string.
async function execute(cwd: string, bin: string, args: string[], json = false) {
    return new Promise<number>((done, reject) => {
        const child = spawn(bin, args, {
            cwd, stdio: ['inherit', json ? 2 : 'inherit', 'inherit'],
            shell: bin === 'npx' && process.platform === 'win32',
        });
        child.once('error', reject);
        child.once('close', code => done(code ?? 1));
    });
}

function stageVercel(cwd: string) {
    const app = join(cwd, 'node_modules', '@frontbase-framework', 'frontbase', 'app');
    const stage = join(cwd, '.frontbase', 'vercel');
    const config = JSON.parse(readFileSync(join(cwd, 'vercel.json'), 'utf8'));
    if (config.outputDirectory !== 'console-dist') throw new Error('Expected console-dist as the Vercel output directory');
    // Vercel discovers functions before running buildCommand. Only ship the
    // bundled function and static assets, never the Docker project or .env.
    mkdirSync(join(stage, 'api'), { recursive: true });
    // Keep Vercel's route discovery and per-request dev transforms off the
    // multi-megabyte bundle. The static import is traceable at build time.
    cpSync(join(app, 'dist/vercel.mjs'), join(stage, 'function.mjs'));
    writeFileSync(join(stage, 'api/cms.mjs'), "import handler from '../function.mjs'; export default handler;\n");
    cpSync(join(app, 'console-dist'), join(stage, 'console-dist'), { recursive: true });
    cpSync(join(cwd, 'vercel.json'), join(stage, 'vercel.json'));
    const { name } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
    // A package boundary keeps npm exec from moving up to the Docker project.
    writeFileSync(join(stage, 'package.json'), JSON.stringify({ name, private: true, type: 'module', engines: { node: '22.x' } }));
    writeFileSync(join(stage, '.vercelignore'), '.env*\n.dev.vars*\n*.tgz\nnode_modules/\n');
    if (!existsSync(join(stage, 'console-dist/frontbase-admin/index.html'))) throw new Error('Vercel console assets missing');
}

export async function deployFull(cwd: string, opts: DeployOptions) {
    const target = opts.target ?? 'cloudflare';
    const fail = (summary: string) => ({ ok: false, summary });
    if (opts.adminEmail || opts.adminPassword || opts.adminRole || opts.setupToken || opts.setupLink ||
        opts.setupTtlMinutes !== undefined || opts.sessionSecret || opts.appName || opts.denoProjectId ||
        opts.cloud || opts.externalStateConfigured || opts.baseDomain || (opts.outDir && opts.outDir !== 'dist')) {
        return fail('Configure the full app in .env, wrangler.jsonc and Worker secrets, or Vercel project settings. See the generated README.');
    }
    if (opts.prod && target !== 'vercel') return fail('--prod requires --target vercel');
    if ((opts.d1DatabaseId || opts.secretsFile) && target !== 'cloudflare') return fail('D1 and Worker secrets require --target cloudflare');
    if (opts.interactive && (target !== 'docker' || opts.dryRun)) return fail('Use --interactive for a live Docker deploy only');
    try {
        let code: number;
        if (target === 'docker') {
            if (opts.interactive) await chooseServices(cwd);
            code = await execute(cwd, 'docker', ['compose', '-f', 'compose.yaml', ...(opts.dryRun
                ? ['config', '--quiet'] : ['up', '--build', '-d', '--wait'])], opts.json);
        } else if (target === 'cloudflare') {
            const file = join(cwd, 'wrangler.jsonc');
            if (opts.d1DatabaseId) {
                if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(opts.d1DatabaseId)) return fail('Invalid D1 database ID');
                const config = JSON.parse(readFileSync(file, 'utf8'));
                const binding = config.d1_databases?.find((entry: { binding: string }) => entry.binding === 'DB');
                if (!binding || (binding.database_id && binding.database_id !== opts.d1DatabaseId)) return fail('Check the existing DB binding in wrangler.jsonc');
                binding.database_id = opts.d1DatabaseId;
                if (!opts.dryRun) writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
            }
            const args = [join(cwd, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--config', file, '--keep-vars'];
            if (opts.dryRun) args.push('--dry-run');
            if (opts.secretsFile) args.push('--secrets-file', resolve(cwd, opts.secretsFile));
            code = await execute(cwd, process.execPath, args, opts.json);
        } else if (target === 'vercel') {
            stageVercel(cwd);
            if (opts.dryRun) return { ok: true, summary: 'Staged Vercel function and assets in .frontbase/vercel' };
            code = await execute(cwd, 'npx', ['--yes', '--package=vercel@69.0.0', '--', 'vercel', 'deploy', '--cwd', '.frontbase/vercel', ...(opts.prod ? ['--prod'] : [])], opts.json);
        } else return fail('Full app targets are docker, cloudflare and vercel');
        return code === 0 ? { ok: true, summary: target + (opts.dryRun ? ' validated' : ' deployed') }
            : fail(target + ' command exited with code ' + code);
    } catch (error) {
        // A JSON parse error may include fragments from a user's configuration.
        return fail(error instanceof SyntaxError ? 'Invalid JSON in the deployment configuration' :
            error instanceof Error ? error.message : String(error));
    }
}
