import { createServer } from 'node:http';
import { createReadStream, readFileSync, statSync, existsSync } from 'node:fs';
import { freemem } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { browserModels, miniLMAssets, visitorMediaPath } from '../packages/agent/dist/browser-models.js';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
// Pass a profile id, local decoder, MiniLM encoder and tokenizer. No network downloads.
const [name, decoder, encoder, tokenizer] = process.argv.slice(2);
const selected = browserModels.find((row) => row.id === name);
assert(selected && decoder && encoder && tokenizer, 'Expected profile GGUF ONNX tokenizer.json');
const model = resolve(decoder);
assert.equal(statSync(model).size, selected.bytes);
assert.equal(statSync(encoder).size, miniLMAssets.encoder.bytes);
assert.equal(statSync(tokenizer).size, miniLMAssets.tokenizer.bytes);
const { chromium } = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const { buildSync } = createRequire(resolve('packages/console/package.json'))('esbuild');
const sw = buildSync({
    stdin: {
        contents:
            "import {attachServiceWorker} from './packages/edge-core/src/sw.ts'; attachServiceWorker(self);",
        resolveDir: process.cwd(),
    },
    format: 'iife',
    write: false,
    bundle: true,
    platform: 'browser',
    target: 'es2022',
}).outputFiles[0].text;
const memory = () => Math.floor(freemem() / 1024 / 1024);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Budget for the browser, PGlite, MiniLM and one resident decoder. Watch
// actual system headroom during both installation and offline inference.
const floorMiB = 2200;
const withClock = process.argv.includes('--clock');
let interrupt = process.argv.includes('--interrupt-install'), cuts = 0, failedRange, retryRange;
const minimum = name === 'qwen' ? 3840 : 2600;
for (let i = 0; i < 24 && memory() < minimum; i++) await wait(2500);
if (memory() < minimum) {
    console.log('Stopped due to RAM ' + memory() + ' MiB');
    process.exit(3);
}
console.log('Free memory', memory(), 'MiB');
let temp;
let calls = 0,
    origin = '',
    browser,
    ctx,
    page;
// Keep the server's idempotency ledger for the entire test, including reloads.
const delivered = new Map();
const records = new Map();
let loseAck = true,
    replayed = false;
