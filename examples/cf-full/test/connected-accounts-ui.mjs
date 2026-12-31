import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const host=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(join(host,'package.json'))('@playwright/test');
const s=createServer().listen(0,'127.0.0.1');
await once(s,'listening');const port=s.address().port;await new Promise(r=>s.close(r));
const email='test@example.test',password=randomUUID()+'aA1!',origin='http://127.0.0.1:'+port;
const dir=await mkdtemp(join(tmpdir(),'vu-local-'));
const proc=spawn(process.execPath,['dist/node.mjs'],{cwd:host,windowsHide:true,env:{
 SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,NODE_ENV:'production',
 PORT:String(port),HOST:'127.0.0.1',ADMIN_EMAIL:email,ADMIN_PASSWORD:password,ADMIN_ROLE:'owner',
 SESSION_SECRET:randomUUID(),APP_DB_URL:'file:'+join(dir,'test.db').replaceAll('\\','/')
},stdio:'ignore'});
let browser,page;
try{
 for(let i=0;i<60;i++){
  assert.equal(proc.exitCode,null);
  if(await fetch(origin+'/frontbase-admin/login').then(r=>r.ok,()=>false))break;
  await new Promise(r=>setTimeout(r,300));
 }
 browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 const ctx=await browser.newContext({serviceWorkers:'block',hasTouch:true});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const anon=await ctx.request.get(origin+'/api/visitors/report');console.log('Anonymous report',anon.status());assert([401,403].includes(anon.status()));
 const res=await ctx.request.post(origin+'/api/auth/login',{data:{email,password},headers:{origin}});
 assert.equal(res.status(),200);
 const cookie=res.headers()['set-cookie'].split(';')[0];
 const split=cookie.indexOf('=');
 await ctx.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin,httpOnly:true}]);
 const report=async()=>{const r=await ctx.request.get(origin+'/api/visitors/report?days=7',{headers:{cookie}});assert.equal(r.status(),200);return r.json()};
 assert.equal((await report()).state.policy.rules[0].percent,0);
 page=await ctx.newPage();page.setDefaultTimeout(15000);
 page.on('pageerror',e=>console.log('pageerror',e.message.slice(0,140)));
 const go=path=>page.goto(origin+'/frontbase-admin/'+path,{waitUntil:'domcontentloaded'});
 const tab=name=>page.getByRole('tab',{name,exact:true});
 const pick=name=>page.getByRole('button',{name,exact:true});
 const visible=text=>page.getByText(text,{exact:true}).first().waitFor();
