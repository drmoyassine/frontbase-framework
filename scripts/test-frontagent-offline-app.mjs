// Run after the workspace build with Playwright Chromium installed. No external services or weights.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {sqliteRunner} from '../packages/edge-infra/dist/index.js';
import {createApiApp} from '../packages/backend/dist/api/app.js';
import {migrateUp} from '../packages/backend/dist/db/migrations.js';
import {KeyValueStore} from '../packages/backend/dist/api/store.js';

const {chromium}=createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const {buildSync}=createRequire(resolve('packages/console/package.json'))('esbuild');
const sw=buildSync({stdin:{contents:"import {attachServiceWorker} from './packages/edge-core/src/sw.ts';attachServiceWorker(self);",
    resolveDir:process.cwd()},format:'esm',write:false,bundle:true,platform:'browser',target:'es2022'}).outputFiles[0].text;
const db=sqliteRunner(':memory:');
await migrateUp(db);
const app=await createApiApp({
    makeRunner:()=>db,sessionSecret:'local-only-'+crypto.randomUUID(),
    resolvePrincipal:async()=>({tenant:'_root',user:null}),
});
const id=crypto.randomUUID();
await new KeyValueStore(db,'_root').setJson('agent_profiles',[{id,name:'Offline',visitor_instructions:'Test'}],new Date().toISOString());
const api='/api/offline/visitor/'+id;
const prefix='/frontbase-admin/frontagent/';
const assets=resolve('packages/console/dist/frontagent');
let browser,origin,external=0;
const server=createServer((req,res)=>{
    const reply=(data,status=200,headers={})=>res.writeHead(status,headers).end(data);
    async function serve() {
        if(!origin||'http://'+req.headers.host!==origin)return reply('',403);
        const path=new URL(req.url,origin).pathname;
        // Only the hosted inference endpoint is a fixture. The visitor browser
        // client, offline API, current database schema and session cookie are real.
        if(path==='/api/frontagent/visitor/'+id){
            if(req.method==='GET')return reply(JSON.stringify({
                name:'Hosted test',instructions:'',clock:false,runtime:'docker',
            }),200,{'content-type':'application/json'});
            req.resume();
            const stream=['Hello',' from the server'].map(content=>
                'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n').join('');
            return reply(stream+'data: [DONE]\n\n',200,{'content-type':'text/event-stream'});
        }
        if(path===api && req.method==='POST'){
            let body='';
            for await(const chunk of req)body+=chunk;
            const result=await app.fetch(new Request(origin+path,{method:'POST',headers:req.headers,body}));
            return reply(await result.text(),result.status,Object.fromEntries(result.headers));
        }
        if(path==='/sw.js')return reply(sw,200,{'content-type':'text/javascript'});
        if(path==='/course')return reply('<!doctype html><body>Course</body>',200,{
            'content-type':'text/html','X-Frontbase-Offline':'public-v1','X-Frontbase-Published-Page':'public',
        });
        if(!path.startsWith(prefix))return reply('',404);
        const file=path.slice(prefix.length);
        if(!/^[a-zA-Z0-9_./-]+$/.test(file)||file.includes('..')||file.startsWith('/'))return reply('',400);
        const mime={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.json':'application/json'};
        return reply(await readFile(resolve(assets,file)),200,{'content-type':mime[extname(file)]||'application/octet-stream'});
    }
    void serve().catch(()=>reply('',500));
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
origin='http://127.0.0.1:'+server.address().port;
try {
    browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-gpu','--disable-background-networking']});
    const ctx=await browser.newContext();
    await ctx.route('**/*',route=>{
        if(route.request().url().startsWith(origin+'/'))return route.continue();
        external++;
        return route.abort();
    });
    const page=await ctx.newPage();
    page.setDefaultTimeout(30000);
    await page.goto(origin+'/course');
    await page.evaluate(async id=>{
        const api=await import('/frontbase-admin/frontagent/frontagent.js');
        if (!api.visitorSavingEnabled(id)) throw Error('Expected saving on by default');
        // The first collection should enroll the guest without an explicit prepare,
        // including two simultaneous users of the same SDK.
        await Promise.all([api.openOfflineCollection(id,'progress'),api.openOfflineCollection(id,'reading')]);
    },id);
    // Playwright's HTTP URL filter hides Secure cookies on loopback. Inspect
    // the disposable context and verify the server identity after reconnect.
    assert((await ctx.cookies()).some(c=>c.domain==='127.0.0.1'&&c.name==='__Host-fb-offline'&&c.httpOnly&&c.secure&&c.sameSite==='Strict'));
    await ctx.setOffline(true);
    await page.reload();
    assert.match(await page.locator('body').innerText(),/Offline copy/);
    await page.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        const lessons=await sdk.openOfflineCollection(id,'progress');
        await lessons.put('chapter',{status:'complete'});
        await sdk.queueOfflineSubmission(id,'feedback',{message:'Good lesson'},'response-1');
        await sdk.queueOfflineSubmission(id,'feedback',{message:'Good lesson'},'response-1');
    },id);
    await page.reload();
    assert.equal(await page.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        const lessons=await sdk.openOfflineCollection(id,'progress');
        return (await lessons.get('chapter')).status;
    },id),'complete');
    assert.equal((await db.query('SELECT seq FROM offline_changes',[])).length,0);
    await ctx.setOffline(false);
    await page.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        const lessons=await sdk.openOfflineCollection(id,'progress');
        await lessons.sync();
    },id);
    const pull=(page)=>page.evaluate(async path=>{
        const res=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:'{"changes":[]}'});
        if(!res.ok)throw Error('Failed to read synchronized records '+res.status);
        return (await res.json()).records;
    },api);
    const rows=await pull(page);
    assert.deepEqual(rows.map(r=>r.kind).sort(),['record','submission']);
    assert.equal(rows.find(r=>r.kind==='record').value.status,'complete');
    const stored=await db.query('SELECT encrypted_payload FROM offline_changes',[]);
    assert.equal(stored.length,2);
    assert.doesNotMatch(JSON.stringify(stored),/Good lesson|complete/);
    await page.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        await sdk.disconnectOfflineApp(id);
    },id);
    await page.reload();
    await page.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        if (sdk.visitorSavingEnabled(id)) throw Error('Opt-out did not persist');
        for (const action of [
            ()=>sdk.openOfflineCollection(id,'progress'),
            ()=>sdk.queueOfflineSubmission(id,'feedback',{message:'must not save'}),
        ]) {
            try { await action(); throw Error('Disabled store silently reopened'); }
            catch (error) { if (!String(error).includes('Saving is off')) throw error; }
        }
        await sdk.prepareOfflineApp(id,'/course');
        if (!sdk.visitorSavingEnabled(id)) throw Error('Explicit re-enable failed');
        const lessons=await sdk.openOfflineCollection(id,'progress');
        if ((await lessons.get('chapter'))?.status !== 'complete') throw Error('Lost prior guest data');
    },id);
    const other=await browser.newPage();
    await other.goto(origin+'/course');
    await other.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        await sdk.queueOfflineSubmission(id,'feedback',{message:'different guest'},'first-use');
        await (await sdk.openOfflineCollection(id,'progress')).sync();
    },id);
    const guestRows=await pull(other);
    assert.equal(guestRows.length,1);
    assert.equal(guestRows[0].value.fields.message,'different guest');
    assert.equal((await pull(page)).length,2);
    await other.close();
    await page.close();

    const hosted=await browser.newPage();
    await hosted.goto(origin+prefix+'visitor.html#profile='+id);
    const saving=hosted.locator('#save-history');
    await hosted.getByText('Hosted test',{exact:true}).waitFor();
    assert(await saving.isChecked());
    const send=async text=>{
        await hosted.locator('#prompt').fill(text);
        await hosted.getByRole('button',{name:'Send',exact:true}).click();
        await hosted.locator('section').getByText('Hello from the server',{exact:true}).waitFor();
        await hosted.waitForFunction(()=>!document.querySelector('#prompt').disabled);
    };
    await send('Hosted question');
    await hosted.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('Conversation saved'));
    await hosted.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        await (await sdk.openOfflineCollection(id,'progress')).sync();
    },id);
    const history=await pull(hosted);
    assert.equal(history.length,1);
    assert.equal(history[0].kind,'conversation');
    assert.equal(history[0].value.runtime,'docker');
    assert.equal(history[0].value.question,'Hosted question');
    assert.equal(history[0].value.answer,'Hello from the server');
    await hosted.reload();
    await hosted.locator('section').getByText('Hosted question',{exact:true}).waitFor();
    await saving.uncheck();
    await hosted.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('Saving is off'));
    await hosted.reload();
    await hosted.getByText('Hosted test',{exact:true}).waitFor();
    assert.equal(await saving.isChecked(),false);
    assert.equal(await hosted.locator('section').innerText(),'');
    await send('Unsaved question');
    assert.deepEqual(await pull(hosted),history);
    assert.equal(external,0);
    console.log('PASS First-use SDK collections, hosted visitor history, opt-out, re-enable, PGlite offline reopen, idempotent encrypted sync and isolated guest identities.');
} finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    db.close();
}
