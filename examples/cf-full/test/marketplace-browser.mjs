import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { serve } from '@hono/node-server';
import { chromium, expect } from '@playwright/test';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createCmsEngine } from '../dist/worker.mjs';

const runner = sqliteRunner(':memory:');
const admin = { email: 'marketplace@example.test', password: 'test-marketplace-fixture-only' };
const assetsRoot = new URL('../console-dist/', import.meta.url);
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml' };
let browser, server;
try {
    const engine = await createCmsEngine({
        runner, sessionSecret:'marketplace-local-fixture-01234567890', admin,
        externalFetch: async () => { throw Error('External calls disabled'); },
        assets: { fetch: async request => {
            const pathname = new URL(request.url).pathname;
            const file = new URL('.'+pathname, assetsRoot);
            if (file.href.startsWith(assetsRoot.href)) {
                try { return new Response(await readFile(file), {headers:{'content-type':types[extname(pathname)]??'application/octet-stream'}}); }
                catch { /* Missing static file */ }
            }
            return new Response(null, {status:404});
        }},
    });
    const origin = await new Promise(resolve => {
        server = serve({ fetch:engine.fetch, hostname:'127.0.0.1', port:0 }, a => resolve('http://127.0.0.1:'+a.port));
    });
    browser = await chromium.launch(process.env.MARKET_TEST_CHROME ? {channel:'chrome'} : {});
    const page = await browser.newPage({viewport:{width:1366,height:940}});
    await page.route('**/*', route => new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    page.setDefaultTimeout(15000);
    const button = name => page.getByRole('button',{name,exact:true});
    await page.goto(origin+'/frontbase-admin');
    await page.getByRole('textbox',{name:/email/i}).fill(admin.email);
    await page.locator('input[type="password"]').fill(admin.password);
    await page.getByRole('button',{name:/sign in/i}).click();
    const link = page.getByRole('link',{name:'Marketplace',exact:true});
    await link.click();
    const links = await page.locator('aside nav a').allTextContents();
    assert.equal(links.indexOf('Marketplace')+1,links.indexOf('Settings'));
    await expect(page.locator('article')).toHaveCount(2,{timeout:15000});
    const capture = async name => {
        if (process.env.MARKET_PREVIEW) await page.screenshot({path:process.env.MARKET_PREVIEW+'/'+name+'.png'});
    };
    await capture('marketplace');
    await page.setViewportSize({width:390,height:844});
    await expect(page.locator('article')).toHaveCount(2);
    await expect.poll(()=>page.locator('aside').first().evaluate(el=>el.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
    await capture('marketplace-mobile');
    assert.ok(await page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.setViewportSize({width:1366,height:940});
    await button('MCP Servers').click();
    await expect(page.locator('article')).toHaveCount(1);
    const search = page.getByRole('searchbox',{name:'Search marketplace'});
    await search.fill('propose_performance_max');
    await expect(page.locator('article')).toHaveCount(1);
    await expect(page.getByText('propose_performance_max')).toHaveCount(0);
    await button('Details for Google Ads').click();
    await expect(page.getByText('propose_performance_max')).toBeVisible();
    await page.keyboard.press('Escape');
    await button('Install Google Ads').click();
    await expect(page.getByLabel('Google Ads mode')).toHaveValue('simulation');
    await expect(page.getByRole('group',{name:'Capabilities'}).getByRole('checkbox',{checked:true})).toHaveCount(7);
    await capture('google-ads-install');
    const created = page.waitForResponse(r => new URL(r.url()).pathname === '/api/mcp-servers' && r.request().method() === 'POST');
    await button('Create Server').click();
    const installed = await created;
    const catalog = await (await page.request.get(origin + '/api/mcp-marketplace')).json();
    assert.equal(catalog.packages.length, 1);
    assert.deepEqual(installed.request().postDataJSON().tool_filter.sort(), catalog.packages[0].tools.map(t => t.name).sort());
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await button('Manage MCP servers').click();
    await expect(page.getByText('Google Ads',{exact:true})).toBeVisible();
    await button('Marketplace').click();
    await search.fill('missing package');
    await button('Clear filters').click();
    await button('Templates').click();
    await expect(page.locator('article')).toHaveCount(1);
    await button('Install Booking for X').click();
    await expect(button('Review installation')).toBeVisible();
    await page.keyboard.press('Escape');
    await button('All').click();
    console.log('Marketplace navigation, catalog, filters, details, simulation installation, template review and mobile width passed');
} finally {
    await browser?.close();
    if (server) await new Promise(resolve=>server.close(resolve));
    await runner.close?.();
}
