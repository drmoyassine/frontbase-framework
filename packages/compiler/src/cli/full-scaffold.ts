import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

type WriteScaffoldFile = (path: string, contents: string) => void;

/** Scaffold the existing CMS deployment artifacts from the installed package. */
export function writeFullScaffold(target: string, packageName: string, version: string, write: WriteScaffoldFile): void {
    const workerName = basename(resolve(target)).toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '') || 'frontbase-app';
    const installed = './node_modules/' + packageName + '/app';
    const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
    write('package.json', json({
        name: workerName,
        version: '0.0.0',
        private: true,
        frontbase: { full: 1 },
        type: 'module',
        engines: { node: '>=22.19.0' },
        scripts: {
            start: 'node ' + installed + '/dist/node.mjs',
            'dev:cloudflare': 'wrangler dev --local --ip 127.0.0.1 --var FRONTBASE_OPEN_SETUP:1',
            'deploy:docker': 'frontbase deploy --target docker',
            'deploy:cloudflare': 'frontbase deploy --target cloudflare',
            'deploy:vercel': 'frontbase deploy --target vercel',
        },
        dependencies: { [packageName]: version },
        devDependencies: { wrangler: '4.129.1' },
    }));
    write('wrangler.jsonc', json({
        $schema: './node_modules/wrangler/config-schema.json',
        name: workerName,
        main: installed + '/dist/worker.mjs',
        compatibility_date: '2026-09-07',
        compatibility_flags: ['nodejs_compat', 'global_fetch_strictly_public'],
        no_bundle: true,
        find_additional_modules: true,
        base_dir: installed + '/dist',
        rules: [{ type: 'ESModule', globs: ['pg-worker.mjs'], fallthrough: true }],
        assets: { directory: installed + '/console-dist', binding: 'ASSETS', run_worker_first: true },
        d1_databases: [{ binding: 'DB', database_name: workerName + '-db' }],
    }));
    write('Dockerfile', [
        'FROM node:22-slim',
        'ENV NODE_ENV=production PORT=8787 HOST=0.0.0.0 APP_DB_URL=file:/data/app.db',
        'WORKDIR /app',
        'RUN mkdir /data && chown node:node /app /data',
        'COPY --chown=node:node . .',
        'USER node',
        // Resolve native optional dependencies for Linux, regardless of the CLI host's lockfile.
        'RUN npm install --omit=dev --package-lock=false --no-audit --no-fund',
        'WORKDIR /app/node_modules/' + packageName + '/app',
        'EXPOSE 8787',
        'VOLUME /data',
        'CMD ["node", "dist/node.mjs"]',
        '',
    ].join('\n'));
    const files: Record<string, string> = JSON.parse(readFileSync(new URL('./full-project.json', import.meta.url), 'utf8'));
    for (const [path, source] of Object.entries(files)) write(path, source);
    write('.dockerignore', '*\n!package.json\n!*.tgz\n');
    write('.gitignore', ['node_modules', '.wrangler', '.frontbase', '.vercel', '.env', '.env.*', '!.env.example',
        '.dev.vars', '.dev.vars.*', 'data', '*.db*', '*.tgz', ''].join('\n'));
    write('README.md', [
        '# Frontbase full app', '',
        'Run npm install. Use npx frontbase deploy --target <host> --dry-run to check a target locally.', '',
        '## Docker', '',
        'Run npx frontbase deploy --target docker. Open http://localhost:8787/frontbase-admin.',
        'PostgreSQL, Garage, Redis/BullMQ and FrontAgent are enabled by default. See .env.example for the',
        'four replica switches, external providers and first-admin setup. Use --interactive to choose services.',
        'The first run downloads model weights. Keep the named volumes across upgrades.',
        'Retrieve your private token with the following command, then open /setup#/setup?claim=<SETUP_TOKEN>.', '',
        `docker compose exec -T frontbase sh -c '. /run/frontbase/credentials.env && echo "$SETUP_TOKEN"'`, '',
        '## Cloudflare', '',
        'Run npm run dev:cloudflare for local testing. For a live Worker, run npx wrangler login,',
        'create a dedicated D1 database with npx wrangler d1 create ' + workerName + '-db,',
        'then set database_id in wrangler.jsonc or pass --d1-database-id on first deployment.',
        'Put SESSION_SECRET and SETUP_TOKEN in a private .dev.vars and add --secrets-file .dev.vars on first deploy.',
        'Run npx frontbase deploy --target cloudflare. Use /setup#/setup?claim=<SETUP_TOKEN>.', '',
        '## Vercel', '',
        'Run npx frontbase deploy --target vercel --dry-run to stage the function and console.',
        'Link .frontbase/vercel to a Vercel project with npx vercel link --cwd .frontbase/vercel.',
        'Configure durable APP_DB_URL (e.g. remote libSQL), APP_DB_AUTH_TOKEN if required, SESSION_SECRET',
        'and SETUP_TOKEN in Vercel for the intended environment. Local Docker .env values are never uploaded.',
        'Run npx frontbase deploy --target vercel for a preview. Add --prod for production.',
        'Keep .frontbase/vercel/.vercel for subsequent deploys. Use /setup#/setup?claim=<SETUP_TOKEN>.', '',
    ].join('\n'));
}
