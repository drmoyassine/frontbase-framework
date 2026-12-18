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

const { chromium, request } = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const model = browserModels.find(m=>m.id===process.argv[3]);
assert(model && process.argv[2], 'Supply media directory and nano, mini, vision or qwen');
const visitor=process.argv.includes('--visitor');
const free = () => Math.floor(freemem()/1048576);
const reserve = model.id==='qwen'?4190:model.id==='vision'?3900:3650;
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
const server=spawn(process.execPath,['dist/node.mjs'],{cwd:resolve('examples/cf-full'),windowsHide:true,env:{
    SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,NODE_ENV:'production',
    PORT:String(port),HOST:'127.0.0.1',ADMIN_EMAIL:email,ADMIN_PASSWORD:password,ADMIN_ROLE:visitor?'master_admin':'owner',
    SESSION_SECRET:randomUUID(),APP_DB_URL:'file:'+join(dir,'test.db').replaceAll('\\','/'),
    [visitor?'FRONTBASE_VISITOR_MODELS_DIR':'FRONTBASE_OFFLINE_MODELS_DIR']:publicDir,
},stdio:['ignore','ignore','pipe']});
server.stderr.on('data',data=>{if(/error|failed/i.test(String(data))) console.log('host warning', String(data).replaceAll(password,'***').slice(0,160))});
const stop=async()=>{
    if(server.exitCode===null && server.signalCode===null) {
        const done=once(server,'exit'); server.kill(); await done;
    }
};
process.on('exit',()=>server.kill());
const timer=setInterval(()=>{
    floor=Math.min(floor,free());
    if(!pressure && floor<2230){pressure=true; console.error('RAM stop'); void context?.close();server.kill()}
},250);
const btn=name=>page.getByRole('button',{name,exact:true}).first();
const see=(text,timeout=45000)=>page.getByText(text,{exact:true}).first().waitFor({timeout});
const visit=path=>page.goto(admin+path,{waitUntil:'domcontentloaded'});
async function open(offline){
    assert(!pressure);
    context=await chromium.launchPersistentContext(join(dir,'browser'),{executablePath:process.env.CHROME_EXE,headless:true,
        offline,args:['--disable-gpu','--disable-extensions','--disable-background-networking','--disable-back-forward-cache',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1']});
    context.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin) outside++});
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
    page=context.pages()[0]??await context.newPage();
    page.setDefaultTimeout(22000);
    page.on('pageerror',e=>console.error('page error',e.message.slice(0,120)));
}
async function visitorInstall(client,cookie){
    const created=await client.post(origin+'/api/edge-engines/local-edge/agent-profiles',{
        headers:{origin,cookie}, data:{name:'Offline visitor',slug:'offline-visitor',
            visitor_runtime:'browser',visitor_model:model.id,visitor_clock:true,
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
    assert(profile.localMedia && profile.clock && profile.browserModel===model.id,JSON.stringify(profile));
    const expected=[model,miniLMAssets.encoder,miniLMAssets.tokenizer].map(item=>visitorMediaPath(id,item));
    if(repair){
        // Never edit the operator's media. Simulate an incomplete transfer and
        // an equal-size corrupted tokenizer in the disposable test directory.
        assert.equal((await context.request.head(origin+expected[0])).status(),503);
        for(const asset of [model,miniLMAssets.encoder])await copyFile(join(media,file(asset)),join(publicDir,file(asset)));
        await writeFile(join(publicDir,file(miniLMAssets.tokenizer)),Buffer.alloc(miniLMAssets.tokenizer.bytes));
    }
    const range=await context.request.get(origin+expected[0],{headers:{Range:'bytes=0-3'}});
    assert.equal(range.status(),206);
    assert.equal((await range.body()).toString(),'GGUF');
    console.log('Verified published profile and anonymous GGUF range. Starting clean install.');
    await visit(path);
    await page.waitForFunction(()=>!document.querySelector('#prompt').disabled);
    assert.match(await page.locator('#runtime-help').innerText(),/Files come from this site/);
    async function ask(question){
        await page.locator('#prompt').fill(question);
        await page.locator('form button').first().click();
        await page.waitForFunction(()=>!document.querySelector('#prompt').disabled,null,{timeout:120000});
        return page.locator('section p').last().innerText();
    }
    if(process.argv.includes('--first-send')){
        const greeting=await ask('Hi');
        assert(greeting.trim() && !/\d{1,2}:\d{2}|local_date/.test(greeting),greeting);
        assert.match(await page.locator('#offline-status').textContent(),/Conversation saved/);
        console.log('First message',greeting.slice(0,80));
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
    console.log('Visitor prepared',model.id,'with',assets.size,'site files');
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
    console.log('PASS offline visitor after process restart',model.id,reply.slice(0,115));
}
async function provision(){
    for(let i=0;i<50;i++){
        assert.equal(server.exitCode,null);
        if(await fetch(admin+'/login').then(r=>r.ok,()=>false))break;
        await wait(350);
    }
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
    await save('/profile',{name:'Workspace Agent',systemPrompt:profile.defaultPrompt,tools:['local_date'],skills:[],context:{notes:true,referenceLimit:1}});
    const starter='Private starter';
    assert.equal((await client.post(origin+'/api/pages/',{headers:{origin,cookie},data:{name:starter,title:starter,slug:'qa-starter',isPublic:false}})).status(),201);
    console.log(model.id,'authenticated, valid range and invalid range passed');
    await visit('/settings?tab=frontagent');
    await page.getByRole('group',{name:'Editor tabs'}).getByText('Settings').click();
    const panel=page.locator('summary').filter({hasText:'Offline access'}).first();
    await panel.waitFor();
    if(!await page.getByPlaceholder('At least 10 characters').isVisible())await panel.click();
    await see(/Clearing site data before sync/);
    await see(/Saving locally and syncing/,120000);
    await page.getByPlaceholder('At least 10 characters').fill(passphrase);
    await btn('Enable offline reopening').click();
    await see(/Offline passphrase saved/);
    await btn('Download model').click();
    await see(/Model and MiniLM ready in this browser/,120000);
    if(model.id==='vision'){
        await page.getByRole('button',{name:/Download image support/}).click();
        await see(/Image support ready/,120000);
        assert(assets.has(model.projectorPath));
    }
    for(const path of [model.path,miniLMAssets.encoder.path,miniLMAssets.tokenizer.path])assert(assets.has(path),path);
    await see(/Ready for offline reopening/,120000);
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
        const png=await page.evaluate(color=>{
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
    const reply=await page.locator('.justify-start .whitespace-pre-wrap').last().innerText();
    console.log(prompt,reply.slice(0,150),Date.now()-start,'ms');
    if(image)console.log('expected color',image,await page.locator('output').last().textContent({timeout:700}).catch(()=>'?'));
    if(!image)assert.match(reply,expected);
    if(prompt.includes('date and time'))assert.match(reply,/\d{1,2}:\d{2}/);
    assert.doesNotMatch(reply,/Oslo/i);
    return reply;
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
try{
    await provision();
    if(!visitor)await workspaceChecks();
} catch(e) {
    if(page && !page.isClosed())console.error((await page.locator('body').innerText({timeout:3000}).catch(()=>'' )).replaceAll(passphrase,'***').slice(-800));
    throw e;
} finally {
    clearInterval(timer);
    await context?.close();await stop();
    await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:750});
    console.log({floor,outside,network,cached});
}
