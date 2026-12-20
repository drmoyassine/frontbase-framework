// Run from the repository root against a disposable, initialized Docker CMS.
// node docs/evidence/m4-onnx-probe.mjs <loopback-port> <fixture-directory>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 0 && port < 65536 && process.argv[3], 'Supply port and fixture directory');
const fixtures = resolve(process.argv[3]);
const audio = readFileSync(resolve(fixtures, 'speech.wav')).toString('base64');
const weights = JSON.parse(readFileSync(new URL('./m4-onnx-models.json', import.meta.url)));
const urls = new Map();
for (const [file, { url, sha256 }] of Object.entries(weights)) {
    assert.match(file, /^[\w.-]+\.(onnx|json|ort)$/);
    const hash = createHash('sha256');
    for await (const bytes of createReadStream(resolve(fixtures, 'models', file))) hash.update(bytes);
    assert.equal(hash.digest('hex'), sha256, file);
    urls.set(url, file);
}
const { chromium } = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const { buildSync } = createRequire(resolve('packages/console/package.json'))('esbuild');
// Only bridge the installation APIs. Inference runs in the container's deployed chunks.
const installer = buildSync({
    stdin: {
        contents: "export {prepareOfflineShell} from './packages/frontagent/src/offline/prepare.ts';" +
            "export {loadVisitorMiniLMAsset} from './packages/console/src/components/agent/miniLMAssets.ts'",
        resolveDir: process.cwd(), loader: 'ts',
    },
    bundle: true, format: 'iife', globalName: 'installer', write: false,
    alias: { '@frontbase/agent/browser-models': resolve('packages/agent/src/browser-models.ts') },
}).outputFiles[0].text;

// A loopback proxy lets the offline phase lose its actual origin, including the model mirror.
let localPort = 0;
const proxy = createServer((req, res) => {
    if (req.url.startsWith('/fixture-weights/')) {
        const file = req.url.slice('/fixture-weights/'.length);
        if (!Object.hasOwn(weights, file)) return res.writeHead(404).end();
        const path = resolve(fixtures, 'models', file);
        res.writeHead(200, { 'Content-Length': statSync(path).size, 'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/octet-stream' });
        return createReadStream(path).pipe(res);
    }
    const upstream = request({ hostname: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers }, r => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
});
async function connect() {
    await new Promise(ok => proxy.listen(localPort, '127.0.0.1', ok));
    localPort = proxy.address().port;
}
async function disconnect() {
    if (proxy.listening) await new Promise(ok => { proxy.close(ok); proxy.closeAllConnections(); });
}

const profile = mkdtempSync(resolve(tmpdir(), 'fb-onnx-test-'));
let context;
try {
    await connect();
    const origin = 'http://127.0.0.1:' + localPort;
    const root = origin + '/frontbase-admin/';
    const { assets } = await (await fetch(root + 'offline-assets.json')).json();
    const chunk = prefix => {
        const matches = assets.filter(x => x.startsWith('assets/' + prefix + '-'));
        assert.equal(matches.length, 1);
        return root + matches[0];
    };
    const mini = chunk('miniLM'), attachments = chunk('workspaceAttachments');
    const seen = new Set();
    let initial;
    for (const offline of [false, true]) {
        context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true });
        if (offline) await context.setOffline(true);
        else await context.route('https://huggingface.co/**', async route => {
            const file = urls.get(route.request().url());
            if (!file) return route.abort();
            seen.add(file);
            return route.fulfill({ status: 302, headers: {
                Location: origin + '/fixture-weights/' + file, 'Access-Control-Allow-Origin': '*',
            } });
        });
        const page = context.pages()[0] ?? await context.newPage();
        const response = await page.goto(root, { waitUntil: 'domcontentloaded', timeout: 90000 });
        assert.equal(response.status(), 200);
        assert.equal(new URL(response.url()).pathname, '/frontbase-admin/', 'Initialize the CMS before testing');
        if (offline) {
            assert(response.fromServiceWorker());
            assert.equal(await page.evaluate(() => navigator.onLine), false);
        } else {
            await page.evaluate(installer + ';window.testInstaller=installer;void 0');
            await page.evaluate(async () => {
                const signal = new AbortController().signal;
                for (const key of ['encoder', 'tokenizer']) await window.testInstaller.loadVisitorMiniLMAsset(key, signal, true);
                await window.testInstaller.prepareOfflineShell({ surface: 'workspace', assets: [] });
            });
        }
        const result = await page.evaluate(async ({ mini, attachments, audio, offline }) => {
            const ranker = await import(mini);
            const signal = AbortSignal.timeout(180000);
            const matches = [];
            for (const query of ['How warm will it be tomorrow?', 'Show me my appointment schedule.']) {
                const advice = await ranker.adviseWorkspaceTurn(query, [
                    { name: 'calendar', description: 'Check scheduled appointments and meetings.' },
                    { name: 'weather', description: 'Forecast the outdoor temperature and rain tomorrow.' },
                    { name: 'calculator', description: 'Multiply or divide two numbers.' },
                ], signal);
                const { name, similarity } = advice.ranking[0];
                matches.push({ name, similarity, dimensions: advice.queryVector.length, norm: Math.hypot(...advice.queryVector) });
            }
            ranker.disposeMiniLM();
            const { readWorkspaceAttachments } = await import(attachments);
            const canvas = document.createElement('canvas');
            canvas.width = 850;
            canvas.height = 168;
            const pen = canvas.getContext('2d');
            pen.fillStyle = 'white';
            pen.fillRect(0, 0, 850, 168);
            pen.fillStyle = 'black';
            pen.font = 'bold 74px Arial';
            pen.fillText(offline ? 'FRONTBASE 5826' : 'FRONTBASE 2468', 48, 112);
            const png = await new Promise(ok => canvas.toBlob(ok));
            const [image] = await readWorkspaceAttachments([new File([png], 'sample.png', { type: 'image/png' })], false, signal);
            const wav = Uint8Array.from(atob(audio), ch => ch.charCodeAt(0));
            const [speech] = await readWorkspaceAttachments([new File([wav], 'sample.wav', { type: 'audio/wav' })], false, signal);
            return { matches, ocr: image.text, transcription: speech.text };
        }, { mini, attachments, audio, offline });
        console.log({ offline, ...result });
        assert.deepEqual(result.matches.map(x => x.name), ['weather', 'calendar']);
        assert(result.matches.every(x => x.dimensions === 384 && x.similarity > 0 && Math.abs(x.norm - 1) < 0.001));
        assert.equal(result.ocr.toUpperCase().replace(/\s/g, ''), offline ? 'FRONTBASE5826' : 'FRONTBASE2468');
        assert.match(result.transcription, /^the quick brown fox jumps over the lazy dog[.]?$/i);
        if (!offline) {
            assert.equal(seen.size, urls.size);
            initial = result.matches;
            await context.close();
            context = undefined;
            await disconnect();
        } else {
            assert.deepEqual(result.matches, initial);
            await connect();
            await context.setOffline(false);
            assert.equal((await page.reload({ waitUntil: 'domcontentloaded' })).status(), 200);
            assert.equal(await page.evaluate(async () => (await fetch('/health')).status), 200);
            console.log('Reconnected to Docker');
        }
    }
} finally {
    await context?.close();
    await disconnect();
    rmSync(profile, { recursive: true, force: true });
}
