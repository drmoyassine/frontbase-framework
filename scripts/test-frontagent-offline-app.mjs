// Run after the workspace build with Playwright Chromium installed. No external services or weights.
import assert from 'node:assert/strict';
import {freemem} from 'node:os';

import {createInquiryForm} from '../packages/edge-core/dist/forms/public-form.js';
import {renderOfflineInquiry,renderPublicFormDraft} from '../packages/edge-core/dist/ssr/components/publicForm.js';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {offlineDatabase} from '../packages/backend/test/offline-database.mjs';
import {createSecretCipher} from '../packages/backend/dist/db/secret-cipher.js';
import {Phase2Store} from '../packages/backend/dist/db/phase2-store.js';
import {AppUserSessions} from '../packages/backend/dist/api/app-user-sessions.js';
import {createApiApp} from '../packages/backend/dist/api/app.js';
import {migrateUp} from '../packages/backend/dist/db/migrations.js';
import {KeyValueStore} from '../packages/backend/dist/api/store.js';

const {chromium}=createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const {buildSync}=createRequire(resolve('packages/console/package.json'))('esbuild');
const sw=buildSync({stdin:{contents:"import {attachServiceWorker} from './packages/edge-core/src/sw.ts';attachServiceWorker(self);",
    resolveDir:process.cwd()},format:'esm',write:false,bundle:true,platform:'browser',target:'es2022'}).outputFiles[0].text;