// Local signed-in UI regression. The Cloudflare responses are fixtures.
 await go('settings?tab=accounts');await page.getByText('Analytics connections',{exact:true}).click();
 await pick('Authorize Google').first().waitFor();
 await pick('Read-only token').click();
 await pick('Check and connect').waitFor();
 assert.equal(await page.getByLabel('Analytics token').getAttribute('type'),'password');
 await pick('Connected account').click();
 await pick('Add Cloudflare account').waitFor();
 await page.getByText('Review & upgrade permissions',{exact:true}).click();
 await page.getByText(/A deployment login alone/).waitFor();
 assert.equal(await pick('Reconnect account').count(),0);
 const connection=randomUUID(),account='a'.repeat(32),zone='b'.repeat(32);
 let shared=false, scans=0, saved=0;
 await page.route('**/api/edge-providers/',r=>r.fulfill({json:[{name:'Linked provider',id:connection,provider:'cloudflare',is_active:true,has_credentials:true}]}));
 await page.route('**/api/visitors/providers/status',r=>r.fulfill({json:shared?{connection,label:'Linked provider',host:'school.test',worker:'fixture-worker'}:{}}));
 await page.route('**/api/visitors/providers/cloudflare/discover',r=>{
    assert.deepEqual(r.request().postDataJSON(),{connection});scans++;
    return r.fulfill({json:{accounts:[{name:'Main',id:account}],account,zones:[{id:zone,name:'school.test'}],
      workers:['backup','fixture-worker'],suggested:'fixture-worker',warnings:[]}});
 });
 await page.route('**/api/visitors/providers/cloudflare',r=>{
   shared=r.request().method()==='POST';
   if(shared){
     assert.deepEqual(r.request().postDataJSON(),{account,zone,connection,host:'school.test',worker:'fixture-worker'});saved++;
   }
   return r.fulfill({json:{connected:shared}});
 });
 let reviews=0,installed=0;
 await page.route('**/api/visitors/providers/cloudflare/review',r=>{
   assert.deepEqual(r.request().postDataJSON(),shared?{current:true}:{connection,account,zone});reviews++;
   return r.fulfill({json:{checks:{'Account Analytics Read':'Verified','Zone Analytics Read':reviews===1?'Access denied':'Verified'}}});
 });
 await page.route('**/api/visitors/providers/cloudflare/setup',r=>{
   assert.deepEqual(r.request().postDataJSON(),{host:'school.test'});installed++;shared=true;
   return r.fulfill({json:{connected:true}});
 });
 const permissions=page.getByText('Review & upgrade permissions',{exact:true});
 await page.reload();await pick('Analytics settings').click();
 await pick('Find sites and Workers').click();
 await visible('Matched the published Cloudflare route.');
 assert.equal(await page.getByLabel('Site hostname').inputValue(),'school.test');
 assert.equal(await page.getByRole('combobox',{name:'Worker',exact:true}).inputValue(),'fixture-worker');
 assert.equal(await page.getByLabel('Analytics token').count(),0);
 await pick('Check and connect').click();await pick('Disconnect reporting').waitFor();
 assert.equal(saved,1);assert.equal(scans,1);
 await permissions.click();await visible('Access denied');
 await pick('Check again').click();
 await page.getByText('Verified',{exact:true}).nth(1).waitFor();
 assert.equal(reviews,2);assert.equal(saved,1);assert(shared);
 await pick('Disconnect reporting').click();await pick('Find sites and Workers').waitFor();
 assert(!shared);
 await page.setViewportSize({width:390,height:844});
 await pick('Find sites and Workers').click();
 await visible('Matched the published Cloudflare route.');
 const width=await page.getByLabel('Site hostname').evaluate(e=>e.getBoundingClientRect().right);
 assert(width<=390,'Cloudflare fields exceed mobile width');
 await permissions.click();await visible('Verified');await pick('Reconnect account').click();
 await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');
 await go('settings?tab=accounts&review=cloudflare');
 await pick('Find sites and Workers').waitFor();
 assert.equal(installed,0,'A query parameter alone cannot trigger a write');
 await page.evaluate(()=>sessionStorage.setItem('fb-cloudflare-setup',JSON.stringify({host:'school.test',until:Date.now()-1})));
 await page.reload();await pick('Find sites and Workers').waitFor();
 assert.equal(installed,0,'An expired setup handoff must be ignored');
 await page.evaluate(()=>sessionStorage.setItem('fb-cloudflare-setup',JSON.stringify({host:'school.test',until:Date.now()+90000})));
 await go('dashboard');
 await pick('Disconnect reporting').waitFor();
 assert.equal(installed,1);
 await page.reload();await pick('Disconnect reporting').waitFor();
 assert.equal(installed,1,'Reload must not replay the setup choice');
 shared=false;
 const legacy=randomUUID();
 await page.route('**/api/edge-providers/',r=>r.fulfill({json:[legacy,connection].map(id=>({id,name:'Linked provider',provider:'cloudflare',is_active:true,has_credentials:true}))}));
 await go('settings?tab=accounts&report=cloudflare&connection='+connection);
 const chooser=page.getByRole('combobox',{name:'Cloudflare connection'});
 await chooser.waitFor();
 assert.equal(await chooser.inputValue(),connection);
 assert.equal(await chooser.locator('option').count(),3);
 assert((await chooser.innerText()).includes(legacy.slice(-8)));
 await pick('Refresh accounts').click();
 await pick('Find sites and Workers').click();
 await visible('Matched the published Cloudflare route.');
 assert.equal(installed,1);
 assert.equal(saved,1);
 console.log('PASS explicit setup, safe reload, linked and unlinked review, denied access and retest');
 console.log('PASS existing Cloudflare connection, route match, token-free submission, unlink, reconnect dialog and mobile layout');
} catch(e){if(page)console.log(page.url(),(await page.locator('body').innerText()).slice(-550));throw e}
finally{
 await browser?.close();
 if(proc.exitCode===null){const done=once(proc,'exit');proc.kill();await done}
 await rm(dir,{recursive:true,force:true,maxRetries:3});
}