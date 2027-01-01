// Local-only acceptance test. Uses a fresh SQLite database and a new Chrome profile.
// Run after the build with a verified model-media directory and one model ID.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { freemem, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { browserModels, miniLMAssets, visitorMediaPath } from '../packages/agent/dist/browser-models.js';
import {memoryFloor, browserReserve} from './research/frontagent-runtimes/memory-floor.mjs';

const { chromium, request } = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const model = browserModels.find(m=>m.id===process.argv[3]);
assert(model && process.argv[2], 'Supply media directory and nano, mini, vision or qwen');
const visitor=process.argv.includes('--visitor');
const metric=process.argv.includes('--metric');
const screen=process.argv.includes('--screen');
const hybrid=process.argv.includes('--hybrid');
let destination;
if(hybrid)assert(model.id==='nano'&&!screen&&!visitor&&!metric);
if(screen)assert(!visitor && !metric && (model.id==='nano'||model.id==='vision'));
if(metric)assert(!visitor && !process.argv.includes('--builder-sync'));
if(process.argv.includes('--first-send'))assert(visitor);
// A separate, explicit online smoke. All other runs still block external traffic.
const hub=process.argv.includes('--hub');
if(hub)assert(visitor && !process.argv.includes('--repair') && !process.argv.includes('--builder-sync'));
const pins=new Set([model,miniLMAssets.encoder,miniLMAssets.tokenizer].map(m=>m.upstreamUrl));
// During the explicit online install wllama also checks the exact pinned
// decoder's Git LFS pointer for a cached file identifier (getHFFileSHA256).
const pointer=model.upstreamUrl.replace('/resolve/','/raw/');
let metadataRequests=0;
const free = () => Math.floor(freemem()/1048576);
// The start reserve covers Chrome and the model; the stop threshold is the free-memory floor.
const reserve = browserReserve(model.id==='qwen'?4190:model.id==='vision'?3900:3650);
for(let i=0;i<36 && free()<reserve;i++) await wait(2500);
assert(free()>=reserve,'Insufficient free RAM');
const socket = createServer().listen(0,'127.0.0.1');
await once(socket,'listening');
const port = socket.address().port;
await new Promise(done=>socket.close(done));
const origin = 'http://127.0.0.1:'+port, admin=origin+'/frontbase-admin', api=origin+'/api/edge-workspace-models';
const dir = await mkdtemp(join(tmpdir(),'fb-offline-test-'));
const media=resolve(process.argv[2]);
const repair=visitor && process.argv.includes('--repair');
const publicDir=repair ? join(dir,'public') : media;
const file=item=>basename(new URL(item.upstreamUrl).pathname);
if(repair)await mkdir(publicDir);
const email='operator@example.test', password=randomUUID()+'Aa1!', passphrase=randomUUID();
let context, page, floor=free(), pressure=false, outside=0, network=0, cached=0;
const assets=new Set();
const secret=randomUUID();
function startHost(){
    const options=hybrid?['--import','../../scripts/research/frontagent-runtimes/hybrid-provider.mjs']:[];
    const child=spawn(process.execPath,[...options,'dist/node.mjs'],{cwd:resolve('examples/cf-full'),windowsHide:true,env:{
        SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,NODE_ENV:'production',
        ...(hybrid && {FRONTBASE_TEST_HYBRID:'isolated'}),PORT:String(port),HOST:'127.0.0.1',ADMIN_EMAIL:email,ADMIN_PASSWORD:password,ADMIN_ROLE:visitor?'master_admin':'owner',
        SESSION_SECRET:secret,APP_DB_URL:'file:'+join(dir,'test.db').replaceAll('\\','/'),
        [visitor?'FRONTBASE_VISITOR_MODELS_DIR':'FRONTBASE_OFFLINE_MODELS_DIR']:hub?undefined:publicDir,
    },stdio:['ignore','ignore','pipe']});
    child.stderr.on('data',data=>{if(/error|failed/i.test(String(data))) console.log('host warning', String(data).replaceAll(password,'***').slice(0,160))});
    return child;
}
let server=startHost();
const stop=async()=>{
    if(server.exitCode===null && server.signalCode===null) {
        const done=once(server,'exit'); server.kill(); await done;
    }
};
process.on('exit',()=>server.kill());
const timer=setInterval(()=>{
    floor=Math.min(floor,free());
    if(!pressure && floor<memoryFloor(2230)){pressure=true; console.error('RAM stop'); void context?.close();server.kill()}
},250);
const btn=name=>page.getByRole('button',{name,exact:true}).first();
const see=(text,timeout=45000)=>page.getByText(text,{exact:true}).first().waitFor({timeout});
const visit=path=>page.goto(admin+path,{waitUntil:'domcontentloaded'});
async function open(offline){
    assert(!pressure);
    context=await chromium.launchPersistentContext(join(dir,'browser'),{executablePath:process.env.CHROME_EXE,headless:true,
        offline,args:[...(screen&&process.argv.includes('--native-tools')?['--enable-blink-features=WebMCP,WebMCPTesting']:[]),'--disable-gpu','--disable-extensions','--disable-background-networking','--disable-back-forward-cache',
            ...(hub&&!offline?[]:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
                '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1'])]});
    if(hub&&!offline)await context.route('**/*',route=>{
        const r=route.request();
        if(r.url().startsWith(origin+'/')||pins.has(r.url()))return route.continue();
        if(r.url()===pointer && r.method()==='GET')return route.continue();
        return route.abort();
    });
    context.on('request',r=>{
        if(!/^https?:/.test(r.url()) || new URL(r.url()).origin===origin)return;
        if(hub&&!offline){
            while(r.redirectedFrom())r=r.redirectedFrom();
            if(r.url()===pointer && r.method()==='GET'){
                metadataRequests++;
                return;
            }
            if(pins.has(r.url())){
                if(r.method()==='GET')assets.add(r.url());
                return;
            }
        }
        const url=new URL(r.url());
        console.log('Unexpected external request',offline?'offline':'online',r.method(),url.hostname,
            pins.has(r.url())?'pinned asset':'unrecognized URL',r.resourceType());
        outside++;
    });
    // Routing disables the HTTP cache. Keep the installed service worker and
    // its Cache Storage, but block every request that reaches the network.
    if(offline)await context.route('**/*',route=>route.abort('internetdisconnected'));
    context.on('response',r=>{
        if(!/^https?:/.test(r.url())||!r.ok()) return;
        if(offline){
            if(r.fromServiceWorker())cached++;
            else {
                if(network===0) console.log('Unexpected offline response',new URL(r.url()).pathname);
                network++;
            }
        }
        else if(r.url().startsWith(api+'/weights/') || (visitor && r.url().includes('/media/'))) assets.add(new URL(r.url()).pathname);
    });
    // Create the offline tab after the persistent context applies its network
    // policy. Chromium can create the initial blank tab before that policy.
    page=offline?await context.newPage():context.pages()[0]??await context.newPage();
    if(offline){
        // Network blocking, service worker responses and a stopped origin are
        // checked independently. Also apply Chromium's offline indicator.
        const cdp=await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    }
    page.setDefaultTimeout(22000);
    page.on('pageerror',e=>console.error('page error',e.message.slice(0,120)));
}
async function visitorInstall(client,cookie){
    const created=await client.post(origin+'/api/edge-engines/local-edge/agent-profiles',{
        headers:{origin,cookie}, data:{name:'Offline visitor',slug:'offline-visitor',
            visitor_runtime:'browser',visitor_model:model.id,visitor_clock:true,visitor_views:true,
            visitor_instructions:'Reply briefly in English.'},
    });
    assert.equal(created.status(),201,(await created.text()).slice(0,200));
    const {id}=await created.json();
    const path='/frontagent/visitor.html#profile='+id;
    // Drop the API session. No operator cookies or previous browser profile.
    await client.dispose();
    await open(false);
    assert.equal((await context.cookies()).length,0);
    const profile=await (await context.request.get(origin+'/api/frontagent/visitor/'+id)).json();
    assert(!!profile.localMedia===!hub && profile.clock && profile.views===true && profile.browserModel===model.id,JSON.stringify(profile));
    const expected=[model,miniLMAssets.encoder,miniLMAssets.tokenizer].map(item=>hub?item.upstreamUrl:visitorMediaPath(id,item));
    if(repair){
        // Never edit the operator's media. Simulate an incomplete transfer and
        // an equal-size corrupted tokenizer in the disposable test directory.
        assert.equal((await context.request.head(origin+expected[0])).status(),503);
        for(const asset of [model,miniLMAssets.encoder])await copyFile(join(media,file(asset)),join(publicDir,file(asset)));
        await writeFile(join(publicDir,file(miniLMAssets.tokenizer)),Buffer.alloc(miniLMAssets.tokenizer.bytes));
    }
    if(!hub){
        const range=await context.request.get(origin+expected[0],{headers:{Range:'bytes=0-3'}});
        assert.equal(range.status(),206);
        assert.equal((await range.body()).toString(),'GGUF');
        console.log('Verified published profile and anonymous GGUF range. Starting clean install.');
    }
    await visit(path);
    await page.waitForFunction(()=>!document.querySelector('#prompt').disabled);
    assert.equal(/Files come from this site/.test(await page.locator('#runtime-help').innerText()),!hub);
    async function ask(question){
        await page.locator('#prompt').fill(question);
        await page.locator('form button').first().click();
        await page.waitForFunction(()=>!document.querySelector('#prompt').disabled,null,{timeout:120000});
        return page.locator('section p').last().innerText();
    }
    if(process.argv.includes('--first-send')){
        // Since F6.1 a visitor turn is one direct pass with no model-callable tools
        // (packages/agent/src/control-plane/visitor-turn.ts). The first send streams
        // only the decoder into OPFS; MiniLM is verified only by explicit preparation.
        const greeting=await ask('Hi');
        assert(greeting.trim() && !/\d{1,2}:\d{2}|local_date/.test(greeting),greeting);
        assert.match(await page.locator('#offline-status').textContent(),/Conversation saved/);
        assert.deepEqual(assets,new Set([expected[0]]));
        assert.equal(outside,0);
        console.log('First message',greeting.slice(0,80));
        // Explicit preparation must still verify every published asset before readiness.
        await page.getByText('Offline access',{exact:true}).click();
        await page.locator('#install').click();
        await page.waitForFunction(()=>!document.querySelector('#prompt').disabled,null,{timeout:120000});
        assert.match(await page.locator('#offline-status').textContent(),/Offline model ready/);
    }else{
        await page.getByText('Offline access',{exact:true}).click();
        await page.locator('#install').click();
        await page.waitForFunction(()=>!document.querySelector('#prompt').disabled,null,{timeout:120000});
        if(repair){
            assert.match(await page.locator('#offline-status').textContent(),/Offline setup failed.*503.*retry/);
            assert.equal(outside,0);
            const name=file(miniLMAssets.tokenizer);
            await copyFile(join(media,name),join(publicDir,name));
            console.log('Missing model and corrupt tokenizer failed locally. Retrying.');
            await page.locator('#install').click();
            await page.waitForFunction(()=>!document.querySelector('#prompt').disabled,null,{timeout:120000});
        }
        assert.match(await page.locator('#offline-status').textContent(),/Offline model ready/);
    }
    assert.deepEqual(assets,new Set(expected));
    if(hub)console.log('Online model metadata requests',metadataRequests);
    console.log('Visitor prepared',model.id,'with',assets.size,hub?'pinned Hub files':'site files');
    await context.close();
    await stop();
    // Let the installer and its file buffers exit before loading the 508 MiB
    // decoder in a new process. Keep the live low-memory stop in place.
    if(model.id==='qwen'){
        await wait(3000);
        for(let i=0;i<35 && free()<reserve;i++)await wait(1500);
        assert(free()>=reserve,'Insufficient free memory to reopen Qwen');
    }
    await assert.rejects(fetch(admin+'/login'));
    await open(true);
    await visit(path);
    await page.waitForFunction(()=>!document.querySelector('#disconnect').hidden && !document.querySelector('#prompt').disabled);
    assert(await page.evaluate(()=>!navigator.onLine));
    await page.evaluate(()=>{
        window.clockRead=false;
        new MutationObserver(()=>{
            if(document.body.innerText.includes('Using local_date'))window.clockRead=true;
        }).observe(document.body,{subtree:true,childList:true,characterData:true});
    });
    const reply=await ask('What is the current date and time?');
    assert(await page.evaluate(()=>window.clockRead),'No local clock read');
    assert(reply.includes(String(new Date().getFullYear())) && /\d{1,2}:\d{2}/.test(reply),reply);
    assert.match(await page.locator('#offline-status').textContent(),/Conversation saved/);
    assert(cached>0 && !pressure);
    assert.equal(network,0);
    assert.equal(outside,0);
    await ask('Table: Item|Count; Pencils|37');
    assert.equal(await page.getByRole('cell',{name:'37'}).count(),1);
    await ask('Bar chart: Apples|9;Oranges|5');
    assert.equal(await page.locator('meter').count(),2);
    assert.equal(network,0);
    assert.equal(outside,0);
    console.log('PASS published visitor literal rows offline with no network');
    console.log('PASS offline visitor after process restart',model.id,reply.slice(0,115));
}
async function ready(){
    for(let i=0;i<50;i++){
        assert.equal(server.exitCode,null);
        if(await fetch(admin+'/login').then(r=>r.ok,()=>false))return;
        await wait(350);
    }
    assert.fail('Host not ready');
}
async function provision(){
    await ready();
    if(!visitor)await open(false);
    const client=visitor ? await request.newContext() : context.request, weight=origin+model.path;
    assert.equal((await client.head(weight)).status(),401);
    const response=await client.post(origin+'/api/auth/login',{data:{email,password},headers:{origin}});
    assert.equal(response.status(),200);
    const cookie=response.headers()['set-cookie'].split(';')[0];
    if(visitor)return visitorInstall(client,cookie);
    const header=await client.get(weight,{headers:{cookie,Range:'bytes=0-3'}});
    assert.equal(header.status(),206);
    assert.equal((await header.body()).toString(),'GGUF');
    assert.equal((await client.get(weight,{headers:{cookie,Range:'bytes='+model.bytes+'-'}})).status(),416);
    const save=async(path,data)=>{
        const result=await client.put(api+path,{data,headers:{origin,cookie}});
        if(!result.ok()) throw Error(path+' '+result.status()+' '+(await result.text()).slice(0,170));
    };
    await save('/selection',{source:'browser-cpu-wasm',model:model.model,
        local:{runtime:'wllama',context:4096,thinking:false,inventory:false,semantic:true}});
    const profile=await (await client.get(api+'/profile?catalogue=1',{headers:{cookie}})).json();
    const revision={name:'Workspace Agent',systemPrompt:profile.defaultPrompt,tools:metric?['pages_list']:['local_date'],skills:[],context:{notes:true,referenceLimit:1},
        ...(metric && {loop:{mode:'smart',views:true,browserThreads:6}}),
        ...(screen && {context:{screen:true,saveChats:false},tools:[],loop:{mode:'smart',browserThreads:6},
            generation:{temperature:0,topP:null,maxOutputTokens:48}})};
    if(hybrid){
        const prepared=await (await import('./research/frontagent-runtimes/hybrid-workspace.mjs')).prepare(client,origin,cookie);
        destination=prepared.pair;
        Object.assign(revision,prepared.settings);
    }
    await save('/profile',revision);
    const starter='Private starter';
    assert.equal((await client.post(origin+'/api/pages/',{headers:{origin,cookie},data:{name:starter,title:starter,slug:'qa-starter',isPublic:false}})).status(),201);
    console.log(model.id,'authenticated, valid range and invalid range passed');
    if(screen && model.id==='nano')return;
    await visit('/settings?tab=frontagent');
    await page.getByRole('group',{name:'Editor tabs'}).getByText('Settings').click();
    const panel=page.locator('summary').filter({hasText:'Offline access'}).first();
    await panel.waitFor();
    if(!await page.getByPlaceholder('At least 10 characters').isVisible())await panel.click();
    await see(/Clearing site data before sync/);
    await see(/Saving locally and syncing/,120000);
    // Initial sync can remount the Settings panel after the first click.
    const passphraseInput=page.getByPlaceholder('At least 10 characters');
    if(!await passphraseInput.isVisible())await panel.click();
    await passphraseInput.fill(passphrase);
    await btn('Enable offline reopening').click();
    await see(/Offline passphrase saved/);
    if(process.argv.includes('--builder-sync')){
        await see(/Ready for offline reopening/,120000);
        assert.equal(assets.size,0);
        await context.close();
        await stop();
        return;
    }
    await btn('Download model').click();
    await see(/Model and MiniLM ready in this browser/,120000);
    if(model.id==='vision'){
        await page.getByRole('button',{name:/Download image support/}).click();
        await see(/Image support ready/,120000);
        assert(assets.has(model.projectorPath));
    }
    for(const path of [model.path,miniLMAssets.encoder.path,miniLMAssets.tokenizer.path])assert(assets.has(path),path);
    await see(/Ready for offline reopening/,120000);
    if(screen||hybrid)return;
    if(metric){
        await visit('/pages');
        await btn('Toggle Agent Chat').click();
        await turn('How many pages can I access?',/Accessible pages/);
        await page.getByText('Save view on this device',{exact:true}).click();
        await page.getByLabel('Title',{exact:true}).fill('First count');
        await btn('Save view').click();
        await see('Saved in history.');
        const extra=await client.post(origin+'/api/pages/',{headers:{origin,cookie},
            data:{name:'Another',title:'Another',slug:'qa-another',isPublic:false}});
        assert.equal(extra.status(),201);
        await page.getByText('Saved chats, notes and search',{exact:true}).click();
        await page.getByText('Saved view · First count',{exact:true}).click();
        await btn('Rename view').click();
        await page.getByLabel('View title',{exact:true}).fill('Page inventory');
        await btn('Save title').click();
        await inventory().getByText('2',{exact:true}).waitFor();
        console.log('PASS saved host metric, edited label and authorized refresh after page creation');
        await context.setOffline(true);
        await see('Workspace total unavailable offline. Reconnect to refresh.');
        assert.equal(await inventory().getByText('2',{exact:true}).count(),0);
        await context.setOffline(false);
        await inventory().getByText('2',{exact:true}).waitFor();
        console.log('PASS live disconnect clears the count and reconnect repeats the read');

        // Delay delivery of one successful real read, never stub its contents.
        await page.evaluate(()=>{
            const original=window.fetch;
            const held=new Promise(resolve=>{window.releaseCount=resolve});
            window.fetch=async function(input,init){
                const response=await original.call(this,input,init);
                if(response.ok && new URL(response.url).pathname.endsWith('/profile/tool')){
                    window.fetch=original;
                    window.haveCount=true;
                    await held;
                }
                return response;
            };
        });
        await btn('Refresh count').click();
        await page.waitForFunction(()=>window.haveCount===true);
        await save('/profile',{...revision,tools:[]});
        const checked=page.waitForResponse(r=>r.url()===api+'/profile/verify');
        await page.evaluate(()=>window.releaseCount());
        assert.equal((await checked).status(),409);
        await inventory().getByText(/unavailable/).waitFor();
        assert.equal(await inventory().getByText('2',{exact:true}).count(),0);
        await save('/profile',revision);
        await btn('Refresh count').click();
        await inventory().getByText('2',{exact:true}).waitFor();
        console.log('PASS revoked in-flight total withheld and retry under restored grant');
        const history=page.getByText('Saved chats, notes and search',{exact:true});
        await history.click();
        await page.setViewportSize({width:390,height:844});
        const table=await turn('Table: Part|Stock;Cable|31;Socket|9',/Cable/);
        const grid=table.getByRole('table');
        await grid.focus();
        assert(await grid.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth));
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        // Save display preferences with the snapshot: a filter, a sort and a subtitle.
        await table.getByLabel('Filter rows').fill('Cab');
        await table.getByRole('button',{name:'Stock',exact:true}).click();
        // Open the save section only when it is closed, so this step does not
        // depend on where the preceding keyboard focus left it.
        const savePanel=table.locator('details').filter({hasText:'Save view on this device'});
        if(!await savePanel.evaluate(el=>el.open))await table.getByText('Save view on this device',{exact:true}).click();
        await table.getByLabel('Title',{exact:true}).fill('Workshop inventory');
        await table.getByLabel('Subtitle (optional)',{exact:true}).fill('Stockroom');
        await table.getByRole('button',{name:'Save view',exact:true}).click();
        await table.getByText('Saved in history.').waitFor();
        const chart=await turn('Bar chart: Copper|18;Nickel|7',/Nickel/);
        assert.deepEqual(await chart.locator('meter').evaluateAll(rows=>rows.map(r=>r.value)),[18,7]);
        await history.click();
        await page.getByLabel('Search in',{exact:true}).selectOption({label:'Saved views'});
        await page.getByLabel('Search this device').fill('Workshop inventory');
        await btn('Search').click();
        const result=page.getByTitle('Open saved view').filter({hasText:'Workshop inventory'});
        await result.focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.activeElement.tagName==='SUMMARY' && document.activeElement.parentElement.open,null,{timeout:5000});
        await page.getByRole('table',{name:'Workshop inventory'}).getByText('Cable').waitFor();
        assert.match(await page.evaluate(()=>document.activeElement.innerText),/Workshop inventory/);
        assert.equal(await workshop().getByLabel('Filter rows').inputValue(),'Cab');
        assert.equal(await workshop().getByText('Stockroom',{exact:true}).count(),1);
        assert.equal(await workshop().getByRole('table',{name:'Workshop inventory'}).getByText('Socket',{exact:true}).count(),0);
        console.log('PASS mobile table and chart, keyboard save, search and reopen');
        await page.setViewportSize({width:1280,height:900});
    }
    console.log('local media',...assets,await page.evaluate(()=>navigator.userAgent));
    await context.close();
    await stop();
}
async function restart(wrong=false){
    assert(server.exitCode!==null || server.signalCode!==null);
    await assert.rejects(fetch(admin+'/login'));
    await open(true);
    await visit('/pages');
    await see('Unlock offline workspace');
    const field=page.locator('[name=passphrase]');
    if(wrong){
        await field.fill(randomUUID());await btn('Unlock').click();await see(/Could not unlock/);
    }
    await field.fill(passphrase);await btn('Unlock').click();
    await see('Offline pages');
    assert(await page.evaluate(()=>!navigator.onLine));
    console.log('offline unlock passed');
}
async function turn(prompt, expected, image=false) {
    if(await btn('New chat').isVisible())await btn('New chat').click();
    if(image){
        const png=Buffer.isBuffer(image)?image.toString('base64'):await page.evaluate(color=>{
            const c=document.createElement('canvas');
            c.width=c.height=160;
            const ctx=c.getContext('2d');
            ctx.fillStyle=color;ctx.fillRect(0,0,160,160);
            return c.toDataURL('image/png').split(',')[1];
        },image);
        await page.locator('button[aria-label="Attach files"]:enabled').waitFor();
        assert.equal(await btn('Attach files').getAttribute('title'),'Attach documents, audio or images');
        assert(await page.getByText(model.label,{exact:true}).isVisible());
        await page.getByLabel('Workspace Agent attachments').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
        await btn('Remove sample.png').waitFor();
    }
    const start=Date.now();
    await page.locator('input[placeholder^="Ask "]').first().fill(prompt);
    await page.locator('button[aria-label="Send message"]:enabled').waitFor();
    if(image)assert(await btn('Remove sample.png').isVisible(),'Attachment lost during discovery');
    await btn('Send message').click();
    await btn('Regenerate reply').waitFor({timeout:125000});
    const bubble=page.locator('.justify-start .whitespace-pre-wrap').last();
    if(metric){
        assert.doesNotMatch(await bubble.innerText(),/root\s*=/);
        if(prompt.startsWith('Table:') || prompt.startsWith('Bar chart:')){
            await bubble.locator('[data-component]').waitFor();
            assert.match(await bubble.innerText(),expected);
            return bubble;
        }
        await bubble.getByText('Accessible pages',{exact:true}).waitFor();
        await bubble.getByText('1',{exact:true}).waitFor();
    }
    const reply=await bubble.innerText();
    console.log(prompt,reply.slice(0,150),Date.now()-start,'ms');
    if(image && !Buffer.isBuffer(image))console.log('expected color',image,await page.locator('output').last().textContent({timeout:700}).catch(()=>'?'));
    if(!image)assert.match(reply,expected);
    if(prompt.includes('date and time'))assert.match(reply,/\d{1,2}:\d{2}/);
    assert.doesNotMatch(reply,/Oslo/i);
    return reply;
}
const inventory=()=>page.locator('details').filter({has:page.locator(':scope > summary',{hasText:'Saved view · Page inventory'})}).last();
const workshop=()=>page.locator('details').filter({has:page.locator(':scope > summary',{hasText:'Saved view · Workshop inventory'})}).last();
async function openInventory(){
    await page.getByText('Saved chats, notes and search',{exact:true}).click();
    await page.getByText('Saved view · Page inventory',{exact:true}).click();
}
async function metricRecovery(){
    await restart();
    await btn('Toggle Agent Chat').click();
    await openInventory();
    await see('Workspace total unavailable offline. Reconnect to refresh.');
    assert.equal(await inventory().getByText('2',{exact:true}).count(),0);
    assert.equal(network,0);
    assert.equal(outside,0);
    await page.getByText('Saved view · Workshop inventory',{exact:true}).click();
    await page.getByRole('table',{name:'Workshop inventory'}).getByText('Cable').waitFor();
    // The filter, sort and subtitle saved with the snapshot survive the cold reopen.
    await workshop().getByText('Stockroom',{exact:true}).waitFor();
    assert.equal(await workshop().getByLabel('Filter rows').inputValue(),'Cab');
    assert.equal(await workshop().getByRole('columnheader',{name:/^Stock/}).getAttribute('aria-sort'),'ascending');
    assert.equal(await workshop().getByRole('row').count(),2);
    assert.equal(await workshop().getByText('Socket',{exact:true}).count(),0);
    assert.equal(await workshop().getByText('1/2 rows',{exact:true}).count(),1);
    assert.equal(network,0);
    assert.equal(outside,0);
    // Opening the table did not refresh or replace the withheld live total.
    await page.getByText('Saved view · Page inventory',{exact:true}).click();
    await see('Workspace total unavailable offline. Reconnect to refresh.');
    assert.equal(await inventory().getByText('2',{exact:true}).count(),0);
    assert.equal(network,0);
    assert.equal(outside,0);
    console.log('PASS cold restart with table snapshot and saved display preferences, no cached total or external requests');
    await context.close();
    // Provision a second identity only in the stopped disposable SQLite fixture.
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(join(dir,'test.db'),{open:true});
    const other='peer@example.test';
    try{
        const created=db.prepare('INSERT INTO users (id,email,password_hash,role,tenant_slug,created_at) SELECT ?,?,password_hash,role,tenant_slug,created_at FROM users WHERE email=?')
            .run(randomUUID(),other,email);
        assert.equal(created.changes,1);
    }finally{db.close()}
    server=startHost();
    await ready();
    await open(false);
    await context.clearCookies();
    await seeOtherAccount(other);
    assert(!pressure && !outside);
}

