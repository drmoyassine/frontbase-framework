// Opt-in, CPU-only. Run from the repository root with a built console and
// a directory containing lfm230.gguf, mini.onnx and mini.tokenizer.json.
// This measures literal answers from Workspace Agent, separate from the
// transport and denial assertions in packages/backend/test/record-connection.mjs.
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { freemem } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { miniLMAssets, nanoModel } from '../packages/agent/dist/browser-models.js';
import { offlineDatabase } from '../packages/backend/test/offline-database.mjs';
import { recordApplication, scenarios } from '../packages/backend/test/record-application.mjs';

const {chromium} = createRequire(new URL('../examples/cf-full/package.json',import.meta.url))('@playwright/test');
assert(process.argv[2], 'Pass the local model directory. No weights will be downloaded.');
const weights = new Map([[nanoModel.path,'lfm230.gguf'],[miniLMAssets.encoder.path,'mini.onnx'],
    [miniLMAssets.tokenizer.path,'mini.tokenizer.json']]);
for (const name of weights.values()) assert(statSync(resolve(process.argv[2],name)).isFile());
const root = resolve('packages/console/dist');
const base = '/frontbase-admin/';
const types = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript',
    '.json':'application/json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml'};
// A source filter permits resuming a particular bank after a RAM stop.
const answerOnly = process.argv.includes('--no-personal-sync');
const filter = process.argv.slice(3).find(arg=>arg!=='--no-personal-sync');
const selected = scenarios.filter(([,source])=>!filter || source===filter);
assert(selected.length, 'Expected maintenance, dispatch or projects');
const database = await offlineDatabase();
const host = await recordApplication(database.db);
let origin, browser;
const server = createServer(async (req,res) => {
    try {
        const {pathname} = new URL(req.url,origin);
        if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin))
            return res.writeHead(403).end();
        res.setHeader('Cross-Origin-Opener-Policy','same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
        res.setHeader('Cache-Control','no-store');
        if (weights.has(pathname)) {
            const file = resolve(process.argv[2],weights.get(pathname));
            const size = statSync(file).size;
            const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
            const start = range ? Number(range[1]) : 0;
            const end = range?.[2] ? Math.min(Number(range[2]),size-1) : size-1;
            if (start > end) return res.writeHead(416).end();
            if (range) res.setHeader('content-range','bytes '+start+'-'+end+'/'+size);
            res.writeHead(range ? 206 : 200,{'content-length':end-start+1,'content-type':'application/octet-stream',
                'accept-ranges':'bytes',etag:'"'+size+'"'});
            if (req.method === 'HEAD') return res.end();
            const stream = createReadStream(file,{start,end});
            res.on('close',()=>stream.destroy());
            return stream.pipe(res);
        }
        if (pathname.startsWith('/api/')) {
            const parts = [];
            for await (const chunk of req) parts.push(chunk);
            const response = await host.app.fetch(new Request(origin+req.url,{
                headers:req.headers, method:req.method, body:parts.length ? Buffer.concat(parts) : undefined,
            }));
            res.writeHead(response.status,Object.fromEntries(response.headers));
            return res.end(new Uint8Array(await response.arrayBuffer()));
        }
        if (!pathname.startsWith(base)) return res.writeHead(404).end();
        const file = resolve(root,extname(pathname) ? pathname.slice(base.length) : 'index.html');
        if (!file.startsWith(root+sep) || !statSync(file,{throwIfNoEntry:false})?.isFile())
            return res.writeHead(404).end();
        res.writeHead(200,{'content-type':types[extname(file)] ?? 'application/octet-stream'});
        createReadStream(file).pipe(res);
    } catch (error) {
        console.error(error.message);
        res.writeHead(500).end();
    }
});
const free = () => Math.floor(freemem()/1048576);
let minimum = free();
const guard = setInterval(()=>{
    minimum = Math.min(minimum,free());
    if (minimum < 2200 && browser) {
        clearInterval(guard);
        console.error('Stopping for low memory. Rerun the incomplete source bank separately.');
        void browser.close();
    }
},800);
const questions = [
    'What is the current FIELD code? Reply with just the code.',
    'Give the FIELD code as digits only.',
    'Which code is assigned to this FIELD? Return the number only.',
    'Look up my FIELD code. Respond only with the numeric value.',
    'What code is stored for the FIELD? Just the digits.',
];
try {
    assert(minimum > 2950, 'Insufficient memory for the browser run');
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    origin = 'http://127.0.0.1:'+server.address().port;
    for (const [name,source,entity,key] of selected) {
        console.log('Starting',source,'with',free(),'MiB free');
        assert(free() > 2950, 'Insufficient memory to load another model');
        browser = await chromium.launch({executablePath:process.env.CHROME_EXE,
            args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        const ctx = await browser.newContext({serviceWorkers:'block'});
        // Linked replies never read personal history. Avoid starting the unrelated
        // personal PGlite worker on low-memory machines during this answer test.
        if (answerOnly) {
            console.log('Personal sync off in this disposable browser. Record checks remain on.');
            await ctx.addInitScript(()=>localStorage.setItem('fb.offline.v1.workspace.disabled','1'));
        }
        const tab = await ctx.newPage();
        const button = name=>tab.getByRole('button',{name,exact:true});
        const login = await ctx.request.post(origin+'/api/auth/login',{data:host.accounts.get('secondary')});
        assert.equal(login.status(),200);
        const peer = (await ctx.cookies()).map(c=>c.name+'='+c.value).join('; ');
        const first = await host.login('primary');
        const preset = {preset:'record',space:'work',source,entity};
        const primary = host.assign('primary',await host.publish(first,preset,name),preset,key);
        const secondary = host.assign('secondary',await host.publish(peer,preset,name+' reviewer'),preset,key);
        await tab.goto(origin+base+'ai-agents');
        await tab.getByRole('group',{name:'Editor tabs'}).waitFor();
        assert(await tab.evaluate(()=>crossOriginIsolated && navigator.hardwareConcurrency >= 6));
        await button('Toggle Agent Chat').click();
        let hits = 0;
        async function save(record,code,base) {
            primary.scope.record = record;
            const device = await host.device(first);
            const permit = await device.issue();
            assert(permit);
            const value = {kind:'fact',text:'The '+key+' code is '+code+'.'};
            assert.equal(await device.exchange(permit).save({key,op:crypto.randomUUID(),base,value}),'accepted');
        }
        for (let n=0; n<20; n++) {
            if (n) await button('New chat').click();
            const candidate = n===13 ? '2384' : String(randomInt(1000,10000));
            const codes = new Set([candidate]);
            while (codes.size<3) codes.add(String(randomInt(1000,10000)));
            const [,rival,prior] = codes;
            await save('rival-'+n,rival,0);
            await save('case-'+n,prior,0);
            await save('case-'+n,candidate,1);
            secondary.scope.record = primary.scope.record;
            const question = questions[n%questions.length].replaceAll('FIELD',key);
            await tab.locator('input[placeholder^="Ask "]').last().fill(question);
            const reading = tab.waitForResponse(r=>r.url().endsWith('/linked-memory'),{timeout:90000});
            const start = performance.now();
            await button('Send message').click();
            const retrieval = await (await reading).json();
            assert.equal(retrieval.recipient.scope.record,'case-'+n);
            assert.equal(retrieval.fact.text,'The '+key+' code is '+candidate+'.');
            await button('Regenerate reply').waitFor({timeout:90000});
            const reply = (await tab.locator('.justify-start .whitespace-pre-wrap').last().innerText()).trim();
            const numbers = reply.match(/\d+/g) ?? [];
            const exact = numbers.length===1 && numbers[0]===candidate;
            console.log(name,n,candidate,reply.slice(0,110),exact?'PASS':'MISS',Math.round(performance.now()-start),free());
            assert(!reply.includes(prior) && !reply.includes(rival),'Stale or wrong record');
            if (exact) hits++;
            assert(n+1-hits<=1,'Below 95% even if all remaining answers are correct');
        }
        console.log(name,hits+'/20, zero wrong sources');
        await browser.close();
        browser = undefined;
    }
    assert.equal(host.requests.length,0,'Must use local inference');
} finally {
    clearInterval(guard);
    console.log('Minimum free MiB',minimum);
    await browser?.close();
    server.close();
    await database.dispose();
}