// Optional archived visitor assets. The profile, sync endpoint and model mirror remain loopback-only.
const files = resolve(process.env.FRONTBASE_TEST_VISITOR_ASSETS || 'packages/console/dist/frontagent');
const restart=process.argv.includes('--restart');
const published=restart?await (await import('./research/frontagent-runtimes/application.mjs')).browserVisitor(name,withClock):null;
const id = published?.id ?? '08505ccb-3304-4ad4-8428-a101fd001617';
let disconnected=false;
const localMedia = process.argv.includes('--local-media');
const filePath = file => localMedia ? visitorMediaPath(id,file) : '/model/' + new URL(file.upstreamUrl).pathname.slice(1);
const base = '/frontbase-admin/frontagent/';
let scope = 'a'.repeat(64);
const server = createServer(async (req, res) => {
    if(disconnected)return res.destroy();
    const p = new URL(req.url, 'http://local').pathname;
    if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end();
    const reply = (type, data, code = 200) =>
        res.writeHead(code, { 'content-type': type, 'cache-control': 'no-cache' }).end(data);
    const json = (data) => reply('application/json', JSON.stringify(data));
    if (p === '/records') return reply('text/html', '<!doctype html><body>Records</body>');
    if (p === '/sw.js') return reply('application/javascript', sw);
    if (p === filePath(miniLMAssets.encoder))
        return reply('application/octet-stream', readFileSync(encoder));
    if (p === filePath(miniLMAssets.tokenizer))
        return reply('application/json', readFileSync(tokenizer));
    if (p === filePath(selected)) {
        const len = statSync(model).size,
            range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
        const start = range ? +range[1] : 0,
            end = range?.[2] ? +range[2] : len - 1;
        // Yield no more bytes after the interruption. Returning another
        // short body would let the downloader keep making progress.
        if (interrupt && cuts && req.method === 'GET') {
            failedRange = start;
            return reply('text/plain', 'Temporary offline mirror failure', 503);
        }
        if (!interrupt && cuts && req.method === 'GET') retryRange ??= start;
        if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + len);
        res.writeHead(range ? 206 : 200, {
            'content-type': 'application/octet-stream',
            'content-length': end - start + 1,
            'accept-ranges': 'bytes',
            etag: '"' + len + '"',
        });
        if (req.method === 'HEAD') return res.end();
        ++calls;
        console.log('model request', req.method, start, end);
        // Deliver only the first 256 KiB of a real GGUF under the original
        // Content-Length. Keep failing retries until the UI reports failure.
        if (interrupt && end - start + 1 > 262144) {
            cuts++;
            return createReadStream(model, { start, end:start+262143 })
                .on('error', () => res.destroy())
                .on('end', () => setTimeout(() => res.destroy(), 100))
                .pipe(res, {end:false});
        }
        return createReadStream(model, { start, end })
            .on('error', (e) => res.destroy(e))
            .pipe(res);
    }
    if (p === '/api/frontagent/visitor/' + id) {
        return json({
            name: 'Offline ' + name,
            clock: withClock, ...(localMedia ? {localMedia:true} : {}),
            browserModel: name,
            instructions: 'Reply briefly in English.',
            runtime: 'browser',
            ...published?.profile,
        });
    }
    if (p === '/api/offline/visitor/' + id) {
        let body = '';
        for await (const chunk of req) body += chunk;
        const data = JSON.parse(body);
        if (data.scope && data.scope !== scope) return reply('text/plain', 'scope changed', 409);
        for (const row of data.changes) {
            assert(row.op);
            if (delivered.has(row.op)) {
                assert.deepEqual(row, delivered.get(row.op));
                replayed = true;
            } else {
                delivered.set(row.op,row);
                records.set(row.kind+'/'+row.key,row);
            }
        }
        // The first operation reaches the server, but the browser never sees the acknowledgement.
        if (data.changes.length && loseAck) {
            loseAck = false;
            return res.destroy();
        }
        return json({
            scope,
            records: [],
            accepted: data.changes.map((row) => row.op),
            conflicts: [],
            cursor: 'cursor',
            more: false,
        });
    }
    if (p.startsWith(base)) {
        const rel = p.slice(base.length);
        if (!/^[\w/.-]+$/.test(rel) || rel.includes('..')) return reply('text/plain', 'bad path', 404);
        const file = join(files, rel);
        if (!existsSync(file)) {
            console.log('Missing file', rel);
            return reply('text/plain', 'not found', 404);
        }
        const type =
            {
                '.js': 'text/javascript',
                '.html': 'text/html',
                '.json': 'application/json',
                '.wasm': 'application/wasm',
            }[extname(file)] || 'application/octet-stream';
        if (rel === 'visitor.html') res.setHeader('Document-Isolation-Policy', 'isolate-and-credentialless');
        if (!localMedia && rel.startsWith('assets/') && file.endsWith('.js'))
            return reply(
                type,
                readFileSync(file, 'utf8').replaceAll('https://huggingface.co/', origin + '/model/'),
            );
        return reply(type, readFileSync(file));
    }
    return reply('text/plain', 'not found', 404);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
origin = 'http://127.0.0.1:' + server.address().port;
const url = origin + base + 'visitor.html#profile=' + id;
let lowest = memory();
const monitor = setInterval(() => {
    lowest = Math.min(lowest, memory());
    if (lowest < floorMiB) {
        console.log('RAM safety stop',lowest,'MiB free');
        clearInterval(monitor);
        void browser?.close();
    }
}, 250);
// Simulate a reachable local site with no internet on the first installation.
const isolated = process.argv.includes('--isolated');
async function fresh() {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 100)));
    p.on('console', (m) => {
        if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
            console.log('console', m.text().slice(0, 150));
    });
    p.on('requestfailed', (req) => {
        if (!req.url().startsWith(origin)) console.log('blocked external', new URL(req.url()).hostname);
    });
    if (isolated && !page) await p.addInitScript(() => {
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    });
    await p.goto(url, { timeout: 16000 });
    return p;
}
async function info() {
    return await page.evaluate(() => ({
        title: document.querySelector('h1')?.innerText,
        status: document.querySelector('[role=status]')?.textContent,
        offline: document.querySelector('#offline-status')?.textContent,
        notes: document.querySelector('#memory')?.value,
        history: document.querySelector('section')?.innerText.slice(0, 90),
        disabled: document.querySelector('#prompt')?.disabled,
    }));
}
try {
    const options = {
        executablePath: process.env.CHROME_EXE,
        args: [
            '--disable-gpu',
            '--disable-sync',
            '--disable-extensions',
            '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        ],
    };
    let external=0;
    const launch=async()=>{
        if(restart){
            // A new, test-owned profile. Only this directory is reused across launches.
            const {mkdtempDisposableSync}=await import('node:fs');
            const {tmpdir}=await import('node:os');
            temp??=mkdtempDisposableSync(join(tmpdir(),'frontagent-offline-'));
            ctx=await chromium.launchPersistentContext(temp.path,options);
            browser=ctx;
        }else{
            browser=await chromium.launch(options);
            ctx=await browser.newContext();
        }
        ctx.on('request',r=>{if(/^https?:/.test(r.url()) && new URL(r.url()).origin!==origin)external++;});
    };
    await launch();
    page = await fresh();
    await page.waitForFunction(() => !document.querySelector('#prompt').disabled, null, { timeout: 30000 });
    assert(await page.locator('#save-history').isChecked());
    assert.equal(calls, 0);
    if (name === 'qwen' || withClock || interrupt) {
        // Separate download and generation on machines with limited free RAM.
        await page.getByText('Offline access', { exact: true }).click();
        if (interrupt) {
            await page.locator('#install').click();
            await page.waitForFunction(() => !document.querySelector('#prompt').disabled &&
                !!document.querySelector('#offline-status').textContent, null, {timeout:60000});
            const status = (await info()).offline;
            assert.equal(cuts, 1);
            assert.equal(failedRange, 262144, 'Expected automatic range recovery at the last complete byte');
            assert.match(status, /Offline setup failed.*503.*retry/);
            assert(!status.includes(origin));
            assert.doesNotMatch(status,/Saved on this browser|Downloading|Preparing/);
            assert(await page.locator('#install').isEnabled());
            console.log('Interrupted install declined', cuts, status.slice(0,120));
            await page.close();
            page = await fresh();
            await page.waitForFunction(() => !document.querySelector('#prompt').disabled);
            assert.match((await info()).offline,/Chat saving is on.*check offline files/);
            assert.doesNotMatch((await info()).offline,/Saved on this browser|Offline model ready/);
            await page.getByText('Offline access', { exact: true }).click();
            interrupt = false;
        }
        await page.locator('#install').click();
        await page.waitForFunction(
            () => !document.querySelector('#prompt').disabled &&
                document.querySelector('#offline-status').textContent.includes('Saved on this browser'),
            null, {timeout: 110000},
        );
        assert(calls > cuts, 'Preparation must fetch the complete model');
        if (cuts) {
            assert.match((await info()).offline,/Offline model ready/);
            assert.equal(retryRange, failedRange, 'Expected a range resume after reopening');
            console.log('Resumed interrupted GGUF at', retryRange);
        }
        console.log(name, 'prepared. Reopening before inference.');
        await page.close();
        await wait(1100);
        page = await fresh();
        await page.waitForFunction(() => !document.querySelector('#prompt').disabled);
    }
    await page.locator('#prompt').fill('Hi');
    await page.locator('form button').first().click();
    await page.waitForFunction(() => !document.querySelector('#prompt').disabled, null, { timeout: 110000 });
    console.log('First use', await info(), calls);
    assert.match((await info()).offline, /Conversation saved/);
    assert(calls >= 1);
    const installedCalls = calls;
    for (let i = 0; i < 60 && ![...records.values()].some(row=>row.value?.status==='answered'); i++) await wait(180);
    assert.deepEqual(
        [...records.values()].map((x) => x.kind),
        ['conversation'],
    );
    await page.close();
    // Allow the previous renderer and its decoder heap to exit before
    // reopening a 508 MiB profile on a constrained machine.
    if(name==='qwen'){
        await wait(3000);
        for(let i=0;i<15 && memory()<3900;i++)await wait(1000);
        assert(memory()>=3900,'Insufficient RAM to reopen Qwen');
    }
    if(restart){
        await ctx.close();
        disconnected=true;
        await launch();
        console.log('Fresh Chrome process, origin disconnected');
    }
    let liveResponses=0;
    ctx.on('response',res=>{
        if(res.url().startsWith('http') && !res.fromServiceWorker() && res.ok())liveResponses++;
    });
    await ctx.setOffline(true);
    page = await fresh();
    await page.waitForFunction(() => !document.querySelector('#disconnect').hidden, null, { timeout: 42000 });
    console.log('Restored offline', await info());
    if (isolated) {
        await page.locator('#licenses > summary').click();
        const text = await page.locator('#licenses small').innerText();
        assert.match(text, /LFM Open License v1.0/);
        assert.match(text, /Apache License/);
    }
    await page.locator('#offline > summary').click();
    await page.locator('#memory').fill('I like tea');
    await page.locator('#save-memory').click();
    await page.waitForFunction(() =>
        document.querySelector('#offline-status').textContent.includes('Note saved'),
    );
    await page.evaluate(()=>{
        window.framesSeen=new Set();
        window.usedClock=false;
        window.threadCount=0;
        new MutationObserver(events=>{
            for(const event of events)for(const item of event.addedNodes){
                const match=/Reading prompt on CPU · (\d+) thread/.exec(item.textContent);
                if(match)window.threadCount=Number(match[1]);
            }
        }).observe(document.querySelector('[role=status]'),{childList:true});
        new MutationObserver(()=>{
            const rows=document.querySelectorAll('section p');
            if(rows.length>=4 && rows[3].textContent.trim())window.framesSeen.add(rows[3].textContent);
            if(document.body.innerText.includes('Using local_date'))window.usedClock=true;
        }).observe(document.body,{subtree:true,childList:true,characterData:true});
    });
    const question=withClock?(process.argv.includes('--natural')?'What is the current date and time?':'Use local_date to tell me the current date and time.'):'Hello!';
    const localYear=await page.evaluate(()=>new Date().getFullYear());
    await page.locator('#prompt').fill(question);
    await page.locator('form button').first().click();
    await page.waitForFunction(() => !document.querySelector('#prompt').disabled, null, { timeout: 120000 });
    const observed=await page.evaluate(()=>({frames:window.framesSeen.size,clock:window.usedClock,offline:!navigator.onLine}));
    console.log('Generated', await info(), calls,observed);
    assert(observed.offline && observed.frames>0);
    if(restart){
        const threads=await page.evaluate(()=>window.threadCount);
        console.log('Observed offline CPU threads',threads);
        assert.equal(threads,6);
    }
    if(withClock) {
        assert(observed.clock,'Expected a real local clock read');
        const reply=await page.locator('section p').last().innerText();
        console.log('Clock answer',reply.slice(0,160));
        assert(reply.includes(String(localYear)) && /\d{1,2}:\d{2}/.test(reply),'Missing clock answer');
    }
    assert.match((await info()).offline, /Conversation saved/);
    assert.equal(records.size, 1);
    assert.equal(calls, installedCalls);
    assert.equal((await info()).status, '');
    assert((await page.locator('section').first().innerText()).trim().split(/\n+/).length >= 4);
    await page.close();
    await wait(400);
    page = await fresh();
    await page.waitForFunction(() => !document.querySelector('#disconnect').hidden, null, { timeout: 42000 });
    const restored = await info();
    console.log('Restored history', restored);
    assert.equal(restored.notes, 'I like tea');
    assert((await page.locator('section').first().innerText()).includes(question));
    assert.equal(liveResponses,0,'no successful HTTP response outside the service worker');
    disconnected=false;
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const answered=()=>[...records.values()].filter(row=>row.kind==='conversation' && row.value?.status==='answered');
    for (let i = 0; i < 60 && (records.size < 3 || answered().length<2); i++) await wait(200);
    const kinds = [...records.values()].map((item) => item.kind).sort();
    assert.deepEqual(answered().map(row=>row.value.question).sort(),['Hi',question].sort());
    assert(answered().every(row=>row.value.answer.trim()));
    assert.equal(records.get('memory/visitor-note')?.value,'I like tea');
    console.log('Synced', kinds, 'Replayed lost acknowledgement', replayed);
    assert.deepEqual(kinds, ['conversation', 'conversation', 'memory']);
    assert(replayed);
    await page.close();
    scope = 'b'.repeat(64);
    page = await fresh();
    await page.waitForFunction(() => !document.querySelector('#prompt').disabled);
    assert.equal((await info()).history, '');
    assert.equal((await info()).notes, '');
    console.log('Account isolation OK');
    await page.locator('#save-history').uncheck();
    await page.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('off'));
    await page.reload();
    await page.waitForFunction(() => !document.querySelector('#prompt').disabled);
    assert.equal(await page.locator('#save-history').isChecked(), false);
    if(localMedia)assert.equal(external,0);
    console.log('Opt-out survived reload. Minimum available MiB', lowest);
} catch (e) {
    console.log('Failed', e.message.slice(0, 220), await info().catch(() => null));
    process.exitCode = 1;
} finally {
    clearInterval(monitor);
    await browser?.close();
    temp?.remove();
    server.closeAllConnections();
    server.close();
}
