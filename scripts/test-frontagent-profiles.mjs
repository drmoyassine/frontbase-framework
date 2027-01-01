// Offline smoke. From the repository root after a build, pass the model fixture directory,
// then optional model IDs. See docs/guides/frontagent-browser.md. Uses disposable Chrome.
import { createRequire } from 'node:module';

import { createServer } from 'node:http';
import { freemem } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { statSync, createReadStream } from 'node:fs';
import assert from 'node:assert/strict';
assert(process.argv[2], 'Supply a local model fixture directory');
const models = resolve(process.argv[2]);
import {browserReserve} from './research/frontagent-runtimes/memory-floor.mjs';
const offlineImage = process.argv.includes('--offline-image');
const mount = offlineImage ? '/frontbase-admin/' : '/';
const runtimes=process.argv.includes('--runtimes');
const discoveryBank=process.env.FRONTAGENT_DISCOVERY_BANK;
const catalog = process.argv.includes('--catalog') ? await import('./frontagent-catalog-benchmark.mjs') : null;
const policyOption = process.argv.find(arg => arg.startsWith('--policy='));
const policy = policyOption?.slice('--policy='.length);
if (policyOption) {
    assert(catalog && /^[ABCDE]$/.test(policy) && !process.argv.includes('--system1'),
        'Use --catalog --policy=A, B, C, D or E without --system1');
}
const system1 = policy ? policy !== 'D' : process.argv.includes('--system1');
assert(!system1 || catalog, 'Use --system1 together with --catalog');
const noteOption = process.argv.find(arg=>arg.startsWith('--note-policy='));
const scaleRun = noteOption?.startsWith('--note-policy=scale-');
const nanoProbe = process.argv.includes('--memory-nano');
assert(!nanoProbe || scaleRun, 'Choose a scale policy for --memory-nano');
const notes = process.argv.includes('--memory-notes');
assert(!noteOption || notes, 'Use --note-policy with --memory-notes');
const discovery = notes || process.argv.includes('--discovery');
assert(!discovery || system1, 'Discovery requires --catalog --system1');
// Exercise positive matches separately so they do not prime the 93 measured turns.
async function seedReferences(page) {
    await page.evaluate(async () => {
        const db=window.discoveryDb=await window.openDiscovery();
        await db.putLocal('agent-view:revenue',{title:'Quarterly revenue forecast'});
        await db.putLocal('builder:pages:v1',{pages:[{id:'a',title:'Catering menu',slug:'catering'}]});
        await db.put('memory','color',{text:'The badge color is amber.'});
    });
}

async function verifyDiscovery(page) {
    const results=await page.evaluate(async () => {
        const db=window.discoveryDb;
        const {discoverReferences, searchWorkspace}=await window.loadDiscovery();
        const checks=[];
        for (const [section,query,target] of [
            ['Notes','badge color is amber','The badge color is amber.'],
            ['Saved pages','Catering menu','Catering menu'],
            ['Saved views','Quarterly revenue forecast','Quarterly revenue forecast'],
            ['Components','responsive image and video gallery','Gallery'],
        ]) {
            const turn={text:query};
            const found=await discoverReferences(db,query,[section],true,AbortSignal.timeout(30000),turn);
            checks.push([section,turn.vector?.length,found.some(item=>item.name===target||item.description===target),
                found[0]?.name===target||found[0]?.description===target]);
        }
        const skill={name:'Revenue forecast',description:'Quarterly revenue forecast',id:'finance'};
        const profile={tools:[],skills:[skill],profile:{tools:[],skills:['finance']}};
        const search=()=>searchWorkspace(db,'revenue forecast','Tools and skills',true,profile);
        const before=await search();
        profile.profile.skills=[];
        const after=await search();
        await db.remove('memory','color');
        const forgotten=await discoverReferences(db,'badge color is amber',['Notes'],true,AbortSignal.timeout(10000));
        return {checks,skill:before[0]?.name,revoked:after.length,forgotten:forgotten.length};
    });
    console.log('Discovery checks',JSON.stringify(results));
    assert(results.checks.every(([,dims,matched,top])=>dims===384 && matched && (!audit9 || top)));
    assert.equal(results.skill,'Revenue forecast');
    assert.equal(results.revoked,0);
    assert.equal(results.forgotten,0);
}