const {db,dispose}=await offlineDatabase();
const secret='local-only-'+crypto.randomUUID();
const accounts=new Map();
await migrateUp(db);
const app=await createApiApp({
    makeRunner:()=>db,sessionSecret:secret,
    externalFetch:async (url,init)=>{
        assert.equal(String(url),'https://id.test/auth/v1/user');
        const subject=accounts.get(new Headers(init.headers).get('Authorization'));
        return subject ? Response.json({id:subject}) : Response.json({}, {status:401});
    },
    resolvePrincipal:async()=>({tenant:'_root',user:null}),
});
const id=crypto.randomUUID();
await new KeyValueStore(db,'_root').setJson('agent_profiles',[{id,name:'Offline',visitor_instructions:'Test'}],new Date().toISOString());
const api='/api/offline/visitor/'+id;
const prefix='/frontbase-admin/frontagent/';
const assets=resolve('packages/console/dist/frontagent');
let visitorRuntime='docker';
let browser,peerBrowser,origin,external=0,inquiryPosts=0,revoked=false;
const lowMemory = process.argv.includes('--low-memory');
let guard, minimumFreeMiB = Infinity;
const server=createServer((req,res)=>{
    const reply=(data,status=200,headers={})=>res.writeHead(status,headers).end(data);
    async function serve() {
        if(!origin||'http://'+req.headers.host!==origin)return reply('',403);
        const path=new URL(req.url,origin).pathname;
        if(path==='/api/app-users/session/' && req.method==='POST'){
            const result=await app.fetch(new Request(origin+path,{method:'POST',headers:req.headers}));
            return reply(await result.text(),result.status,Object.fromEntries(result.headers));
        }
        // The hosted inference and upstream identity endpoints are fixtures. The visitor browser
        // client, offline API, current database schema and session cookie are real.
        if(path==='/api/frontagent/visitor/'+id){
            if(req.method==='GET')return reply(JSON.stringify({
                name:'Hosted test',instructions:'',clock:false,runtime:visitorRuntime,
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
        if(path==='/static/react/hydrate.js')return reply(await readFile(resolve('packages/hydrate/dist/hydrate.js')),200,{'content-type':'text/javascript'});
        if(path==='/inquiry/'||path==='/personal/'){
            if(revoked)return reply('No longer public',403,{'content-type':'text/plain','cache-control':'no-store'});
            const snapshot=req.headers['x-frontbase-offline']==='snapshot-v1';
            const draft={...createInquiryForm(),offlineDraft:{profileId:id,fields:['message']}};
            if(path==='/personal/')draft.offlineDraft.inboxOnly=true;
            const markup=snapshot || draft.offlineDraft.inboxOnly ? renderOfflineInquiry('contact',draft,'en') : renderPublicFormDraft('contact',draft,'online-only');
            return reply('<!doctype html><body>'+markup+'<script type="module" src="/static/react/hydrate.js?v=1"></script></body>',200,{
                'content-type':'text/html','X-Frontbase-Published-Page':'public',
                ...(snapshot ? {'X-Frontbase-Offline':'public-v1','content-security-policy':"form-action 'none'; base-uri 'none'"} : {'cache-control':'no-store'}),
            });
        }
        if(path==='/api/public/inquiries'){inquiryPosts++;return reply('',403);}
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
    // PGlite compiles inside each independent device. Keep the same storage,
    // timeouts and assertions when reducing WASM compilation and page caching.
    const args=['--disable-gpu','--disable-background-networking'];
    if (lowMemory) args.push('--js-flags=--liftoff-only --optimize-for-size','--disable-extensions','--disable-back-forward-cache');
    browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args});
    if (lowMemory) {
        guard=setInterval(()=>{
            minimumFreeMiB=Math.min(minimumFreeMiB,Math.floor(freemem()/1048576));
            if (minimumFreeMiB<2300) {
                clearInterval(guard);
                console.error('Stopping the offline fixture for low memory.');
                process.exitCode=1;
                void browser.close();
                void peerBrowser?.close();
            }
        },250);
        guard.unref();
    }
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
        const drafts=await sdk.openOfflineForm(id,'lesson',['message','rating']);
        const form=document.createElement('form');
        document.body.appendChild(form);
        form.innerHTML='<input name="message" required><select name="rating"><option>ok</option></select>'+
            '<input type="hidden" name="_ticket" value="do-not-copy"><input type="password" name="pin">';
        form.action='/api/public/inquiries';
        form.elements.message.value='Good lesson';
        const denied=async run=>{
            const ok=await run().then(()=>true,()=>false);
            if(ok) throw Error('Unsafe form accepted');
        };
        for (const name of ['pin','_ticket','notPresent']) {
            await denied(async()=> (await sdk.openOfflineForm(id,'lesson',[name])).save(form));
        }
        await drafts.save(form);
        await denied(()=>drafts.queue(form,'response-1'));
        if(await drafts.receipt('response-1')!=='missing')throw Error('A native workflow was queued');
        const inbox=await sdk.openOfflineForm(id,'feedback',['message']);
        const feedback=document.createElement('form');
        feedback.innerHTML='<textarea required name="message">Good lesson</textarea>';
        await Promise.all([inbox.queue(feedback,'response-1'),inbox.queue(feedback,'response-1')]);
        await sdk.queueOfflineSubmission(id,'feedback',{message:'Good lesson'},'response-1');
        feedback.elements.message.value='different';
        await denied(()=>inbox.queue(feedback,'response-1'));
        if(await inbox.receipt('response-1')!=='pending')throw Error('Offline inbox receipt missing');
        // Fail a visitor upgrade at the last cache write, while a form, a
        // collection change and a queued submission are still only on-device.
        const key='/frontbase-admin/.offline-visitor';
        const installed=async()=>(await caches.match(key,{cacheName:'frontbase-offline-index-v1'})).text();
        const before=await installed(), names=(await caches.keys()).sort().join(',');
        const put=Cache.prototype.put, original=window.fetch;
        let interrupted=false;
        try {
            window.fetch=(url,options)=>{
                if (String(url).endsWith('/offline-assets.json'))
                    return Promise.resolve(Response.json({version:'upgrade-test',assets:['update.js']}));
                if (String(url).endsWith('/update.js')) return Promise.resolve(new Response('// fixture'));
                if (String(url).endsWith('/visitor.html'))
                    return Promise.resolve(new Response('<!doctype html>',{headers:{'content-type':'text/html'}}));
                return original(url,options);
            };
            Cache.prototype.put=function(path,data){
                if(String(path)===key) throw new DOMException('Full','QuotaExceededError');
                return put.call(this,path,data);
            };
            await sdk.prepareOfflineApp(id);
        } catch(error) {
            if(error.name!=='QuotaExceededError')throw error;
            interrupted=true;
        } finally {
            Cache.prototype.put=put;
            window.fetch=original;
        }
        if(!interrupted || before!==await installed() || (await caches.keys()).sort().join(',')!==names)
            throw Error('Failed visitor upgrade replaced the working shell or left staged files');
    },id);
    await page.reload();
    assert.equal(await page.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        const lessons=await sdk.openOfflineCollection(id,'progress');
        const drafts=await sdk.openOfflineForm(id,'lesson',['message','rating']);
        const form=document.createElement('form');
        form.innerHTML='<input name="message"><select name="rating"><option>other</option></select>'+
            '<input type="hidden" name="_ticket" value="new-ticket">';
        if(await drafts.restore(form).then(()=>true,()=>false) || form.elements.message.value)
            throw Error('Changed form partially restored');
        form.elements.rating.add(new Option('ok'));
        if(!await drafts.restore(form) || form.elements.message.value!=='Good lesson'
            || form.elements.rating.value!=='ok' || form.elements._ticket.value!=='new-ticket')
            throw Error('Offline draft not restored');
        const inbox=await sdk.openOfflineForm(id,'feedback',['message']);
        if(await inbox.receipt('response-1')!=='pending')throw Error('Lost pending receipt after interrupted upgrade');
        return (await lessons.get('chapter')).status;
    },id),'complete');
    console.log('PASS interrupted visitor upgrade with pending draft, collection edit and receipt');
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
    assert.deepEqual(rows.map(r=>r.kind).sort(),['record','record','submission']);
    assert.equal(rows.find(r=>r.key==='progress:chapter').value.status,'complete');
    assert.deepEqual(rows.find(r=>r.key==='form-drafts:lesson').value,{message:'Good lesson',rating:'ok'});
    assert.deepEqual(rows.find(r=>r.kind==='submission').value.fields,{message:'Good lesson'});
    assert.equal(await page.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        return (await sdk.openOfflineForm(id,'feedback',['message'])).receipt('response-1');
    },id),'synced');
    const stored=await db.query('SELECT encrypted_payload FROM offline_changes',[]);
    assert.equal(stored.length,3);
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
    // Release the first PGlite worker before starting the second guest on
    // constrained machines. Return to the same browser context to check it.
    if (lowMemory) await page.goto('about:blank');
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
    await other.close();
    if (lowMemory) await page.goto(origin+'/course');
    assert.deepEqual((await pull(page)).map(r=>r.key).sort(),rows.map(r=>r.key).sort());
    // Render a real inquiry and exercise its progressively enhanced buttons.
    // No ticket, consent or unselected field may enter the personal draft.
    const draftPage = { ...createInquiryForm(), offlineDraft:{profileId:id,fields:['message']} };
    const render = (draft,ticket) => renderPublicFormDraft('contact',draft,ticket);
    assert.doesNotMatch(render(draftPage),/data-draft-profile/);
    for (const name of ['consent','phone','password','unknown']) {
        assert.doesNotMatch(render({...draftPage,offlineDraft:{profileId:id,fields:['message',name]}},'test'),/data-draft-profile/);
    }
    const hydrate = buildSync({stdin:{contents:"import {initializeSimpleFormProtection} from './packages/hydrate/src/form-protection.ts';initializeSimpleFormProtection(document);",
        resolveDir:process.cwd()},format:'iife',write:false,bundle:true,platform:'browser',target:'es2022'}).outputFiles[0].text;
    const mount = async (ticket,target=page) => {
        await target.evaluate(markup=>{
            document.querySelector('#contact')?.remove();
            document.body.insertAdjacentHTML('beforeend',markup);
        },render(draftPage,ticket));
        await target.addScriptTag({content:hydrate});
    };
    const act=async(action,match,target=page)=>{
        await target.locator('[data-draft-action="'+action+'"]').click();
        await target.waitForFunction(()=>!document.querySelector('fieldset[data-draft-profile]').disabled);
        assert.match(await target.locator('[data-draft-status]').innerText(),match);
    };
    await mount('first-ticket');
    await ctx.setOffline(true);
    await page.fill('#contact [name="message"]','Only the selected value');
    await page.fill('#contact [name="email"]','not-in-the-draft@example.com');
    await act('save',/Saved on this device.*Keep this tab open/);
    await mount('fresh-ticket');
    await act('restore',/Draft restored/);
    assert.equal(await page.inputValue('#contact [name="message"]'),'Only the selected value');
    assert.equal(await page.inputValue('#contact [name="email"]'),'');
    assert.equal(await page.inputValue('#contact [name="_ticket"]'),'fresh-ticket');
    await ctx.setOffline(false);
    await act('save',/saved and synced/);
    assert.deepEqual((await pull(page)).find(r=>r.key.startsWith('form-drafts:inquiry-')).value,{message:'Only the selected value'});
    page.once('dialog',d=>d.accept());
    await act('clear',/deleted and synced/);
    await mount('last-ticket');
    await act('restore',/No draft/);
    // Inbox delivery never submits to the inquiry endpoint, even online.
    await page.goto(origin+'/personal/');
    const inboxField='#contact [name="message"]';
    assert.equal(await page.locator('[name="_ticket"],[type=submit],form[action]').count(),0);
    await page.fill(inboxField,'One personal copy');
    await act('save',/saved and synced.*Reopen/);
    await ctx.setOffline(true);
    await page.reload();
    await act('restore',/Draft restored/);
    await act('inbox',/Sync pending/);
    await act('inbox',/Sync pending/);
    await page.reload();
    await act('receipt',/Sync pending/);
    await ctx.setOffline(false);
    await act('receipt',/Synced to your personal inbox/);
    await page.fill(inboxField,'One personal copy');
    await act('inbox',/Synced to your personal inbox/);
    await page.fill(inboxField,'Different answers');
    await act('inbox',/Could not confirm/);
    const copies=async()=> (await pull(page)).filter(r=>r.value?.fields?.message==='One personal copy');
    assert.equal((await copies()).length,1);
    assert.equal(inquiryPosts,0);
    console.log('PASS personal inbox offline retries, reload, receipt, changed answers and no workflow submission');

    // A new offline tab must open a blank editor with no submission power.
    await page.goto(origin+'/inquiry/');
    await page.fill('#contact [name="message"]','Draft survives closing this tab');
    await act('save',/saved and synced.*Reopen this page offline/);
    const cached=await page.evaluate(async()=>{
        const response=await (await caches.open('frontbase-offline-public-v1')).match('/inquiry/');
        return response?.text();
    });
    assert.match(cached,/data-offline-inquiry/);
    assert.doesNotMatch(cached,/_ticket|online-only|Draft survives|first_name|consent|type="submit"/);
    await page.close();
    await ctx.setOffline(true);
    const reopened=await ctx.newPage();
    const offline=await reopened.goto(origin+'/inquiry/');
    assert.ok(offline.fromServiceWorker());
    const field='#contact [name="message"]';
    assert.equal(await reopened.inputValue(field),'');
    await act('restore',/Draft restored/,reopened);
    assert.equal(await reopened.inputValue(field),'Draft survives closing this tab');
    await reopened.fill(field,'Edited without a connection');
    await act('save',/Sync pending.*Reopen this page offline/,reopened);
    assert.equal(await reopened.locator('[name="_ticket"],button[type=submit]').count(),0);
    // The visitor store is independent of the public assets. Saving still
    // works after an asset is evicted, but must no longer promise reopening.
    assert.equal(await reopened.evaluate(async()=> (await caches.open('frontbase-offline-public-v1'))
        .delete('/static/react/hydrate.js?v=1')),true);
    await act('save',/Sync pending.*Keep this tab open/,reopened);
    await ctx.setOffline(false);
    await reopened.reload();
    await act('restore',/Draft restored/,reopened);
    assert.equal(await reopened.inputValue(field),'Edited without a connection');
    assert.equal(await reopened.inputValue('[name="_ticket"]'),'online-only');
    assert.equal(inquiryPosts,0);
    console.log('PASS ticket-free offline editor, new tab restore, offline edit and online recovery');
    await reopened.evaluate(()=>localStorage.setItem('fb.offline.v1.visitorSession','other'));
    await act('save',/Draft unavailable/,reopened);
    console.log('PASS native draft buttons, selected field sync, fresh ticket, deletion and identity change');
    assert.equal(await reopened.evaluate(async()=>!!await (await caches.open('frontbase-offline-public-v1')).match('/inquiry/')),true);
    revoked=true;
    assert.equal((await reopened.reload()).status(),403);
    assert.equal(await reopened.evaluate(async()=>!!await (await caches.open('frontbase-offline-public-v1')).match('/inquiry/')),false);
    console.log('PASS online denial removes the cached editor');
    await reopened.close();

    const hosted=await browser.newPage();
    await hosted.goto(origin+prefix+'visitor.html#profile='+id);
    const saving=hosted.locator('#save-history');
    await hosted.getByText('Hosted test',{exact:true}).waitFor();
    assert(await saving.isChecked());
    assert.match(await hosted.locator('#offline').textContent(),/Clearing site data removes unsynced changes/);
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
    await hosted.close();
    await ctx.close();
    if (lowMemory) {
        await browser.close();
        browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args});
    }
    // Real app sessions with only the upstream identity provider simulated.
    const cipher=await createSecretCipher(secret);
    const now=new Date().toISOString();
    await new KeyValueStore(db,'_root').setJson('project',{usersConfig:{enabled:true,authDataSourceId:'provider'}},now);
    await new Phase2Store(db,'_root',cipher).upsertEdgeResource({
        id:'provider',kind:'provider',provider:'supabase',name:'Offline test',
        config:JSON.stringify({api_url:'https://id.test',anon_key:'sb_publishable_PUBLIC'}),
    },now);
    const sessions=new AppUserSessions(db,'_root',cipher);
    async function device(user,engine=browser) {
        const token=crypto.randomUUID();
        accounts.set('Bearer '+token,user);
        const mobile=process.argv.includes('--mobile');
        const client=await engine.newContext(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{});
        const tab=await client.newPage();
        await tab.goto(origin+'/course');
        const ok=await tab.evaluate(async bearer=>{
            const response=await fetch('/api/app-users/session/',{method:'POST',headers:{Authorization:'Bearer '+bearer}});
            return response.status===200 && (await response.json()).authenticated===true;
        },token);
        assert(ok,'Frontbase app sign-in failed');
        const cookie=(await client.cookies()).find(c=>c.name==='__Host-fb-app-session');
        assert(cookie?.secure && cookie.httpOnly && cookie.sameSite==='Lax');
        const handle=cookie.value;
        await tab.evaluate(async id=>{
            const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
            window.lessons=await sdk.openOfflineCollection(id,'progress');
            await window.lessons.sync();
        },id);
        return {client,tab,handle};
    }
    const user=crypto.randomUUID();
    const a=await device(user);
    await a.tab.evaluate(async()=>{
        await window.lessons.put('chapter',{status:'started'});
        await window.lessons.sync();
    });
    if(process.argv.includes('--independent')){
        peerBrowser=await chromium.launch({executablePath:process.env.PEER_CHROME_EXE||process.env.CHROME_EXE,args});
        console.log('Independent browser processes',browser.version(),peerBrowser.version());
    }
    const b=await device(user,peerBrowser);
    assert.deepEqual(await b.tab.evaluate(()=>window.lessons.get('chapter')),{status:'started'});
    await b.client.setOffline(true);
    await b.tab.evaluate(()=>window.lessons.put('chapter',{status:'offline edit'}));
    await a.tab.evaluate(async()=>{
        await window.lessons.put('chapter',{status:'other edit'});
        await window.lessons.sync();
    });
    await b.client.setOffline(false);
    const pending=await b.tab.evaluate(async()=>{
        await window.lessons.sync();
        return window.lessons.conflicts();
    });
    assert.equal(pending.length,1);
    assert.deepEqual(pending[0].local,{status:'offline edit'});
    await b.tab.evaluate(async op=>{
        await window.lessons.resolve(op,'keep-local');
        await window.lessons.sync();
    },pending[0].op);
    await a.tab.evaluate(()=>window.lessons.sync());
    assert.deepEqual(await a.tab.evaluate(()=>window.lessons.get('chapter')),{status:'offline edit'});
    // The same two signed-in devices now edit an inquiry concurrently.
    const message = '#contact [name="message"]';
    await mount('device-a',a.tab);
    await mount('device-b',b.tab);
    await a.tab.fill(message,'Shared starting point');
    await act('save',/saved and synced/,a.tab);
    await act('restore',/Draft restored/,b.tab);
    assert.equal(await b.tab.inputValue(message),'Shared starting point');
    for (const choice of ['keep-local','keep-server']) {
        await b.client.setOffline(true);
        await b.tab.fill(message,'B '+choice);
        await act('save',/Sync pending/,b.tab);
        await a.tab.fill(message,'A '+choice);
        await act('save',/saved and synced/,a.tab);
        await b.client.setOffline(false);
        await act('restore',/Another device/,b.tab);
        assert.equal(await b.tab.inputValue(message),'B '+choice);
        await act(choice,/Choice saved/,b.tab);
        for (const tab of [a.tab,b.tab]) {
            await tab.fill(message,'');
            await act('restore',/Draft restored/,tab);
            assert.equal(await tab.inputValue(message),(choice==='keep-local'?'B ':'A ')+choice);
        }
    }
    assert.equal(await b.tab.inputValue('#contact [name="_ticket"]'),'device-b');
    console.log('PASS signed-in native form conflicts on two devices, both resolution choices');
    const chatUrl=origin+prefix+'visitor.html#profile='+id;
    await a.tab.goto(chatUrl);
    await a.tab.locator('#prompt').fill('Signed-in question');
    await a.tab.getByRole('button',{name:'Send',exact:true}).click();
    await a.tab.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('Conversation saved'));
    await a.tab.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        await (await sdk.openOfflineCollection(id,'progress')).sync();
    },id);
    await b.tab.goto(chatUrl);
    await b.tab.locator('section').getByText('Signed-in question',{exact:true}).waitFor();
    await b.tab.locator('section').getByText('Hello from the server',{exact:true}).waitFor();
    // Model weights are unnecessary for the browser memory editor. Switch the test
    // profile in place so the same two signed-in devices exercise both runtimes.
    visitorRuntime='browser';
    const sync=tab=>tab.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        await (await sdk.openOfflineCollection(id,'progress')).sync();
    },id);
    async function saveNote(tab,text) {
        if (!await tab.locator('#offline[open]').count()) await tab.locator('#offline > summary').click();
        await tab.locator('#memory').fill(text);
        await tab.locator('#save-memory').click();
        await tab.locator('#offline-status').filter({hasText:'Note saved'}).waitFor();
        await sync(tab);
    }
    async function checkNote(tab,text) {
        await sync(tab);
        await tab.reload();
        await tab.locator('#offline > summary').click();
        await tab.locator('#memory').waitFor();
        assert.equal(await tab.inputValue('#memory'),text);
    }
    await a.tab.reload();
    await saveNote(a.tab,'Signed-in memory');
    await checkNote(b.tab,'Signed-in memory');
    await b.client.setOffline(true);
    await a.tab.reload();
    await saveNote(a.tab,'');
    assert.equal(await b.tab.inputValue('#memory'),'Signed-in memory');
    await b.client.setOffline(false);
    await sync(b.tab);
    await b.tab.waitForFunction(()=>document.querySelector('#memory').value==='');
    await a.tab.reload();
    await saveNote(a.tab,'Recover this memory');
    // Lose this disposable client after a *local* commit with the server offline.
    // The acknowledged version must survive and the new version must not leak.
    await a.client.setOffline(true);
    await a.tab.evaluate(async id=>{
        const sdk=await import('/frontbase-admin/frontagent/frontagent.js');
        const local=await sdk.openOfflineCollection(id,'progress');
        await local.put('chapter',{status:'pending on lost device'});
        if((await local.get('chapter'))?.status!=='pending on lost device')throw Error('Missing pending edit');
    },id);
    // Closing an incognito context alone cannot show whether all kinds of
    // origin storage were actually removed. Clear only the test origin, while
    // disconnected, and verify on an inert document before reconnecting.
    const inventory=()=>a.tab.evaluate(async()=>({
        databases:(await indexedDB.databases()).length, caches:(await caches.keys()).length, keys:localStorage.length,
    }));
    const before=await inventory();
    assert(before.caches>0 && before.databases>0);
    await a.tab.goto('about:blank');
    const cdp=await a.client.newCDPSession(a.tab);
    try {
        await cdp.send('Storage.clearDataForOrigin',{origin,storageTypes:'all'});
    } finally { await cdp.detach(); }
    await a.tab.route(origin+'/empty',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
    await a.tab.goto(origin+'/empty');
    assert.deepEqual(await inventory(),{databases:0,caches:0,keys:0});
    await a.client.close();
    const recovered=await device(user);
    assert.deepEqual(await recovered.tab.evaluate(()=>window.lessons.get('chapter')),{status:'offline edit'});
    assert(!JSON.stringify(await pull(recovered.tab)).includes('pending on lost device'));
    await recovered.tab.goto(chatUrl);
    await recovered.tab.locator('#offline > summary').click();
    await recovered.tab.locator('#memory').waitFor();
    assert.equal(await recovered.tab.inputValue('#memory'),'Recover this memory');
    visitorRuntime='docker';
    await recovered.tab.reload();
    await recovered.tab.locator('section').getByText('Signed-in question',{exact:true}).waitFor();
    await recovered.tab.locator('#offline > summary').click();
    assert.equal(await recovered.tab.locator('#memory').isVisible(),false);
    await recovered.client.close();
    console.log('PASS signed-in memory deletion after reconnect and chat, note and record recovery on a clean client');
    await sessions.revoke(b.handle);
    const rejected=await b.tab.evaluate(async path=>{
        const change={op:crypto.randomUUID(),kind:'record',key:'progress:revoked',base:0,deleted:false,
            value:{status:'revoked write'}};
        return (await fetch(path,{method:'POST',headers:{'content-type':'application/json'},
            body:JSON.stringify({changes:[change]})})).status;
    },api);
    assert.equal(rejected,401,'a revoked session must not write to the account or a guest scope');
    await assert.rejects(pull(b.tab),/401/);
    await b.client.close();
    await peerBrowser?.close();
    peerBrowser=undefined;
    const unrelated=await device(crypto.randomUUID());
    assert.deepEqual(await unrelated.tab.evaluate(()=>window.lessons.list()),[]);
    assert.deepEqual(await pull(unrelated.tab),[]);
    await unrelated.client.close();
    console.log('PASS authenticated browser peers, offline conflicts, resolution, revocation and account isolation');
    assert.equal(external,0);
    console.log('PASS First-use SDK collections, hosted visitor history, opt-out, re-enable, PGlite offline reopen, idempotent encrypted sync and isolated guest identities.');
} finally {
    clearInterval(guard);
    if (lowMemory) console.log('Minimum observed free MiB',minimumFreeMiB);
    await peerBrowser?.close();
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await db.close?.();
    await dispose();
}
