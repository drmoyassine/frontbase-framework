// Run after staging both console editions. All requests stay in this process.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createCmsEngine } from '../dist/worker.mjs';

const local = 'https://local.example.test', central = 'https://app.frontbase.dev';
const admin = {email:'fixture@example.test',password:'local-password-fixture-123'};
const account = {email:'cloud@example.test',password:'cloud-password-fixture-234'};
const operator = {email:'operator@example.test',password:'operator-password-fixture-456'};
const identity = {id:crypto.randomUUID(), email:account.email};
const root = new URL('../console-dist/',import.meta.url);
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const assets = { fetch: async req => {
    const path = new URL(req.url).pathname;
    const file = new URL('.'+path+(path.endsWith('/')?'index.html':''),root);
    if (file.href.startsWith(root.href)) {
        try { return new Response(await readFile(file),{headers:{'content-type':types[extname(file.pathname)]??'application/octet-stream'}}); }
        catch { /* unavailable asset */ }
    }
    return new Response(null,{status:404});
}};
const runner=sqliteRunner(':memory:'), db=sqliteRunner(':memory:');
let browser;
try {
    const cloud = await createCmsEngine({runner:db, assets, admin:operator, sessionSecret:'cloud-fixture-only-1234567890-abcdefgh',
        cloud:{baseDomain:'frontbase.dev'},cloudAuth:{
            createUser:async()=>identity,signIn:async(e,p)=>e===account.email&&p===account.password?identity:null,
        },externalFetch:async()=>{throw Error('no external calls');}});
    const signup=await cloud.fetch(new Request(central+'/api/auth/signup',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({...account,slug:'fixture',workspace_name:'Fixture'})}));
    assert.equal(signup.status,200);
    const host = await createCmsEngine({runner,assets,admin,sessionSecret:'local-fixture-only-1234567890-abcdefgh',externalFetch:async(url,init)=>{
        assert.equal(String(url),central+'/api/frontbase-id/exchange');
        return cloud.fetch(new Request(url,init));
    }});
    browser=await chromium.launch(process.env.MARKET_TEST_CHROME ? {channel:'chrome'} : {});
    async function login(origin,base,user) {
        const page=await browser.newPage({serviceWorkers:'block'});
        page.setDefaultTimeout(12000);
        await page.route('**/*', async route=>{
            const req=route.request(),url=new URL(req.url());
            if(url.origin!==origin)return route.abort();
            const res=await (origin===local?host:cloud).fetch(new Request(url,{method:req.method(),headers:await req.allHeaders(),body:req.postDataBuffer()}));
            await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
        });
        await page.goto(origin+base+'/');
        await page.getByRole('textbox',{name:/email/i}).first().fill(user.email);
        await page.locator('input[type="password"]').first().fill(user.password);
        await page.getByRole('button',{name:/sign in/i}).first().click();
        await page.getByRole('link',{name:'Settings',exact:true}).click();
        await page.getByRole('tab',{name:'Frontbase ID'}).click();
        return page;
    }
    const dashboard=await login(central,'/admin',process.env.TEST_MASTER_ID==='1'?operator:account);
    await dashboard.getByText('Generate activation code',{exact:true}).click();
    const code=await dashboard.getByLabel('Activation code',{exact:true}).inputValue();
    const page=await login(local,'/frontbase-admin',admin);
    await page.getByLabel('Activation code',{exact:true}).fill(code);
    await page.getByText('Link and activate',{exact:true}).click();
    await expect(page.getByText('Free license active')).toBeVisible();
    const home=async()=>await (await host.fetch(new Request(local+'/'))).text();
    assert.match(await home(),/Powered by Frontbase/);
    await page.getByRole('switch',{name:/Hide the Frontbase badge/}).click();
    await expect.poll(home).not.toContain('Powered by Frontbase');
    await dashboard.getByRole('button',{name:'Refresh',exact:true}).click();
    dashboard.once('dialog',d=>d.accept());
    await dashboard.getByRole('button',{name:'Revoke',exact:true}).click();
    await expect(dashboard.getByText('No installations linked yet.')).toBeVisible();
    await page.getByText('Check license',{exact:true}).click();
    await expect(page.getByText('Link and activate')).toBeVisible();
    assert.match(await home(),/Powered by Frontbase/);
    console.log('Cloud signup, separate logins, account linking, public badge toggle and revocation passed.');
} finally {
    await browser?.close();
    await runner.close?.();
    await db.close?.();
}
