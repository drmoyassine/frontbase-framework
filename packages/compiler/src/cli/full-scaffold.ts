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
        type: 'module',
        engines: { node: '>=22.19.0' },
        scripts: {
            start: 'node ' + installed + '/dist/node.mjs',
            'dev:cloudflare': 'wrangler dev --local --ip 127.0.0.1 --var FRONTBASE_OPEN_SETUP:1',
            'deploy:cloudflare': 'wrangler deploy',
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
        'ENV NODE_ENV=production PORT=8787 APP_DB_URL=file:/data/frontbase.db',
        'WORKDIR /app',
        'RUN mkdir /data && chown node:node /app /data',
        'COPY --chown=node:node . .',
        'USER node',
        'RUN npm install --omit=dev --package-lock=false --no-audit --no-fund',
        'EXPOSE 8787',
        'VOLUME /data',
        'CMD ["npm", "start"]',
        '',
    ].join('\n'));
    write('compose.yaml', [
        'services:',
        '  frontbase:',
        '    build: .',
        '    ports:',
        '      - "127.0.0.1:${FRONTBASE_PORT:-8787}:8787"',
        '    environment:',
        '      FRONTBASE_OPEN_SETUP: "${FRONTBASE_OPEN_SETUP:-1}"',
        '    volumes:',
        '      - frontbase-data:/data',
        'volumes:',
        '  frontbase-data:',
        '',
    ].join('\n'));
    const ignored = ['node_modules', '.git', '.wrangler', '.env', '.env.*', '.dev.vars', '.dev.vars.*', 'data', ''];
    write('.gitignore', ignored.join('\n'));
    write('.dockerignore', ignored.join('\n'));
    write('README.md', [
        '# Frontbase full app',
        '',
        '## Docker',
        '',
        'Run docker compose up --build and visit http://127.0.0.1:8787/frontbase-admin.',
        'The app uses SQLite on its named volume. Create the first admin in the browser.',
        'The generated stack binds the port to loopback. Docker resolves native dependencies for Linux inside the image.',
        '',
        '## Cloudflare',
        '',
        'Run npm install and npm run dev:cloudflare. Open /frontbase-admin on the local Wrangler URL.',
        'For a remote deployment, create a dedicated D1 database and add its database_id to wrangler.jsonc.',
        'Set SESSION_SECRET and SETUP_TOKEN as Worker secrets before running npm run deploy:cloudflare.',
        'Complete setup at /setup with the token. The local dev command enables open setup only for its local run.',
        '',
    ].join('\n'));
}
