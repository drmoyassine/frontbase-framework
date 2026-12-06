// Run from the checkout: node scripts/benchmark-device-inference.mjs MODEL.gguf [chrome.exe]
// Set FRONTBASE_BENCH_ENGINES=tesseracted,wllama,zig,zig-fast-256 to include the public demo (0.53 GB).
// FRONTBASE_BENCH_CONTEXTS defaults to 4096,8192,32768. Repeat zero is the untimed warm-up.
import assert from 'node:assert/strict';
import { cpus, totalmem, freemem } from 'node:os';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = join(root, 'packages/console');
const requireConsole = createRequire(join(pkg, 'package.json'));
const { createServer } = await import(pathToFileURL(requireConsole.resolve('vite/package.json').replace(/package\.json$/, 'dist/node/index.js')));
const { chromium } = createRequire(join(root, 'examples/cf-full/package.json'))('@playwright/test');
if (!process.argv[2]) throw new Error('Usage: node scripts/benchmark-device-inference.mjs MODEL.gguf [chrome executable]');
const gguf = resolve(process.argv[2]);
const bytes = (await stat(gguf)).size;
const contexts = (process.env.FRONTBASE_BENCH_CONTEXTS ?? '4096,8192,32768').split(',').map(Number);
const engines = (process.env.FRONTBASE_BENCH_ENGINES ?? 'wllama,zig').split(',');
assert.ok(contexts.every(n => [4096,8192,32768].includes(n)), 'Choose 4096, 8192 or 32768 for the context');
assert.ok(engines.every(name => ['tesseracted','zig','zig-fast-256','wllama'].includes(name)), 'Unknown benchmark engine');
const base = '/frontbase-admin/';
const weights = '/api/edge-workspace-models/weights/qwen35-08b-q4km-v1.gguf';