async function seeOtherAccount(other){
    const client=context.request;
    const auth=await client.post(origin+'/api/auth/login',{data:{email:other,password},headers:{origin}});
    assert.equal(auth.status(),200);
    const cookie=auth.headers()['set-cookie'].split(';')[0];
    const headers={origin,cookie};
    const profile=await (await client.get(api+'/profile?catalogue=1',{headers})).json();
    const selection={source:'browser-cpu-wasm',model:model.model,
        local:{runtime:'wllama',context:4096,thinking:false,inventory:false,semantic:true}};
    const config={name:'Workspace Agent',systemPrompt:profile.defaultPrompt,tools:['pages_list'],skills:[],
        loop:{mode:'smart',views:true,browserThreads:6}};
    for(const [path,data] of [['selection',selection],['profile',config]]){
        assert((await client.put(api+'/'+path,{data,headers})).ok(),path);
    }
    const live=await (await client.get(api+'/profile',{headers})).json();
    assert(live.viewScope && live.routingTag);
    const enrolled=await client.post(origin+'/api/offline/workspace',{headers,data:{changes:[]}});
    assert.equal(enrolled.status(),200);
    assert.equal((await enrolled.json()).scope,live.viewScope);
    let tools=0;
    page.on('request',r=>{if(r.url()===api+'/profile/tool')tools++});
    await visit('/pages');
    await btn('Toggle Agent Chat').click();
    await page.getByText('Saved chats, notes and search',{exact:true}).click();
    await see(/No pending personal changes/);
    assert.equal(await page.getByText('Saved view · Page inventory',{exact:true}).count(),0);
    assert.equal(await page.getByText('Saved view · Workshop inventory',{exact:true}).count(),0);
    assert.equal(tools,0);
    console.log('PASS second signed-in account on same device cannot see or run the saved view');
}
async function workspaceChecks(){
    await restart(true);
    await btn('Toggle Agent Chat').click();
    if(model.id==='vision'){
        const colors=['red','blue','green','red'];
        const replies=[];
        for(const color of colors)replies.push(await turn('Name the color in this picture.',null,color));
        for(const [i,color] of colors.entries())assert.match(replies[i],new RegExp('\\b'+color+'\\b','i'));
    }
    const saved=page.getByText('Saved chats, notes and search',{exact:true});
    await saved.click();
    const notes=['The backup printer is kept in Oslo.','The spare projector is kept in Kyoto.'];
    for(const note of notes){
        await page.getByLabel('Memory note').fill(note);
        await btn('Save note').click();
        await see(note);
    }
    await btn('Close workspace chat').click();
    await btn('New page').click();
    const title='Offline private draft';
    await page.getByLabel('Page name',{exact:true}).fill(title);
    await btn('Create local draft').click();await page.waitForURL(/builder\/local-/);
    const button=()=>page.frameLocator('iframe[title="Frontbase Builder Canvas"]').locator('button').first().waitFor();
    await btn('Add Button').click();await button();await wait(800);
    await btn('Save').click();await wait(1000);await btn('Save').waitFor();
    assert(await btn('Publish').isDisabled());
    await context.close();
    await restart();
    await see(title);
    await btn('Toggle Agent Chat').click();
    await page.getByText('Saved chats, notes and search',{exact:true}).click();
    for(const note of notes)await see(note);
    console.log('automatic recall',await page.getByText(/Browser replies can use matching active notes/).count());
    await page.getByText('Saved chats, notes and search',{exact:true}).click();
    await turn('What is the current date and time?',new RegExp(String(new Date().getFullYear())));
    await turn('Where is the spare projector kept?',/Kyoto/i);
    await turn('/notes Where is the spare projector kept?',/Kyoto/i);
    await turn('/notes What is the alarm code for the north gate?',/could not verify/i);
    await btn('Close workspace chat').click();
    await page.getByRole('link').filter({hasText:title}).click();await page.waitForURL(/builder\/local-/);
    await button();
    assert(cached>0);assert.equal(outside,0);assert.equal(network,0);assert(!pressure);
    console.log('PASS',model.id,{outside,network,floor});
}

