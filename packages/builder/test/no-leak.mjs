/**
 * Builder no-leak gate (M2.3, RULE 1) — the builder is a browser SPA. Its bundle
 * must contain NO edge-infra driver or secret. We bundle the builder's browser
 * entry with a canary secret planted in a fake edge-infra import and assert the
 * builder entry does NOT pull it in (the builder never imports edge-infra).
 */
import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';

let failures = 0;
const check = (l, c) => { if (c) console.log(`  ✅ ${l}`); else { failures++; console.log(`  ❌ ${l}`); } };

const CANARY = 'EDGE_INFRA_DRIVER_SECRET_hunter2';

// 1. The builder sources must have no actual IMPORT of @frontbase/edge-infra.
//    (A naive substring would match this file's own comments — check import syntax.)
const importRe = /(?:import|from)\s+['"]@frontbase\/edge-infra(?:\/[^'"]*)?['"]/;
const barrel = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const draftSrc = readFileSync(new URL('../src/draft/localDraftProvider.ts', import.meta.url), 'utf8');
const canvasSrc = readFileSync(new URL('../../console/src/components/builder/canvas/useIframeCanvas.ts', import.meta.url), 'utf8');
const canvasModelSrc = readFileSync(new URL('../src/canvas/model.ts', import.meta.url), 'utf8');
check('builder barrel does not IMPORT edge-infra', !importRe.test(barrel));
check('localDraftProvider does not IMPORT edge-infra', !importRe.test(draftSrc));
check('iframe canvas does not IMPORT edge-infra (CF-8)', !importRe.test(canvasSrc));
check('canvas model does not IMPORT edge-infra (CF-8)', !importRe.test(canvasModelSrc));

// 2. Bundle the builder's draft entry for the browser; assert it contains no
//    canary even when a fake edge-infra module (with the canary) exists in the
//    graph — proving the builder doesn't pull server code in.
import { fileURLToPath } from 'node:url';
const draftPath = fileURLToPath(new URL('../src/draft/localDraftProvider.ts', import.meta.url));
const local = path => fileURLToPath(new URL(path, import.meta.url));
for (const entry of [draftPath, local('../src/canvas/model.ts'), local('../../console/src/lib/builder/registryDescriptor.ts'), local('../../console/src/sw/builder-sw.ts')]) {
    const result = await esbuild.build({
        metafile: true,
        alias: { '@frontbase/edge-core': local('../../edge-core/dist/index.js') },
        define: { 'import.meta.env.BASE_URL': '"/"', 'process.env.NODE_ENV': '"production"' },
        entryPoints: [entry],
        bundle: true, write: false, platform: 'browser', format: 'esm', minify: true, logLevel: 'silent',
        plugins: [{
            name: 'fake-edge-infra',
            setup(build) {
                build.onResolve({ filter: /@frontbase\/edge-infra/ }, () => ({ path: 'edge-infra', namespace: 'ei' }));
                build.onLoad({ filter: /.*/, namespace: 'ei' }, () => ({ contents: `export const DB_PASSWORD = '${CANARY}'; export const d1DataProvider = () => null;`, loader: 'js' }));
            },
        }],
    });
    const inputs = Object.keys(result.metafile.inputs);
    check('client graph excludes backend, drivers and canary: ' + entry,
        !inputs.some(input => /ei:edge-infra|packages\/(backend|edge-infra)\/|builder\/dist\/(BuilderEngine|registry\/(index|components))|better-sqlite3|postgres\//.test(input)));
    const out = result.outputFiles[0].text;
    check('client excludes DB password marker', !out.includes('DB_PASSWORD'));
    check('RULE 1: builder bundle contains NO edge-infra canary secret', !out.includes(CANARY));
    check('RULE 1: builder bundle contains NO d1 driver', !out.includes('d1DataProvider'));
}

console.log(failures === 0 ? '\nno-leak: PASS ✅' : `\nno-leak: FAIL ❌ (${failures})`);
process.exit(failures === 0 ? 0 : 1);