const server = await createServer({
    configFile: false, root: pkg, base, logLevel: 'error',
    resolve: { alias: { '@': join(pkg, 'src') } },
    optimizeDeps: { noDiscovery: true, include: ['@wllama/wllama'] },
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [{ name: 'local-cpu-benchmark', configureServer(server) {
        server.middlewares.use((req, res, next) => {
            if (req.url === '/bench') {
                res.setHeader('Content-Type', 'text/html');
                res.end('<!doctype html><iframe allow="cross-origin-isolated" src="/frontbase-admin/benchmark-frame"></iframe>');
            } else if (req.url === base + 'benchmark-frame') {
                res.setHeader('Content-Type', 'text/html');
                res.setHeader('Document-Isolation-Policy', 'isolate-and-credentialless');
                res.end('<!doctype html><title>Warm inference benchmark</title>');
            } else if (req.url === weights) {
                res.setHeader('Content-Length', bytes);
                res.setHeader('Content-Type','application/octet-stream');
                res.setHeader('ETag', '"local-qwen35-08b-q4km"');
                if (req.method === 'HEAD') res.end();
                else createReadStream(gguf).on('error', e => res.destroy(e)).pipe(res);
            } else next();
        });
    } }],
});
// The public page clamps its selector to 8192. For larger settings call the
// same published worker from an isolated benchmark document in this browser.
// Only the harness document is synthesized. Worker, WASM and weights load from
// the demo's ordinary public URLs. Its done.ctx is the native allocation.
async function benchmarkTesseractedWorker(context, nctx) {
    const page = await context.newPage();
    const harness = 'https://tesseracted.com/experiments-llm-os/frontbase-local-benchmark.html';
    try {
        await page.route(harness, route => route.fulfill({
            contentType: 'text/html', body: '<!doctype html><title>Direct worker benchmark</title>',
            headers:{'Document-Isolation-Policy':'isolate-and-credentialless',
                'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}
        }));
        await page.goto(harness);
        assert.equal(await page.evaluate(() => crossOriginIsolated),true);
        const boot = await page.evaluate(async nctx => {
            const w = window.benchWorker = new Worker('worker.js');
            window.workerCall = (request, target, timeout) => new Promise((resolve,reject) => {
                let answer = '';
                const timer = setTimeout(() => reject(new Error('Tesseracted worker timed out')),timeout);
                w.onerror = e => {clearTimeout(timer); reject(new Error(e.message));};
                w.onmessage = ({data}) => {
                    if (data.type === 'token') answer += data.text;
                    if (data.type === 'error') {clearTimeout(timer); reject(new Error(data.text));}
                    if (data.type === target) {clearTimeout(timer); resolve({...data,answer});}
                };
                w.postMessage(request);
            });
            return window.workerCall({type:'load',ctx:nctx,threads:6,family:'qwen3.5',
                url:'models/qwen3.5-0.8b-q4_k_m.asmbin',bytes:534522624,partBytes:209715200},'ready',420000);
        },nctx);
        assert.equal(boot.threads,6);
        for (let repeat=0; repeat<4; repeat++) {
            const t = await page.evaluate(() => window.workerCall({type:'chat',text:'what day is today?',
                think:false,codeHint:false,verify:false,search:false,fresh:true,temp:0,maxTokens:32},'done',180000));
            assert.equal(t.ctx,nctx,'Tesseracted native context differs from requested window');
            assert.equal(t.threads,6);assert.equal(t.promptTokens,17);assert.ok(t.answer.trim());
            console.log(JSON.stringify({engine:'tesseracted-worker',context:t.ctx,threads:t.threads,repeat,warm:repeat>0,
                promptTokens:t.promptTokens,prefillMs:t.prefillMs,prefillRate:t.prefillTps,decodeTokens:t.genTokens,
                decodeMs:t.genMs,decodeRate:t.genTps,answer:t.answer,heapMiB:t.memMB,freeGiB:freemem()/2**30,at:new Date().toISOString()}));
        }
        await page.evaluate(() => window.benchWorker.terminate());
    } finally { await page.close(); }
}


async function benchmarkTesseracted(context, nctx) {
    if (nctx > 8192) {
        return benchmarkTesseractedWorker(context,nctx);
    }
    const page = await context.newPage();
    try {
        page.setDefaultTimeout(180000);
        const url = new URL('https://tesseracted.com/experiments-llm-os/');
        url.search = new URLSearchParams({model:'3.5-0.8b',threads:'6',ctx:String(nctx)}).toString();
        await page.goto(url.href,{waitUntil:'domcontentloaded'});
        await page.waitForFunction(() => document.querySelector('[data-a=start]') || document.body.innerText.includes('Interactive local chat'));
        const start = page.locator('[data-a=start]');
        if (await start.isVisible() && await start.isEnabled()) await start.click();
        await page.waitForFunction(() => document.body.innerText.includes('6/6') && document.body.innerText.includes('Interactive local chat'),
            null, {timeout:420000});
        const terminal = page.locator('#in');
        const boot = await page.locator('body').innerText();
        assert.ok(boot.includes('ctx='+nctx), 'Tesseracted did not allocate requested context');
        const enter = async command => { await terminal.fill(command); await terminal.press('Enter'); };
        for (const cmd of ['/nothink','/tools off','/temp 0','/max 32']) await enter(cmd);
        for (let repeat = 0; repeat < 4; repeat++) {
            await enter('/clear');
            await page.waitForFunction(() => !document.body.innerText.includes('[llm.os] prefill:'));
            await enter('what day is today?');
            await page.waitForFunction(() => /decode\s*:\s*\d+ tok in [\d.]+ ms \([\d.]+ tok\/s, threads=6\)/.test(document.body.innerText));
            const log = await page.locator('body').innerText();
            const p = /prefill:\s*(\d+) tok in ([\d.]+) ms \(([\d.]+) tok\/s\)/.exec(log);
            const d = /decode\s*:\s*(\d+) tok in ([\d.]+) ms \(([\d.]+) tok\/s, threads=(\d+)\)/.exec(log);
            assert.ok(p && d);
            const question = 'what day is today?';
            const from = log.indexOf(question) + question.length;
            const answer = log.slice(from,log.indexOf('[llm.os] prefill',from)).trim();
            assert.ok(answer.length);
            console.log(JSON.stringify({engine:'tesseracted',context:nctx,threads:Number(d[4]),repeat,warm:repeat>0,
                promptTokens:Number(p[1]),prefillMs:Number(p[2]),prefillRate:Number(p[3]),
                decodeTokens:Number(d[1]),decodeMs:Number(d[2]),decodeRate:Number(d[3]),answer,freeGiB:freemem()/2**30,at:new Date().toISOString()}));
        }
    } finally { await page.close(); }
}


let browser;
try {
    await server.listen();
    browser = await chromium.launch({ executablePath: process.argv[3], args: ['--disable-gpu'] });
    console.log(JSON.stringify({browser:browser.version(),cpu:cpus()[0].model,logicalCores:cpus().length,
        ramGiB:totalmem()/2**30,modelBytes:bytes,started:new Date().toISOString()}));
    const context = await browser.newContext();
    const baseUrl = 'http://127.0.0.1:' + server.httpServer.address().port;
    for (const nctx of contexts) {
        for (const engine of engines) {
            if (engine === 'tesseracted') { await benchmarkTesseracted(context, nctx); continue; }
            const page = await context.newPage();
            try {
                page.on('pageerror', e => console.error('PAGE', e.message));
                await page.goto(baseUrl + '/bench');
                const frame = page.frames().find(f => f.url().endsWith('benchmark-frame'));
                assert.ok(frame, 'Missing inference frame');
                assert.equal(await frame.evaluate(() => crossOriginIsolated), true, 'Frame must be isolated');
                await frame.evaluate(async ({base, engine}) => {
                    const rel = 'src/components/agent/';
                    if (engine === 'wllama') {
                        const {WllamaSession} = await import(base + rel + 'wllamaSession.ts');
                        window.modelSession = new WllamaSession();
                    } else {
                        const {createZigSession} = await import(base + rel + 'zigInference.ts');
                        window.modelSession = createZigSession();
                    }
                }, {base, engine});
                for (let repeat = 0; repeat < 4; repeat++) {
                    const record = await frame.evaluate(async ({engine, nctx, weights}) => {
                        const url = location.origin + weights;
                        const messages = [{role: 'user', content: 'what day is today?'}];
                        const signal = AbortSignal.timeout(300000);
                        const session = window.modelSession;
                        let answer = '';
                        let updates = 0;
                        const render = text => { answer = text; updates++; };
                        if (engine === 'wllama') {
                            const r = await session.run({url,context:nctx,messages,threads:6,batch:32,
                                maxTokens:32,cachePrompt:false,signal,render});
                            const t = r.timings;
                            if (!t || t.cache_n !== 0) throw Error('Timed prompt includes cached tokens: '+JSON.stringify(t));
                            return {warm:r.warm,context:r.context,threads:r.threads,answer,updates,
                                promptTokens:t.prompt_n,prefillMs:t.prompt_ms,prefillRate:t.prompt_per_second,
                                decodeTokens:t.predicted_n-1,sampledTokens:t.predicted_n,decodeMs:t.predicted_ms,decodeRate:t.predicted_per_second};
                        }
                        const r = await session.generate(messages,nctx,url,signal,()=>{},render,{threads:6,maxTokens:32,fast256:engine === 'zig-fast-256'});
                        if (r.threadJobs?.length !== 6 || !r.threadJobs.every(n => n > 0)) throw Error('Inactive Zig lane');
                        return {warm:r.warm,context:nctx,threads:r.threads,answer,updates,threadJobs:r.threadJobs,
                            promptTokens:r.promptTokens,prefillMs:r.prefillMs,prefillRate:r.promptTokens*1000/r.prefillMs,
                            decodeTokens:r.decodeSteps,decodeMs:r.decodeMs,decodeRate:r.decodeSteps*1000/r.decodeMs};
                    }, {engine,nctx,weights});
                    assert.equal(record.threads,6);
                    assert.equal(record.context,nctx);
                    assert.equal(record.warm,repeat>0);
                    assert.ok(record.answer.trim() && record.updates>1 && record.prefillRate>0 && record.decodeRate>0);
                    console.log(JSON.stringify({engine,repeat,...record,freeGiB:freemem()/2**30,at:new Date().toISOString()}));
                }
                await frame.evaluate(() => window.modelSession.close());
            } finally { await page.close(); }
        }
    }
} finally {
    await browser?.close();
    await server.close();
}

