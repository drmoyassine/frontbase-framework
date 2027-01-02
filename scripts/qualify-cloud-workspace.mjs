// Run after pnpm --dir packages/console build:cloud and the existing
// examples/cf-full Playwright Chromium install. No network or real accounts.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';
const {chromium,webkit}=createRequire(new URL('../examples/cf-full/package.json',import.meta.url))('@playwright/test');
const portable = process.argv[3];
if(portable)assert(['webkit','chromium'].includes(portable));
let cachedOnly=false;
const native=process.argv[2]==='--native-ui-only';
const root=resolve(fileURLToPath(new URL(native?'../examples/cf-full/console-dist/admin/':'../packages/console/dist/',import.meta.url)));
assert(existsSync(resolve(root,'frontagent/frontagent.js')), 'Build the Cloud console first');
const entries=['Homepage','How to play','News'].map((name,i)=>({
    id:'page'+i,pageId:'page'+i,kind:'page',name,path:['/','/play','/news'][i],
    publicationStatus:i?'draft':'published',developmentOnly:false,source:'saved',
}));
const pages=entries.map(e=>({id:e.id,name:e.name,slug:e.path,deletedAt:null,
    components:[],content:[],is_published:e.id==='page0',is_homepage:e.id==='page0',layout:{}}));
const tenant={id:'t1',name:'Design',slug:'design',plan:'free'};
const user={id:'owner',tenant_id:tenant.id,tenant_slug:tenant.slug,role:'owner',email:'fixture@example.invalid'};
const fixtures={
    '/api/auth/me':{user,tenant},
    '/api/projects':{projects:[{id:tenant.id,name:tenant.name,site_origin:'https://copilot.test'}]},
    '/api/project/pages-workspace/':{schemaVersion:1,publication:{generation:1,hash:'test'},entries},
    '/api/project/pages-organization/':{schemaVersion:1,revision:1,folders:[],placements:[]},
    '/api/pages/':pages,
    '/api/database/connections':[], '/api/variables/':[], '/api/edge-engines/':[], '/builder/api/registry':[],
    '/api/project/menus/canvas/':[],
};