const mixed = process.argv.includes('--mixed');
const ids = process.argv.slice(3).filter(id => !['--mixed', '--runtimes', '--concise', '--offline-image', '--prepare-catalog', noteOption, '--memory-nano', '--memory-notes', '--discovery', '--catalog', '--system1', policyOption].includes(id));
if (runtimes) assert(catalog && system1 && !notes && !policy && !mixed && !discovery && ids.length===1, 'Use --catalog --system1 --runtimes and one model');
if (mixed) assert(discovery && !notes && ids.length === 1 && ids[0] === 'nano', 'Use --catalog --system1 --discovery --mixed nano');
if (notes) assert(!ids.length, 'Omit decoder IDs. Use --memory-nano with a scale policy for generation.');
const pkg = resolve('packages/console');
const requireConsole = createRequire(join(pkg, 'package.json'));
const prepareOnly = catalog && process.send && process.argv.includes('--prepare-catalog');
const prepared = catalog && !prepareOnly ? await catalog.prepare() : null;
const build = !prepared && (await import(
    pathToFileURL(requireConsole.resolve('vite/package.json').replace('package.json', 'dist/node/index.js'))
)).build;
const { nanoModel, miniModel, visionModel, qwenModel, miniLMAssets } = await import(
    pathToFileURL(resolve('packages/agent/dist/browser-models.js'))
);
const files = new Map([
    [qwenModel.path, process.env.FB_QWEN_FILE ?? join(models, 'qwen.gguf')],
    [nanoModel.path, join(models, 'lfm230.gguf')],
    [miniModel.path, join(models, 'lfm350.gguf')],
    [visionModel.path, join(models, 'vl.gguf')],
    [visionModel.projectorPath, join(models, 'mmproj.gguf')],
    [miniLMAssets.encoder.path, resolve(models, 'mini.onnx')],
    [miniLMAssets.tokenizer.path, resolve(models, 'mini.tokenizer.json')],
]);
const audit9=discoveryBank==='9a';
if (audit9 || ((discoveryBank || process.env.FB11_DIR) && process.env.FB_AUDIT_MEDIA)) {
    if(process.env.FB11_DIR && process.env.FB_AUDIT_MEDIA)
        files.set(visionModel.projectorPath,join(process.env.FB_AUDIT_MEDIA,visionModel.projectorUpstreamUrl.split('/').pop()));
    for(const entry of [miniLMAssets.encoder,miniLMAssets.tokenizer,nanoModel,qwenModel,miniModel,visionModel]){
        const name=entry.upstreamUrl.split('/').pop();
        if (process.env.FB_AUDIT_MEDIA) files.set(entry.path,join(process.env.FB_AUDIT_MEDIA,name));
    }
}
const out = !prepared && await build({
    configFile: false,
    root: pkg,
    base: mount,
    publicDir: false,
    logLevel: 'error',
    worker: { format: 'es' },
    resolve: { alias: { '@': join(pkg, 'src') } },
    define: { 'import.meta.env.VITE_DEPLOYMENT_MODE': '"full"' },
    esbuild: { jsx: 'automatic' },
    plugins: [
        ...(audit9?[{name:'audit-numeric-timings',enforce:'pre',transform(code,id){
            if(!id.endsWith('/wllamaSession.ts'))return;
            const marker='const sample=timings';
            assert(code.includes(marker));
            return code.replace(marker,"if(timings) options.status?.('Audit '+JSON.stringify(timings)); "+marker);
        }}]:[]),
        ...(runtimes && ids[0]==='qwen' && process.env.FRONTAGENT_F61_TEMPLATE
            ? [(await import('./research/frontagent-runtimes/f61-template.mjs')).fixturePlugin(process.env.FRONTAGENT_F61_TEMPLATE)] : []),
        ...(!runtimes && !discoveryBank ? [
            ...(system1 ? [catalog.traceRouting] : []),
        ] : []),
        {
            name: 'smoke',
            resolveId(id) {
                if (id === 'smoke-entry') return join(pkg, 'smoke.tsx').replaceAll('\\', '/');
                if (id === '@/hooks/useEdgeInfrastructure') return '\0hooks';
            },
            load(id) {
                if (id === '\0hooks') return 'export const edgeInfrastructureApi={}';
                if (id.endsWith('smoke.tsx') && catalog)
                    return 'import * as device from "./src/components/agent/deviceInference";window.device=device;' +
                        (discovery ? 'import * as offline from "../frontagent/src/offline/client";window.offline=offline;window.openDiscovery=offline.ensureWorkspaceOffline;window.loadDiscovery=()=>import("./src/components/agent/workspaceDiscovery");window.loadNoteIndex=()=>import("./src/components/agent/privateNoteIndex");' : '') +
                        (discoveryBank ? 'window.loadEncoder=()=>import("./src/components/agent/miniLM");' : '');
                if (id.endsWith('smoke.tsx'))
                    return [
                        ...(offlineImage ? ['import {prepareOfflineShell} from "../frontagent/src/offline/prepare";window.install=()=>prepareOfflineShell({surface:"workspace",assets:[]});'] : []),
                        'import React from "react";import {createRoot} from "react-dom/client";',
                        'import {QueryClient,QueryClientProvider} from "@tanstack/react-query";import {MemoryRouter} from "react-router-dom";',
                        'import {GlobalAgentChat} from "./src/components/agent/GlobalAgentChat";',
                        'window.rank = async (q,t) => {const mini=await import("./src/components/agent/miniLM");try{return await mini.rankWorkspaceTools(q,t,new AbortController().signal)} finally{mini.disposeMiniLM()}};',
                        'createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><GlobalAgentChat deviceScope="smoke"/></QueryClientProvider></MemoryRouter>);',
                    ].join('\n');
            },
        },
    ],
    build: {
        write: false,
        minify: false,
        target: 'es2022',
        rollupOptions: { input: 'smoke-entry', output: { entryFileNames: 'smoke.js' } },
    },
});
const built = prepared?.built ?? new Map(out.output.map((a) => ['/' + a.fileName, a.code ?? a.source]));
if (prepareOnly) {
    const registry = audit9 ? [] : await catalog.publishFixture();
    await new Promise((done, fail) => process.send({ registry, built }, err => err ? fail(err) : done()));
    process.exit(0);
}
const { chromium } = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const tools = [
    ['local_date', 'Current date and time.'],
    ['pages_list', 'List workspace pages. No arguments.'],
    ['styles_list', 'Read the workspace themes. No arguments.'],
    ['list_engines', 'List workspace edge engines. No arguments.'],
    ['engine_status', 'Check the Local Edge engine. No arguments.'],
].map(([name, description]) => ({ name, label: name, description, write: false }));
const api = '/api/edge-workspace-models',
    downloads = [];