async function builderRecovery() {
    const local='Edited before reconnect',remote='Changed by the second client';
    const unreviewed='New local page';
    await restart(true);
    await page.getByRole('link').filter({hasText:'Private starter'}).click();
    await page.waitForURL(/builder\//);
    await page.getByTitle('Page Settings',{exact:true}).click();
    await page.locator('#pageName').fill(local);
    await btn('Save Changes').click();
    await wait(1200);
    await btn('Save').waitFor();
    assert(await btn('Publish').isDisabled());
    await context.close();
    await restart();
    await see(local);
    await btn('New page').click();
    await page.getByLabel('Page name',{exact:true}).fill(unreviewed);
    await btn('Create local draft').click();
    await page.waitForURL(/builder\/local-/);
    await wait(1200);
    await btn('Save').waitFor();
    await context.close();
    await restart();
    await see(local);
    await see(unreviewed);
    await context.close();
    assert(cached>0 && !network && !outside && !pressure);
    console.log('PASS two pending drafts after offline restarts');
    server=startHost();
    await ready();
    const peer=await request.newContext();
    const pages=origin+'/api/pages/';
    let peerCookie;
    async function list(){
        const res=await peer.get(pages,{headers:{cookie:peerCookie}});
        assert.equal(res.status(),200);
        return (await res.json()).data;
    }
    async function login(c){
        const res=await c.post(origin+'/api/auth/login',{data:{email,password},headers:{origin}});
        assert.equal(res.status(),200);
        return res.headers()['set-cookie'].split(';')[0];
    }
    try {
        peerCookie=await login(peer);
        const original=(await list()).find(row=>row.slug==='qa-starter');
        assert(original && original.isPublic===false);
        const update=await peer.put(pages+original.id+'/',{headers:{origin,cookie:peerCookie},data:{title:remote}});
        assert.equal(update.status(),200);
        await open(false);
        await login(context.request);
        let posts=0;
        page.on('request',r=>{if(r.url()===pages && r.method()==='POST')posts++});
        const review=async()=>{
            await visit('/pages');
            await btn('Review offline drafts (2)').click();
            await see('The server draft changed since your last download.');
            return page.locator('section').filter({hasText:'The server draft changed since your last download.'})
                .getByRole('button',{name:'Create server draft'});
        };
        const create=await review();
        assert(!(await list()).some(row=>[local,unreviewed].includes(row.name)));
        await context.clearCookies();
        const denied=await context.request.post(pages,{headers:{origin},data:{name:'Not authorized',slug:'denied'}});
        assert.equal(denied.status(),401);
        // Since f0bc4f6e BuilderDraftSync rechecks the session only under
        // /builder/. On /pages the product raises the wall reactively:
        // resolveDraft() probes /api/auth/me before any page request, the patched
        // window.fetch reports the 401 and forceReauth() locks the tab. Exercise
        // that real path. A background store sync may raise the wall first;
        // either way no copy may leave and no copy may be created.
        const wall=btn('Check session and continue').waitFor();
        await create.click({timeout:5000}).catch(()=>{});
        await wall;
        assert.equal(posts,0);
        assert(!(await list()).some(row=>[local,unreviewed,'Not authorized'].includes(row.name)));
        assert.equal(new URL(page.url()).pathname,'/frontbase-admin/pages');
        await see('Sign in again');
        await login(context.request);
        await btn('Check session and continue').click();
        await btn('Check session and continue').waitFor({state:'hidden'});
        const copy=await review();
        const response=page.waitForResponse(r=>r.url()===pages && r.request().method()==='POST');
        await copy.click();
        assert.equal((await response).status(),201);
        // The open modal makes background actions inaccessible until closed.
        await copy.waitFor({state:'detached'});
        await see('This new page exists only on this device.');
        await page.keyboard.press('Escape');
        await btn('Review offline drafts (1)').waitFor();
        const rows=await list();
        const [created]=rows.filter(row=>row.name===local);
        assert.equal(rows.filter(row=>row.name===local).length,1);
        assert.equal(posts,1);
        assert.equal(created.isPublic,false);
        assert.notEqual(created.id,original.id);
        const prior=rows.find(row=>row.id===original.id);
        assert.equal(prior.title,remote);
        assert.equal(prior.isPublic,false);
        assert(!rows.some(row=>row.name===unreviewed || row.slug==='denied'));
        for(const slug of [prior.slug,created.slug]){
            const anon=await fetch(origin+'/'+slug,{redirect:'manual'});
            assert.equal(anon.status,404);
        }
        assert.equal(outside,0);
        console.log('PASS changed server draft, missing login denied, reviewed private copy only, anonymous 404');
    } finally {await peer.dispose()}
}
try{
    await provision();
    if(!visitor){
        if(hybrid){
            await (await import('./research/frontagent-runtimes/hybrid-workspace.mjs')).exercise({page,context,origin,visit,turn,btn,pair:destination});
        }else if(screen && process.argv.includes('--editor-study')){
            await (await import('./research/frontagent-runtimes/browser-qualification.mjs')).editorStudy({page,visit,btn,origin,model});
        }else if(screen && process.argv.includes('--vision-study')){
            assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
            await (await import('./research/frontagent-runtimes/browser-qualification.mjs')).visionStudy({context,page,visit,turn,model,btn});
        }else if(screen)await (await import('./research/frontagent-runtimes/browser-actions.mjs')).exercise({page,context,visit,btn,origin,turn,model});
        else if(process.argv.includes('--builder-sync'))await builderRecovery();
        else if(metric)await metricRecovery();
        else await workspaceChecks();
    }
} catch(e) {
    if(page && !page.isClosed())console.error((await page.locator('body').innerText({timeout:3000}).catch(()=>'' )).replaceAll(passphrase,'***').slice(-800));
    throw e;
} finally {
    clearInterval(timer);
    await context?.close();await stop();
    await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:750});
    console.log({floor,outside,network,cached});
}
