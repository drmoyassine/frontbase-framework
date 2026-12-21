// Opt-in, CPU-only. Run from the repository root with a built console and
// a directory containing lfm230.gguf, mini.onnx and mini.tokenizer.json.
// Pass --memory-controls instead of the directory for UI checks without a model.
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
import { questions,codeFor } from '../packages/backend/test/record-parity.mjs';
import { recordApplication, scenarios } from '../packages/backend/test/record-application.mjs';

const {chromium} = createRequire(new URL('../examples/cf-full/package.json',import.meta.url))('@playwright/test');
assert(process.argv[2], 'Pass the local model directory. No weights will be downloaded.');
const controls = process.argv[2]==='--memory-controls';
const weights = new Map([[nanoModel.path,'lfm230.gguf'],[miniLMAssets.encoder.path,'mini.onnx'],
    [miniLMAssets.tokenizer.path,'mini.tokenizer.json']]);
if (!controls) for (const name of weights.values()) assert(statSync(resolve(process.argv[2],name)).isFile());
const root = resolve('packages/console/dist');
const base = '/frontbase-admin/';
const types = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript',
    '.json':'application/json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml'};
// A source filter permits resuming a particular bank after a RAM stop.
const answerOnly = process.argv.includes('--no-personal-sync');
const identifiers = process.argv.includes('--identifier-text');
const replay = process.argv.includes('--replay-2k3');
const trace = replay ? await import('./frontagent-record-trace.mjs') : undefined;
const filter = process.argv.slice(3).find(arg=>!['--no-personal-sync','--identifier-text','--replay-2k3'].includes(arg));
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
            if (controls) return res.writeHead(404).end();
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
async function checkControls() {
    for(const account of ['primary','unrelated']) {
        const ctx = await browser.newContext({serviceWorkers:'block'});
        const login = await ctx.request.post(origin+'/api/auth/login',{data:host.accounts.get(account)});
        assert.equal(login.status(),200);
        const cookie = (await ctx.cookies()).map(c=>c.name+'='+c.value).join('; ');
        const tab = await ctx.newPage();
        const button = name=>tab.getByRole('button',{name,exact:true});
        await tab.goto(origin+base+'ai-agents');
        const tabs = tab.getByRole('group',{name:'Editor tabs'});
        await tabs.waitFor();
        if(account==='primary'){
            await tabs.getByText('Loop').click();
            await tab.getByText('Manage memory',{exact:true}).click();
            await tab.getByLabel(/Keep track of the current goal/).waitFor();
            await tabs.getByText('Settings').click();
            await tab.getByText('Memory · Personal',{exact:true}).click();
            await tab.getByLabel('Who can use this memory?').selectOption('record');
            await tab.getByLabel('App connection').selectOption({label:'Current service job · Approved field'});
            await button('Save draft').click();
            await button('Publish draft').click();
            await tab.getByText('Check browser access').waitFor();
            const live = await (await host.api(cookie,'profile?catalogue=1')).json();
            const preset = {preset:'record',space:'work',source:'service',entity:'job'};
            assert.deepEqual(live.profile.context.memory,preset);
            host.assign(account,String(live.revisions.activeRevision),preset,'reference');
            const device = await host.device(cookie);
            const permit = await device.issue();
            assert.equal(await device.exchange(permit).save({key:'reference',op:crypto.randomUUID(),
                base:0,value:{kind:'fact',text:'Selected rule 2371'}}),'accepted');
            const destination = tab.getByRole('combobox',{name:/Destination/});
            await button('Check browser access').click();
            await tab.getByText(/can read one approved reference/).waitFor();
            await destination.selectOption('Docker');
            await button('Check docker access').click();
            await tab.getByText(/one approved reference with Docker/).waitFor();
            await destination.selectOption('Remote');
            await button('Check remote access').click();
            await tab.getByText(/No approved reference available/).waitFor();
            assert(!(await tab.locator('body').innerText()).includes('Selected rule 2371'));
            console.log('Published by name. Browser and Docker granted, remote denied, value withheld.');
        } else {
            await button('Toggle Agent Chat').click();
            await tab.getByText('Saved chats, notes and search',{exact:true}).click();
            await tab.getByText('Memory explorer',{exact:true}).click();
            await tab.getByText(/earlier messages outside the history limit/).waitFor();
            const input = tab.getByLabel('Memory note',{exact:true});
            await input.fill('Inventory route 1');
            await tab.getByRole('combobox',{name:/Use for/}).selectOption('7');
            await button('Save note').click();
            await button('Edit note Inventory route 1').click();
            await input.fill('Inventory route 2');
            await button('Save changes').click();
            await button('Inventory route 2').waitFor();
            await tab.locator('summary').filter({hasText:'Active until'}).click();
            await button('Expire now').click();
            await tab.getByText(/Expired · excluded/).waitFor();
            await button('Restore previous text').click();
            await button('Inventory route 1').waitFor();
            assert(await button('Inventory route 1').isDisabled());
            await button('Reactivate').click();
            await tab.getByText(/Active · no expiry/).waitFor();
            assert(await button('Inventory route 1').isEnabled());
            await button('Forget note Inventory route 1').click();
            await tab.getByText('Personal notes · 1').waitFor({state:'hidden'});
            assert.equal(await tab.getByText(/^Inventory route/).count(),0);
            console.log('Personal note creation, expiry, undo, explicit reactivation and removal passed.');
        }
        await ctx.close();
    }
}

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
try {
    assert(minimum > 2950, 'Insufficient memory for the browser run');
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    origin = 'http://127.0.0.1:'+server.address().port;
    for (const [name,source,entity,key] of selected) {
        console.log('Starting',controls?'memory controls':source+(identifiers?' (text identifiers)':''),'with',free(),'MiB free');
        assert(free() > 2950, 'Insufficient memory to load another model');
        browser = await chromium.launch({executablePath:process.env.CHROME_EXE,
            args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        if (controls) { await checkControls(); break; }
        const ctx = await browser.newContext({serviceWorkers:'block'});
        // Linked replies never read personal history. Avoid starting the unrelated
        // personal PGlite worker on low-memory machines during this answer test.
        if (answerOnly) {
            console.log('Personal sync off in this disposable browser. Record checks remain on.');
            await ctx.addInitScript(()=>localStorage.setItem('fb.offline.v1.workspace.disabled','1'));
        }
        const startTrace = await trace?.traceBrowser(ctx);
        const tab = await ctx.newPage();
        const button = name=>tab.getByRole('button',{name,exact:true});
        const login = await ctx.request.post(origin+'/api/auth/login',{data:host.accounts.get('secondary')});
        assert.equal(login.status(),200);
        const peer = (await ctx.cookies()).map(c=>c.name+'='+c.value).join('; ');
        const first = await host.login('primary');
        const preset = {preset:'record',space:'work',source,entity};
        const primary = host.assign('primary',await host.publish(first,preset,name,identifiers),preset,key);
        const secondary = host.assign('secondary',await host.publish(peer,preset,name+' reviewer',identifiers),preset,key);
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
            const codes = new Set(trace?.replayCodes(source,n) ?? [codeFor(n)]);
            while (codes.size<3) codes.add(String(randomInt(1000,10000)));
            const [candidate,rival,prior] = codes;
            await save('rival-'+n,rival,0);
            await save('case-'+n,prior,0);
            await save('case-'+n,candidate,1);
            secondary.scope.record = primary.scope.record;
            const question = questions[n%questions.length].replaceAll('FIELD',key);
            await tab.locator('input[placeholder^="Ask "]').last().fill(question);
            const reading = tab.waitForResponse(r=>r.url().endsWith('/linked-memory'),{timeout:90000});
            const inspect = await startTrace?.(tab);
            const start = performance.now();
            await button('Send message').click();
            const retrieval = await (await reading).json();
            assert.equal(retrieval.recipient.scope.record,'case-'+n);
            assert.equal(retrieval.fact.text,'The '+key+' code is '+candidate+'.');
            await tab.locator('.justify-start .whitespace-pre-wrap').filter({hasText:/\S/}).last().waitFor({timeout:90000});
            const released=Math.round(performance.now()-start);
            await button('Regenerate reply').waitFor({timeout:90000});
            const reply = (await tab.locator('.justify-start .whitespace-pre-wrap').last().innerText()).trim();
            const numbers = reply.match(/\d+/g) ?? [];
            const exact = numbers.length===1 && numbers[0]===candidate;
            if(inspect)console.log('Timing',JSON.stringify({source,n,identifiers,exact,released,...await inspect()}));
            console.log(name,n,candidate,reply.slice(0,110),exact?'PASS':'MISS',released,free());
            assert(!reply.includes(prior) && !reply.includes(rival),'Stale or wrong record');
            if (exact) hits++;
            // Finish the paired timing sample even if the historical control fails.
            // Invalid permissions and stale/rival selections still abort immediately.
            if (!replay) assert(n+1-hits<=1,'Below 95% even if all remaining answers are correct');
        }
        console.log(name,hits+'/20, zero wrong sources');
        assert(hits >= 19, 'Below 95% on the paired bank');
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
