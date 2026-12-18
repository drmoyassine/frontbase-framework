// Browser smoke for automatic public visits and explicit installation. Uses no real deployment, account, model, or database.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
const {chromium} = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const {buildSync} = createRequire(resolve('packages/console/package.json'))('esbuild');
const bundle = source => buildSync({
    stdin:{contents:source,resolveDir:process.cwd()},format:'esm',write:false,bundle:true,platform:'browser',target:'es2022'
}).outputFiles[0].text;
const sw = bundle("import {attachServiceWorker} from './packages/edge-core/src/sw.ts'; attachServiceWorker(self);");
const prepare = bundle("export * from './packages/frontagent/src/offline/prepare.ts';");
const base = '/frontbase-admin/';
const visitor = base + 'frontagent/';
let revoked = false;
let privateOverlay = false;
let visitorVersion = 'visitor-1';
let workspaceVersion = 'workspace-1';
const reads=[];
let pressure = false;
let bad = false;
let leak = false;
const server = createServer((req,res) => {
    const path=req.url;
    const anonymous=req.headers['x-frontbase-offline'];
    if(anonymous)reads.push(path);
    if(anonymous && (req.headers.cookie || req.headers.authorization || req.headers.referer))leak=true;
    function send(type,body,status=200,headers={}) {
        res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-cache',...headers});
        res.end(body);
    }
    const script=s=>send('text/javascript',s);
    const html=s=>send('text/html',s);
    const files=assets=>send('application/json',JSON.stringify({version:path.startsWith(visitor)?visitorVersion:workspaceVersion,assets}));
    if(path==='/sw.js')return script(sw);
    if(path===base+'assets/prepare.js')return script(pressure?prepare+' '.repeat(2*1024*1024):prepare);
    if(path===base || path===base+'dashboard')return html('<h1>Workspace</h1><script type="module" src="'+base+'assets/prepare.js"></script>');
    if(path===visitor+'visitor.html')return html('<h1>Public agent</h1>');
    if(path===base+'offline-assets.json')return files(bad?['assets/prepare.js','../../api/secret']:['assets/prepare.js']);
    if(path===visitor+'offline-assets.json')return files(['visitor.html','offline-db/vector/vector.tar.gz']);
    if(path===visitor+'offline-db/vector/vector.tar.gz')return send('application/octet-stream','vector extension');
    if(path==='/static/react/hydrate.js?v=1')return script('document.body.dataset.hydrated="yes"');
    if(path==='/auto'||path==='/denied'||path==='/off'||path==='/optout'||path==='/preview?mode=1'||
        path==='/unmarked'||path==='/private-form'||path==='/nostore'){
        if(path==='/auto' && privateOverlay) return html('Login required');
        if(!anonymous){
            const mark=path==='/unmarked'?'':'<meta name="frontbase-offline" content="public-v1">';
            const off=path==='/off'?'<meta name="frontbase-offline" content="off">':'';
            const run='<script type="module">import {prepareVisitedPage} from "'+base+'assets/prepare.js";'+
                'window.saved=prepareVisitedPage().catch(()=>-1)</script>';
            return send('text/html','<!doctype html><head>'+mark+off+'</head><body>Account-only value'+run+'</body>',200,
                {'X-Frontbase-Published-Page':'public','Cache-Control':'no-store'});
        }
        if(path==='/denied')return send('text/html','Denied',403);
        const form=path==='/private-form'?'<input type="password">':'';
        return send('text/html','<!doctype html><body>Public snapshot'+form+
            '<a href="/second" data-frontbase-offline>Unvisited</a>'+
            '<script src="/static/react/hydrate.js?v=1"></script>'+
            '<link rel="alternate" href="/api/private">'+
            '<link rel="alternate" href="https://example.invalid/static/assets/hello.js"></body>',200,
            {'X-Frontbase-Published-Page':'public','X-Frontbase-Offline':'public-v1',
             'Cache-Control':path==='/nostore'?'no-store':'no-cache','Vary':'X-Frontbase-Offline'});
    }
    if(path==='/first'||path==='/second'){
        if(revoked)return send('text/html','Revoked',403);
        if(!anonymous)return html('Online page');
        return send('text/html','<!doctype html><body>'+path+(path==='/first'?'<a href="/second" data-frontbase-offline>Page two</a>':'')+
            '<script src="/static/react/hydrate.js?v=1"></script></body>',200,
            {'X-Frontbase-Published-Page':'public','X-Frontbase-Offline':'public-v1'});
    }
    if(path==='/private')return html('Private form');
    return send('text/plain','No',404);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin = 'http://127.0.0.1:'+server.address().port;
let browser;
try {
    browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-gpu','--disable-sync','--disable-background-networking']});
    // An isolated browser can report no network while its local server is reachable.
    // Start from an empty origin so an active worker cannot mask a failed install.
    const isolated=await browser.newContext();
    try {
        const tab=await isolated.newPage();
        await tab.goto(origin+visitor+'visitor.html');
        await tab.evaluate(async base=>{
            Object.defineProperty(navigator,'onLine',{value:false});
            if(await navigator.serviceWorker.getRegistration('/')) throw Error('Expected a clean origin');
            const {prepareOfflineShell}=await import(base+'assets/prepare.js');
            await prepareOfflineShell({surface:'visitor',assets:[]});
            await navigator.serviceWorker.ready;
        },base);
        await tab.waitForFunction(()=>!!navigator.serviceWorker.controller);
        await isolated.setOffline(true);
        const res=await tab.reload();
        assert(res?.ok() && res.fromServiceWorker(),'Visitor must reopen without the local server');
        assert.equal(await tab.locator('h1').innerText(),'Public agent');
    } finally { await isolated.close(); }
    assert(reads.includes(visitor+'offline-db/vector/vector.tar.gz'));
    reads.length=0;
    const context=await browser.newContext();
    const page=await context.newPage();
    const install = () => page.evaluate(async base=>{
        const {prepareOfflineShell}=await import(base+'assets/prepare.js');
        await prepareOfflineShell({surface:'workspace',assets:[]});
    },base);
    const save = path => page.evaluate(async ([base,path])=>{
        const {preparePublicPage}=await import(base+'assets/prepare.js');
        return preparePublicPage(path);
    },[base,path]);
    const visit = async path => {
        await page.goto(origin+path);
        return page.evaluate(()=>window.saved);
    };
    const ensure = () => page.evaluate(async base=>{
        const {ensureOfflineShell}=await import(base+'assets/prepare.js');
        await Promise.all([1,2,3].map(()=>ensureOfflineShell({surface:'workspace',assets:[]})));
    },base);
    const storedPaths = () => page.evaluate(async ()=>{
        const store=await caches.open('frontbase-offline-public-v1');
        return (await store.keys()).map(key=>key.url.slice(location.origin.length)).sort();
    });
    await context.addCookies([{name:'test',value:'SYNTHETIC',url:origin}]);
    assert.equal(await visit('/auto'),1,'one public visit prepares a snapshot without the SDK or shell');
    assert.deepEqual(reads,['/auto','/static/react/hydrate.js?v=1']);
    assert.deepEqual(await storedPaths(),reads);
    assert.equal(await page.evaluate(()=>caches.has('frontbase-offline-index-v1')),false);
    assert.equal(await visit('/unmarked'),0);
    assert.equal(await visit('/preview?mode=1'),0);
    assert.equal(await visit('/off'),0);
    await page.evaluate(()=>localStorage.setItem('fb.offline.v1.public.disabled','1'));
    assert.equal(await visit('/optout'),0);
    await page.evaluate(()=>localStorage.removeItem('fb.offline.v1.public.disabled'));
    assert.equal(reads.length,2,'ineligible visits must not fetch snapshots');
    for(const path of ['/denied','/private-form','/nostore'])assert.equal(await visit(path),-1);
    assert.deepEqual(await storedPaths(),['/auto','/static/react/hydrate.js?v=1']);
    await context.setOffline(true);
    await page.goto(origin+'/auto');
    assert.match(await page.locator('body').innerText(),/Public snapshot/);
    assert.doesNotMatch(await page.locator('body').innerText(),/Account-only/);
    assert.equal(await page.locator('body').getAttribute('data-hydrated'),'yes');
    await context.setOffline(false);
    privateOverlay=true;
    await page.goto(origin+'/auto');
    assert.equal(await page.locator('body').innerText(),'Login required');
    assert(!(await storedPaths()).includes('/auto'),'a new private 200 response revokes a previously public entry');
    await page.goto(origin+base);
    const shellLoads=()=>reads.filter(path=>path===visitor+'offline-db/vector/vector.tar.gz').length;
    await ensure();
    assert.equal(shellLoads(),1,'concurrent automatic installs share one download');
    await ensure();
    assert.equal(shellLoads(),1,'unchanged shell must not redownload the database');
    visitorVersion='visitor-2';
    await ensure();
    assert.equal(shellLoads(),2,'workspace tracks visitor dependency version');
    workspaceVersion='workspace-2';
    await ensure();
    assert.equal(shellLoads(),3,'new workspace version auto-updates the bundle');
    await page.evaluate(async base=>{
        const pointer=await caches.match(base+'.offline-workspace',{cacheName:'frontbase-offline-index-v1'});
        await (await caches.open(await pointer.text())).delete(base+'assets/prepare.js');
    },base);
    await ensure();
    assert.equal(shellLoads(),4,'an evicted asset forces repair');
    await install();
    assert.equal(shellLoads(),5,'explicit refresh remains available');
    // A hanging asset request must not leave the workspace preparing forever.
    await page.evaluate(async base=>{
        const {prepareOfflineShell}=await import(base+'assets/prepare.js');
        const pointer=async()=>(await caches.match(base+'.offline-workspace',{cacheName:'frontbase-offline-index-v1'})).text();
        const old=await pointer(), original=window.fetch, timeout=AbortSignal.timeout;
        let timedOut=false;
        try {
            AbortSignal.timeout=()=>timeout(150);
            window.fetch=(url,options)=>String(url).endsWith('prepare.js') ?
                new Promise((_,reject)=>{
                    if (!options?.signal) return reject(Error('Missing download deadline'));
                    options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});
                }) : original(url,options);
            await prepareOfflineShell({surface:'workspace',assets:[]});
        } catch(e) { if(e.name!=='TimeoutError')throw e; timedOut=true; }
        finally { window.fetch=original; AbortSignal.timeout=timeout; }
        if(!timedOut || old!==await pointer() || !await caches.match(base+'assets/prepare.js',{cacheName:old}))
            throw Error('Timed out upgrade damaged prior installation');
    },base);
    // Fail the final pointer swap after all assets have been written. A quota
    // interruption must leave both the old version and its cached files intact.
    await page.evaluate(async base=>{
        const {prepareOfflineShell}=await import(base+'assets/prepare.js');
        const pointer=async()=>(await caches.match(base+'.offline-workspace',{cacheName:'frontbase-offline-index-v1'})).text();
        const old=await pointer(), names=(await caches.keys()).sort().join(',');
        const put=Cache.prototype.put;
        let failed=false;
        try {
            Cache.prototype.put=function(key,value){
                if(String(key).endsWith('.offline-workspace'))throw new DOMException('Full','QuotaExceededError');
                return put.call(this,key,value);
            };
            await prepareOfflineShell({surface:'workspace',assets:[]});
        } catch(e){ if(e.name!=='QuotaExceededError')throw e; failed=true; }
        finally { Cache.prototype.put=put; }
        if(!failed || old!==await pointer() || (await caches.keys()).sort().join(',')!==names ||
            !await caches.match(base+'assets/prepare.js',{cacheName:old}))throw Error('Interrupted upgrade lost the last usable shell or left staged files');
    },base);
    // Also exercise Chromium's actual cache quota, with no Cache prototype
    // overrides and no attempt to pressure the host's filesystem.
    const cdp=await context.newCDPSession(page);
    const prior=await page.evaluate(async base=>(await caches.match(base+'.offline-workspace',
        {cacheName:'frontbase-offline-index-v1'})).text(),base);
    try {
        const {usage}=await cdp.send('Storage.getUsageAndQuota',{origin});
        await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:Math.ceil(usage)+64*1024});
        pressure=true;
        workspaceVersion='limited-storage';
        const failure=await install().then(()=>'',error=>error.message);
        assert.match(failure,/QuotaExceeded|quota|space|storage limit/i);
        await page.evaluate(async ([base,prior])=>{
            const current=await caches.match(base+'.offline-workspace',{cacheName:'frontbase-offline-index-v1'});
            if(!current||await current.text()!==prior||!await caches.match(base+'assets/prepare.js',{cacheName:prior}))
                throw Error('Chromium quota pressure lost the prior installation');
        },[base,prior]);
    }finally{
        pressure=false;
        await cdp.send('Storage.overrideQuotaForOrigin',{origin});
        await cdp.detach();
    }
    await install();
    console.log('PASS Chromium enforced quota, prior shell preserved, clean retry');
    await page.goto(origin+'/first');
    await page.evaluate(async base=>{
        const {prepareOfflineShell}=await import(base+'assets/prepare.js');
        await prepareOfflineShell({surface:'visitor',assets:[]});
    },base);
    assert.equal(await save('/first'),2);
    await assert.rejects(save('/private'),/explicitly public/);
    await assert.rejects(save('/api/private'),/public page/);
    bad=true;
    await assert.rejects(install(),/Unknown file/);
    assert.equal(leak,false);
    await context.setOffline(true);
    await page.goto(origin+base+'dashboard');
    await ensure(); // works entirely offline once installed
    assert.equal(await page.locator('h1').innerText(),'Workspace');
    assert.equal(await page.evaluate(path=>fetch(path).then(r=>r.text()),visitor+'offline-db/vector/vector.tar.gz'),'vector extension');
    await page.goto(origin+visitor+'visitor.html');
    assert.equal(await page.locator('h1').innerText(),'Public agent');
    await page.goto(origin+'/second');
    assert.equal(await page.locator('body').getAttribute('data-hydrated'),'yes');
    assert.match(await page.locator('body').innerText(),/Offline copy/);
    assert.equal(await page.evaluate(()=>fetch('/api/private').then(()=>true,()=>false)),false);
    await context.setOffline(false);
    await page.goto(origin+'/first');
    assert.equal(await page.locator('body').innerText(),'Online page');
    revoked=true;
    assert.equal((await page.goto(origin+'/second')).status(),403);
    await context.setOffline(true);
    await assert.rejects(page.goto(origin+'/second',{timeout:5000}));
    await context.close();
    bad=false;
    const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const phone=await mobile.newPage();
    await phone.goto(origin+base);
    await phone.evaluate(async base=>{
        const {prepareOfflineShell}=await import(base+'assets/prepare.js');
        await prepareOfflineShell({surface:'workspace',assets:[]});
        await navigator.serviceWorker.ready;
    },base);
    await mobile.setOffline(true);
    await phone.goto(origin+base+'dashboard');
    assert.equal(await phone.locator('h1').innerText(),'Workspace');
    await mobile.close();
    console.log('PASS Interrupted quota-limited upgrade and mobile Chromium offline restart.');
    console.log('PASS Anonymous public visits, opt-outs, private exclusions, shell deduplication and updates, offline reload, visitor bundle, public links, revocation and fresh online navigation.');
} finally { await browser?.close(); server.closeAllConnections(); server.close(); }