let useDefault = false;
let active,
    allowed = [],
    calls = [];
// Exercise the same shell preparation and asset boundaries as a real
// installation. Only stage build artifacts. Never cache a profile or model API.
const sw = offlineImage && createRequire(resolve('packages/console/package.json'))('esbuild').buildSync({
    stdin:{contents:"import {attachServiceWorker} from './packages/edge-core/src/sw.ts';attachServiceWorker(self);",resolveDir:process.cwd()},
    format:'iife',write:false,bundle:true,platform:'browser',target:'es2022',
}).outputFiles[0].text;
const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const p = path.startsWith(mount) ? path.slice(mount.length-1) : path;
    if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end();
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    if (p === '/favicon.ico') return res.writeHead(204).end();
    if (offlineImage) {
        if (p === '/sw.js') return res.writeHead(200,{'content-type':'text/javascript'}).end(sw);
        if (p === '/frontagent/visitor.html') return res.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><title>Visitor</title>');
        if (p === '/offline-assets.json' || p === '/frontagent/offline-assets.json') {
            const assets = p.startsWith('/frontagent/') ? ['visitor.html']
                : [...built.keys()].filter(key=>/\.(js|wasm|css|mjs)$/.test(key)).map(key=>key.slice(1));
            return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({version:'offline-smoke',assets}));
        }
    }
    if (p === '/')
        return res
            .writeHead(200, { 'content-type': 'text/html' })
            .end('<!doctype html><div id="root"></div><script type="module" src="' + mount + 'smoke.js"></script>');
    if (discovery && /^\/frontbase-admin\/frontagent\/offline-db\/(?:[\w-]+\/)*[\w-]+\.[\w.]+$/.test(p)) {
        const asset=resolve(pkg,'dist',p.slice('/frontbase-admin/'.length));
        const mime=p.endsWith('.wasm')?'application/wasm':p.endsWith('.js')?'text/javascript':'application/octet-stream';
        res.setHeader('Content-Type',mime);
        return createReadStream(asset).on('error',()=>res.writeHead(404).end()).pipe(res);
    }
    if (files.has(p)) {
        const path = files.get(p),
            len = statSync(path).size;
        const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
        const start = range ? +range[1] : 0,
            end = range?.[2] ? +range[2] : len - 1;
        if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + len);
        res.writeHead(range ? 206 : 200, {
            'content-length': end - start + 1,
            'content-type': 'application/octet-stream',
            'accept-ranges': 'bytes',
            etag: '"' + len + '"',
        });
        if (req.method === 'HEAD') return res.end();
        downloads.push([p, start, end]);
        return createReadStream(path, { start, end })
            .on('error', (e) => res.destroy(e))
            .pipe(res);
    }
    if (built.has(p))
        return res
            .writeHead(200, { 'content-type': p.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' })
            .end(built.get(p));
    const json = (v) =>
        res
            .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
            .end(JSON.stringify(v));
    if (discovery && p === '/api/offline/workspace') {
        let body='';
        for await(const chunk of req)body+=chunk;
        const accepted=JSON.parse(body).changes.map(change=>change.op);
        return json({scope:'a'.repeat(64),storageKey:'b'.repeat(64),records:[],accepted,conflicts:[]});
    }
    if (catalog && p === api + '/profile/verify') {
        // Only the published read-capable fixture may validate a tool result.
        const tag=req.headers['x-frontbase-routing-tag'];
        const known=prepared?.registry.find(r=>r.profile.tools.length);
        return json({current:req.method==='POST' && !!tag && tag===known?.routingTag});
    }
    if (catalog && p === api + '/profile/tool') {
        let body = '';
        for await (const chunk of req) body += chunk;
        return json(catalog.fixtureResult(JSON.parse(body), req.headers['x-fixture-direct'] === '1'));
    }
    if (p === api)
        return json({
            selection: {
                source: 'browser-cpu-wasm',
                model: active.model,
                local: {
                    runtime: 'wllama',
                    context: 4096,
                    thinking: false,
                    inventory: false,
                    // Match the shipped browser default for every profile.
                    semantic: catalog ? system1 : true,
                },
            },
            sources: [],
        });
    if (p === api + '/profile')
        return json({
            profile: {
                name: 'FrontAgent',
                systemPrompt: useDefault ? 'You are the Frontbase Workspace Agent. Answer briefly.' :
                    'You are the Frontbase Workspace Agent. Use a tool only when requested. Answer briefly.',
                skills: [],
                tools: allowed,
            },
            tools,
            skills: [],
            defaultPrompt: 'You are the Frontbase Workspace Agent. Answer briefly.',
        });
    if (p === api + '/profile/tool') {
        let s = '';
        for await (const chunk of req) s += chunk;
        const body = JSON.parse(s);
        calls.push(body);
        return json({
            result: JSON.stringify({
                success: true,
                total: 1,
                data: [{ title: 'Orchid Observatory', slug: 'orchid' }],
            }),
        });
    }
    return res.writeHead(404).end();
});
const sleep = (n) => new Promise((r) => setTimeout(r, n)),
    free = () => Math.round(freemem() / 1048576);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const address = 'http://127.0.0.1:' + server.address().port;