import {cloud,owner,call,page as record,project,profile,base,pilot} from '../packages/backend/test/cloud-workspace-agent.mjs';
import {createServer} from 'node:http';
import {createReadStream,readFileSync} from 'node:fs';
import {extname,basename} from 'node:path';
import os from 'node:os';
assert(process.argv[2],'Provide a local directory containing Nano and the two pinned MiniLM assets');
const hostOnly=process.argv[2]==='--host-ui-only';
if(portable){
    const deadline=Date.now()+300000;
    while(os.freemem()<=3.5*2**30 && Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,3000));
}
assert(os.freemem()>((native||hostOnly)?1.75:3.5)*2**30,'Wait for memory before starting Chromium');
Object.assign(user,{id:owner.id,tenant_id:'atlas',tenant_slug:'atlas'});
Object.assign(tenant,{id:'atlas',slug:'atlas'});
fixtures['/api/projects']={projects:[{id:project,name:'Atlas',role:'owner'},{id:'default',name:'Other',role:'owner'}]};
const mime={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.json':'application/json','.woff2':'font/woff2','.svg':'image/svg+xml'};
const media=new Set(['LFM2.5-230M-Q4_K_M.gguf','model_int8.onnx','tokenizer.json']);
const loaded=new Set(),calls=[],errors=[];
const server=createServer((req,res)=>{
    const p=new URL(req.url,origin).pathname;
    const model=p.startsWith('/pinned/')&&media.has(basename(p));
    let f=model?resolve(process.argv[2],basename(p)):resolve(root,p.slice(7));
    if(!model&&(!p.startsWith('/admin/')||!f.startsWith(root+sep)))return res.writeHead(404).end();
    if(!existsSync(f)||!statSync(f).isFile())f=resolve(root,'index.html');
    if(model && cachedOnly)return res.writeHead(503).end();
    if(!portable){
        res.setHeader('Cross-Origin-Opener-Policy','same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    }
    res.setHeader('Content-Type',mime[extname(f)]||'application/octet-stream');
    // Replace only the asset origin in the disposable response. No build output is edited.
    if(extname(f)==='.js')return res.end(readFileSync(f,'utf8').replaceAll('https://huggingface.co/',origin+'/pinned/'));
    if(model)loaded.add(basename(f));
    res.setHeader('Content-Length',statSync(f).size);
    if(req.method==='HEAD')return res.end();
    createReadStream(f).pipe(res);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
const headline='A simple guide to exploring the world of technology';
const headingId='guide-heading';
const originalPage=(await call(owner,'/api/pages/'+record.id+'/',200,{layoutData:{content:[{
    id:headingId,type:'Heading',props:{text:headline,level:'h2'},
}],root:{}}},'PUT')).data;
entries[0].id=entries[0].pageId=record.id;
entries[0].name=originalPage.name;
entries[0].path='/page';
let browser;
try{
    const options={serviceWorkers:'block',viewport:portable?{width:1080,height:810}:{width:1440,height:900}};
    // A private WebKit context may discard Cache Storage entries on navigation.
    // Use an empty disposable browser profile for the installation/reload test.
    if(portable)browser=await (portable==='webkit'?webkit:chromium).launchPersistentContext('',options);
    else browser=await chromium.launch(native?{channel:'chrome',args:['--enable-blink-features=WebMCP']}:{});
    const context=portable?browser:await browser.newContext(options);
    await context.addInitScript(p=>{
        if(location.protocol==='http:')sessionStorage.setItem('frontbase.project',location.hash==='#other'?'default':p);
    },project);
    let delayCatalogue;
    await context.route(/^https?:/,async route=>{
        const r=route.request(),url=new URL(r.url()),p=url.pathname;
        if(url.origin!==origin){errors.push(url.host);return route.abort();}
        if(p.startsWith('/admin/')||p.startsWith('/pinned/'))return route.continue();
        if(p.startsWith(base)||p==='/api/pages/'||p==='/api/pages/'+record.id+'/'){
            if(p===base && delayCatalogue)await delayCatalogue;
            const headers=new Headers(r.headers());
            assert.equal(headers.get('x-project-id'),r.frame().url().endsWith('#other')?'default':project);
            headers.set('cookie',owner.cookie);headers.set('origin','https://example.test');
            const result=await cloud.fetch(new Request('https://example.test'+p+url.search,{
                method:r.method(),headers,body:r.postData()??undefined,
            }));
            calls.push(r.method()+' '+p+' '+result.status);
            return route.fulfill({status:result.status,contentType:result.headers.get('content-type')||'application/json',body:await result.text()});
        }
        if((p.startsWith('/api/edge-')&&p!=='/api/edge-engines/')||p==='/api/agent/chat')errors.push(p);
        return route.fulfill({json:fixtures[p]??{}});
    });
    const page=await context.newPage();
    page.on('console',m=>{
        if(m.type()==='error' && m.text().includes('[SSEChat Error]') && !m.text().includes('(403)'))errors.push('Unexpected streamed error');
    });
    page.setDefaultTimeout(9500);
    page.on('pageerror',e=>errors.push(e.message.slice(0,120)));
    const button=name=>page.getByRole('button',{name,exact:true});
    const panel=page.locator('.copilot-panel'),log=panel.getByRole('log');
    try{
        const send=async(text,first=false)=>{
            const count=await log.getByText(text,{exact:true}).count();
            await page.getByLabel('Message Copilot').fill(text);
            await button('Send message').click();
            if(first)await button('Enable and send').click();
            await log.getByText(text,{exact:true}).nth(count).waitFor();
            await page.waitForFunction(()=>document.querySelector('.copilot-panel [role="log"]')?.getAttribute('aria-busy')==='false',null,{timeout:portable?240000:90000});
            console.log((await log.innerText()).slice(-300));
        };
        if(portable){
            for(const word of ['TULIP','ROSE']){
                await page.goto(origin+'/admin/pages');
                assert.equal(await page.evaluate(()=>crossOriginIsolated),false);
                await button('Toggle Agent Chat').waitFor();
                if(!await page.getByLabel('Message Copilot').isVisible())await button('Toggle Agent Chat').click();
                await page.getByLabel('Message Copilot').fill('Hello');
                await page.waitForFunction(()=>document.querySelector('.copilot-panel button[aria-label="Send message"]')?.disabled===false);
                await send('Reply with just the word '+word+'.',true);
                assert.match((await log.innerText()).split('word '+word+'.').at(-1),new RegExp(word,'i'));
                console.log(portable,word,cachedOnly?'cache only':'cold start');
                cachedOnly=true;
            }
            await button('New chat').click();
            await send('why is the frontend site editor here in the workspace');
            const reply=(await log.innerText()).split('here in the workspace').at(-1);
            assert.doesNotMatch(reply,/could not complete|Error:|^\s*(?:TULIP|ROSE)\s*$/i);
            assert(reply.trim().length>0);
            if(reply.includes('output limit')){
                await button('Edit for a shorter reply').click();
                assert.match(await page.getByLabel('Message Copilot').inputValue(),/Answer briefly/);
                console.log('Recovered from output limit');
            }
            assert(!calls.some(x=>x.includes('/chat')));
            assert.deepEqual(errors,[]);
            console.log('PASS single-thread local inference',portable,[...loaded]);
        }else{
        if(native){
            const {connectScreenInspector}=await import('../packages/agent/dist/control-plane/index.js');
            await page.goto(origin+'/admin/ai-agents?view=workspace');
            await page.getByRole('group',{name:'Editor tabs'}).getByRole('button',{name:'Capabilities'}).click();
            await page.locator('summary').filter({hasText:'Live context'}).first().click();
            await page.getByLabel('Current screen name').check();
            const share=async()=>{
                await button('Share with WebMCP').click();
                await button('Stop browser checks').waitFor();
                await page.getByText('Shared with browser agents and Test.').waitFor();
            };
            await share();
            let session=await page.evaluateHandle(connectScreenInspector,page.url());
            assert.equal((await session.evaluate(s=>s.check())).screen,'ai-agents');
            const denied=assert.rejects(session.evaluate(s=>s.requestTools()),/Browser check unavailable/);
            await button('Decline').click();
            await denied;
            await assert.rejects(session.evaluate(s=>s.check()),/Browser check unavailable/);
            await session.dispose();
            session=await page.evaluateHandle(connectScreenInspector,page.url());
            const approved=session.evaluate(s=>s.requestTools());
            await button('Open once').click();
            assert.deepEqual(await approved,{toolsOpen:true});
            await button('Stop browser checks').click();
            await share();
            await assert.rejects(session.evaluate(s=>s.check()),/Browser check unavailable/);
            await session.dispose();
            await button('Stop browser checks').click();
            assert(!calls.some(c=>c.startsWith('PUT')||c.startsWith('POST')));
            console.log('PASS native Cloud editor read, refusal, approval, stale handle and no draft changes.');
        }
        if(!hostOnly&&!native){
            await page.goto(origin+'/admin/ai-agents?view=workspace');
            const tabs=page.getByRole('group',{name:'Editor tabs'});
            for(const name of ['Prompt','Capabilities','Knowledge','Memory','Loop','Channels','Settings']){
                const tab=tabs.getByRole('button',{name,exact:true});
                await tab.click();
                assert.equal(await tab.getAttribute('aria-pressed'),'true');
            }
            const name=page.getByLabel('Profile name',{exact:true});
            await name.fill('Private version');
            await button('Save draft').click();
            await page.getByText('Draft saved.',{exact:true}).waitFor();
            await page.reload();
            await tabs.getByRole('button',{name:'Settings',exact:true}).click();
            assert.equal(await name.inputValue(),'Private version');
            assert.equal((await call(owner,profile)).profile.name,'Atlas guide');
            const other=await context.newPage();
            await other.goto(origin+'/admin/ai-agents?view=workspace#other');
            await other.getByRole('group',{name:'Editor tabs'}).getByRole('button',{name:'Settings',exact:true}).click();
            assert.equal(await other.getByLabel('Profile name',{exact:true}).inputValue(),'Workspace Agent');
            assert.equal(await name.inputValue(),'Private version');
            await other.close();
            console.log('Seven Studio tabs, draft reopen and two active projects passed.');
            await button('Test').click();
            await page.getByLabel('Test message').fill('Bar chart: Mon|12; Tue|24; Wed|18');
            await button('Send message').click();
            await page.getByRole('list',{name:'Bar chart'}).waitFor();
            console.log('Shared OpenUI chart passed in Studio Test.');
            let unblock;
            delayCatalogue=new Promise(resolve=>{unblock=resolve});
            await page.goto(origin+'/admin/builder/'+record.id+'?element='+headingId);
            await button('Toggle Agent Chat').click();
            const firstInput=page.getByLabel('Message Copilot');
            try{
                await firstInput.fill('What is the code word?');
                await panel.getByText('Loading workspace models…',{exact:true}).waitFor();
                assert(await button('Send message').isDisabled());
                await firstInput.press('Enter');
                assert.equal(await firstInput.inputValue(),'What is the code word?');
                assert(!await panel.getByText(/Agent is unavailable/).count());
            }finally{unblock();delayCatalogue=null}
            await page.waitForFunction(()=>document.querySelector('.copilot-panel button[aria-label="Send message"]')?.disabled===false);
            assert.equal(await firstInput.inputValue(),'What is the code word?');
            console.log('Delayed catalogue retained the first message without a premature error.');
            const isolated=await page.evaluate(()=>crossOriginIsolated&&navigator.hardwareConcurrency);
            assert(isolated>=6);
            await send('What is the code word?',true);
            assert.match(await log.innerText(),/tulip/i);
            assert.doesNotMatch(await log.innerText(),/encoder unavailable/i);
            assert(loaded.has('LFM2.5-230M-Q4_K_M.gguf'));
            await send('Read the title of page with ID '+record.id);
            assert.match(await log.innerText(),/orchid/i);
            assert.doesNotMatch(await log.innerText(),/cedar/i);
            assert(calls.some(x=>x.includes('/tool 200')));
            assert(calls.some(x=>x.includes('/verify 200')));
            assert(!calls.some(x=>x.includes('/chat')));
            assert(page.url().includes('/builder/'+record.id));
            await button('Suggest shorter headings').click();
            await page.waitForFunction(()=>document.querySelector('textarea[aria-label="Message Copilot"]').value.length>0);
            const prompt=await page.getByLabel('Message Copilot').inputValue();
            assert(prompt.includes(headline));
            await send(prompt);
            const coach=panel.getByRole('region',{name:'Heading coach'});
            const preview=coach.getByLabel('Draft preview');
            await preview.fill('Explore technology');
            const writes=()=>calls.filter(c=>c.startsWith('PUT /api/pages/'));
            await button('Discard').click();
            assert.equal(writes().length,0);
            const ask=async()=>{
                await button('Suggest shorter headings').click();
                await page.waitForFunction(()=>document.querySelector('textarea[aria-label="Message Copilot"]').value.length>0);
                await send(prompt);
                await preview.fill('Explore technology');
            };
            await ask();
            await button('Apply to draft').click();
            await button('Undo heading edit').waitFor();
            const stored=async()=>(await call(owner,'/api/pages/'+record.id+'/')).data.layoutData.content[0].props.text;
            assert.equal(await stored(),'Explore technology');
            await button('Undo heading edit').click();
            await coach.getByText('Original heading restored in draft.').waitFor();
            assert.equal(await stored(),headline);
            await ask();
            await call(owner,'/api/pages/'+record.id+'/',200,{layoutData:{content:[{
                id:headingId,type:'Heading',props:{text:'A second editor saved this'},
            }],root:{}}},'PUT');
            await button('Apply to draft').click();
            await coach.getByText(/access changed/).waitFor();
            assert.equal(await stored(),'A second editor saved this');
            assert.equal(writes().length,2);
            assert(!calls.some(c=>c.includes('publish')));
            console.log('Heading review, discard, verified save, undo and competing save passed.');
            const before=calls.filter(c=>c.includes('/tool 200')).length;
            const past=await log.innerText();
            pilot.generation='';
            await send('Read the title of page with ID '+record.id);
            assert.doesNotMatch((await log.innerText()).slice(past.length),/orchid|cedar/i);
            assert.equal(calls.filter(c=>c.includes('/tool 200')).length,before);
            assert.deepEqual(errors,[]);
            console.log('Cloud Builder local inference passed', [...loaded],calls);
        }
        pilot.generation='v3';
        const model='fixture-server';
        let sent=0;
        const target={kind:'remote',id:'assigned-workers',model,binding:{async run(id,input){
            assert.equal(id,model);
            assert(JSON.stringify(input.messages).includes('TULIP'));
            sent++;
            return new Response('data: {"response":"REMOTE-RESULT","finish_reason":"stop"}\n\ndata: [DONE]\n\n').body;
        }}};
        pilot.targets=[target];
        await call(owner,base+'/selection',204,{source:target.id,model},'PUT');
        await page.goto(origin+'/admin/pages');
        await button('Toggle Agent Chat').click();
        await panel.getByText('Remote · fixture-server',{exact:true}).first().waitFor();
        page.once('dialog',d=>{assert(d.message().includes('fixture-server'));return d.dismiss()});
        await send('Check the remote destination');
        assert.equal(sent,0);
        assert(!calls.some(x=>x.includes('/chat')));
        page.once('dialog',d=>d.accept());
        await send('Try again with consent');
        assert.equal(sent,1);
        assert.match(await log.innerText(),/REMOTE-RESULT/);
        assert.deepEqual(errors,[]);
        console.log('Assigned remote UI, refusal and per-turn approval passed with a controlled binding.');
        }
    }catch(e){console.error(page.url(),(await page.locator('body').innerText()).slice(-1080),calls,errors,[...loaded]);throw e;}
}finally{await browser?.close();server.close();server.closeAllConnections();}
