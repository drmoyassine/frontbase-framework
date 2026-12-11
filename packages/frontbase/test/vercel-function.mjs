// Run the actual staged Vercel Web handler against a separate HTTP libSQL
// server. This tests the artifact locally, not Vercel's hosted routing layer.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const project = process.cwd();
const stage = join(project, '.frontbase/vercel');
const require = createRequire(join(project, 'node_modules/@frontbase-framework/frontbase/package.json'));
const { serve } = require('@hono/node-server');
const { default: handler } = await import(pathToFileURL(join(stage, 'api/cms.mjs')).href);
const assets = resolve(stage, 'console-dist');
serve({
    hostname: '127.0.0.1', port: Number(process.env.PORT),
    fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === '/frontbase-admin/' || /^\/frontbase-admin\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(path)) {
            return new Response(readFileSync(join(assets, path === '/frontbase-admin/' ? path + 'index.html' : path)));
        }
        return handler.fetch(request);
    },
});