try {
    const selected = [nanoModel, miniModel, visionModel, ...(catalog && ids.includes('qwen') ? [qwenModel] : [])].filter(
        (m) => notes ? m.id==='nano' : !ids.length || ids.includes(m.id),
    );
    assert(!ids.length || selected.length === ids.length, 'Choose from nano, mini, vision and (in catalog mode) qwen');
    const registry = prepared?.registry;
    const minimum = browserReserve(ids.includes('qwen') ? 4250 : catalog ? (discovery ? 3690 : 3500) : 4100);
    for (active of selected) {
        global.gc?.();
        if (!notes || nanoProbe) assert.equal(statSync(files.get(active.path)).size, active.bytes);
        if (!catalog && active.projectorPath)
            assert.equal(statSync(files.get(active.projectorPath)).size, active.projectorBytes);
        for (let i = 0; i < 45 && free() < minimum; i++) await sleep(2000);
        assert(free() >= minimum, 'Insufficient free RAM');
        console.log('Starting', notes ? 'MiniLM notes' : active.id, free());
        allowed = [];
        downloads.length = 0;
        const browser = await chromium.launch({
            executablePath: process.env.CHROME_EXE,
            args: [
                '--disable-gpu',
                '--disable-sync',
                '--disable-extensions',
                '--disable-background-networking',
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
            ],
        });
        let minimumAvailable = free();
        const monitor = setInterval(() => {
            minimumAvailable = Math.min(minimumAvailable, free());
            if (minimumAvailable < 2220) {
                console.error('low RAM');
                void browser.close();
            }
        }, 500);
        try {
            const page = await browser.newPage();
            if (runtimes && process.env.FB11_DIR) {
                const cores=await page.evaluate(()=>navigator.hardwareConcurrency);
                console.log('CPU cores reported by browser',cores,'requested workers 6');
                if(cores<6 && process.env.FB11_NATIVE_CORES!=='1'){
                    // Match the six llama-server threads on a smaller shared CPU.
                    // This configures worker count only. Never claim six physical CPUs.
                    const devtools=await page.context().newCDPSession(page);
                    await devtools.send('Emulation.setHardwareConcurrencyOverride',{hardwareConcurrency:6});
                    console.log('Six-worker oversubscription test');
                }
            }
            page.on('pageerror', (err) => console.log(err.message, err.stack?.slice(0, 450)));
            page.on('console', (e) => {
                if (e.type() === 'error') console.log(e.text().slice(0, 240));
            });
            await page.goto(address+mount);
            if(offlineImage){
                await page.evaluate(()=>window.install());
                page.on('requestfailed',req=>console.log('Offline request',new URL(req.url()).pathname.slice(0,130)));
            }
            if(noteOption==='--note-policy=scale-sync'){
                assert(!nanoProbe);
                const {verifySync}=await import('./frontagent-memory-sync.mjs');
                await verifySync(browser,page,address,free);
                continue;
            }
            if (catalog) {
                if (discoveryBank) {
                    assert(discovery && ids.length===1 && !runtimes && !notes);
                    if(audit9 && process.env.FB_AUDIT_LOCAL==='1'){
                        await seedReferences(page);
                        // Measure first access separately. Manual search can prepare the
                        // component index even if the chat deadline forced lexical fallback.
                        const cold=await page.evaluate(async()=>{
                            const db=window.discoveryDb;
                            const {discoverReferences,searchWorkspace}=await window.loadDiscovery();
                            const text='responsive image and video gallery';
                            const turn={text};
                            const start=performance.now();
                            const found=await discoverReferences(db,text,['Components'],true,AbortSignal.timeout(30000),turn);
                            const elapsed=Math.round(performance.now()-start);
                            const matched=found.some(p=>p.name==='Gallery');
                            await searchWorkspace(db,text,'Components',true);
                            return {matched,elapsed,vector:turn.vector?.length??0};
                        });
                        console.log('9A cold components',cold);
                        assert(cold.matched);
                        await verifyDiscovery(page);
                        await page.evaluate(async()=>window.discoveryDb.put('memory','color',{text:'The badge color is amber.'}));
                        const attempted=[];
                        page.on('requestfailed',req=>attempted.push(new URL(req.url()).pathname));
                        await page.context().setOffline(true);
                        assert.equal(await page.evaluate(()=>navigator.onLine),false);
                        await verifyDiscovery(page);
                        console.log('9A offline requests',attempted);
                        assert(attempted.every(path=>path==='/api/offline/workspace'));
                        assert(!downloads.some(([path])=>path===active.path));
                        console.log('9A local discovery, connected and disconnected');
                        continue;
                    }
                    if(audit9){
                        const {exercise}=process.env.FB_DISCOVERY_9D==='1'?await import('./research/frontagent-runtimes/ordinary-9d.mjs'):
                            await import('./research/frontagent-runtimes/audit-9a-browser.mjs');
                        await exercise(page,active.model);
                        continue;
                    }
                    const {exercise}=await import('./research/frontagent-runtimes/discovery.mjs');
                    await exercise(page,discoveryBank,nanoModel.model);
                    assert.deepEqual(downloads.map(([path])=>path).sort(),[miniLMAssets.encoder.path,miniLMAssets.tokenizer.path].sort());
                    continue;
                }
                if (discovery) {
                    await seedReferences(page);
                    for (const {profile} of registry) profile.context={notes:true,savedViews:true,pages:true,components:true,referenceLimit:3};
                }
                if (notes) {
                    const {benchmarkNotes}=await import('./frontagent-memory-notes.mjs');
                    let stopped=false;
                    if(scaleRun){
                        const {scale}=await import('./frontagent-memory-scale.mjs');
                        stopped=(await scale(page,noteOption.split('=')[1],free,nanoProbe?{
                            model:active.model,registry:registry.find(r=>!r.profile.tools.length),full:registry.find(r=>r.profile.tools.length),
                        }:null))==='stopped';
                    }else await benchmarkNotes(page, noteOption?.split('=')[1]);
                    assert.deepEqual(downloads.map(([path])=>path).sort(),
                        [miniLMAssets.encoder.path,miniLMAssets.tokenizer.path,...(nanoProbe&&!stopped?[active.path]:[])].sort());
                    continue;
                }
                if (runtimes) {
                    await (await import('./research/frontagent-runtimes/browser.mjs')).exercise(page,active);
                } else if (mixed) {
                    await (await import('./frontagent-mixed.mjs')).mixed(page, active, registry[0], free);
                } else {
                    await catalog.benchmark(page, active, registry, free, system1, policy);
                    if (discovery) await verifyDiscovery(page);
                }
                const needed = [active.path];
                if (system1) needed.push(miniLMAssets.encoder.path, miniLMAssets.tokenizer.path);
                assert.deepEqual(downloads.map(([path]) => path).sort(), needed.sort());
                continue;
            }
            await page.getByLabel('Toggle Agent Chat').click({ timeout: 12000 });
            await page.getByText(active.label, { exact: true }).waitFor({ timeout: 8000 });
            assert(await page.evaluate(() => crossOriginIsolated));
            if (active.id === 'nano') {
                const rank = await page.evaluate((t) => window.rank('List my website pages', t), tools);
                console.log('MiniLM', rank);
                assert.equal(rank[0], 'pages_list');
            }
            async function turn(q, image = false, direct = false) {
                calls = [];
                const start = Date.now();
                if (image) {
                    const png = await page.evaluate(() => {
                        const c = document.createElement('canvas');
                        c.width = c.height = 160;
                        const ctx = c.getContext('2d');
                        ctx.fillStyle = 'red';
                        ctx.fillRect(0, 0, 160, 160);
                        return c.toDataURL('image/png').split(',')[1];
                    });
                    await page
                        .locator('input[type=file]')
                        .setInputFiles({
                            name: 'sample.png',
                            mimeType: 'image/png',
                            buffer: Buffer.from(png, 'base64'),
                        });
                }
                await page.getByRole('textbox').fill(q);
                await page.evaluate(() => {
                    window.observer?.disconnect();
                    window.partial = new Set();
                    window.threads = [];
                    window.usedClock = false;
                    window.observer = new MutationObserver(() => {
                        const p = [...document.querySelectorAll('.whitespace-pre-wrap')];
                        if (p.length > 1 && p.at(-1).innerText.trim()) window.partial.add(p.at(-1).innerText);
                        if (document.body.innerText.includes('Using local_date')) window.usedClock = true;
                        const t = document.body.innerText.match(/Reading prompt on CPU · \d+ threads?/);
                        if (t) window.threads.push(t[0]);
                    });
                    window.observer.observe(document.body, { subtree: true, childList: true, characterData: true });
                });
                await page.locator('form button[type=submit]').click();
                await page.getByText('New chat', { exact: true }).waitFor({ timeout: 150000 });
                const result = await page.evaluate(() => ({
                    text: [...window.partial].at(-1),
                    usedClock: window.usedClock,
                    chunks: window.partial.size,
                    threads: window.threads.at(-1),
                    usage: document.querySelector('output')?.innerText,
                }));
                if (direct) {
                    assert.equal(result.usage, undefined);
                    assert.equal(result.threads, undefined);
                    assert.equal(downloads.length, 0, 'exact read must skip the generator and encoder');
                } else {
                    assert(result.usage?.includes('/4096'));
                    assert(result.threads?.includes('6 threads'));
                    if (!image) assert(result.chunks > 1);
                }
                if (q === 'hi') {
                    assert.equal(result.usedClock, false);
                    assert.match(result.text, /^(?:hi|hey|hello)\b/i);
                }
                if (image) assert.match(result.text, /red/i);
                if (allowed.includes('pages_list')) {
                    assert.deepEqual(calls, [{ name: 'pages_list', args: {} }]);
                    assert.match(result.text, /Orchid Observatory/);
                } else assert.equal(calls.length, 0);
                assert.equal(downloads.filter(([p]) => p === active.path).length, direct ? 0 : 1);
                const row = {
                    id: active.id,
                    q,
                    ...result,
                    calls,
                    ms: Date.now() - start,
                    free: free(),
                    downloads: [...downloads],
                };
                console.log(JSON.stringify(row));
                await page.getByText('New chat', { exact: true }).click();
            }
            if (active.id === 'nano') {
                // The explicit ranking probe may have downloaded MiniLM before this turn.
                downloads.length = 0;
                useDefault = true;
                allowed = ['pages_list'];
                await turn('List my workspace pages.', false, true);
                useDefault = false;
            }
            allowed = ['local_date'];
            await turn('hi');
            allowed = [];
            await turn('Say hello and introduce yourself in one short sentence.');
            assert(!downloads.some(([p]) => p === visionModel.projectorPath));
            allowed = active.id === 'nano' ? tools.filter(x => x.name !== 'local_date').map(x => x.name) : ['pages_list'];
            await turn('Use pages_list to list my workspace pages. What is the page title?');
            if (active.id === 'vision') {
                allowed = [];
                await turn('What color is the image?', true);
                assert.equal(downloads.filter(([p]) => p === visionModel.projectorPath).length, 1);
                if (offlineImage) {
                    const count=downloads.length;
                    let network=0;
                    page.on('response',r=>{if (r.url().startsWith('http') && r.ok() && !r.fromServiceWorker())network++;});
                    await page.context().setOffline(true);
                    assert.equal(await page.evaluate(()=>navigator.onLine),false);
                    await turn('Name the color in this picture.',true);
                    assert.equal(network,0);
                    assert.equal(downloads.length,count);
                }
            }
        } finally {
            clearInterval(monitor);
            console.log('Minimum observed free MiB', minimumAvailable);
            await browser.close();
        }
    }
} finally {
    server.closeAllConnections();
    server.close();
}
