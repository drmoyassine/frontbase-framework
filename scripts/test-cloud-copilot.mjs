// Run after pnpm --dir packages/console build:cloud and the existing
// examples/cf-full Playwright Chromium install. No network or real accounts.
import {connectScreenInspector} from '../packages/agent/dist/control-plane/index.js';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';
const {chromium}=createRequire(new URL('../examples/cf-full/package.json',import.meta.url))('@playwright/test');
const root=resolve(fileURLToPath(new URL('../packages/console/dist/',import.meta.url)));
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
    '/api/workspace-agent':{sources:[],selection:null},
    '/api/workspace-agent/profile':{profile:null,defaultPrompt:'',tools:[],skills:[]},
    '/api/auth/me':{user,tenant},
    '/api/projects':{projects:[{id:tenant.id,name:tenant.name,site_origin:'https://copilot.test'}]},
    '/api/project/pages-workspace/':{schemaVersion:1,publication:{generation:1,hash:'test'},entries},
    '/api/project/pages-organization/':{schemaVersion:1,revision:1,folders:[],placements:[]},
    '/api/pages/':pages,
    '/api/database/connections':[], '/api/variables/':[], '/api/edge-engines/':[], '/builder/api/registry':[],
    '/api/project/menus/canvas/':[],
};

const browser=await chromium.launch({channel:'chrome',args:['--enable-blink-features=WebMCP']});
try {
    const context=await browser.newContext({viewport:{width:1366,height:828},serviceWorkers:'block',colorScheme:'dark'});
    const page=await context.newPage();
    const errors=[],calls=[];
    page.on('pageerror',error=>errors.push(String(error)));
    await context.route('**/*',route=>{
        const url=new URL(route.request().url()),p=url.pathname;
        if(url.origin!=='https://copilot.test'){
            errors.push('Unexpected host '+url.host);
            return route.abort();
        }
        if(p.startsWith('/admin/')){
            const f=resolve(root,p.slice(7));
            if(f.startsWith(root+sep) && existsSync(f) && statSync(f).isFile())return route.fulfill({path:f});
            if(route.request().isNavigationRequest())return route.fulfill({path:resolve(root,'index.html')});
        }
        calls.push(p);
        return route.fulfill({json:fixtures[p]??{}});
    });
    await page.goto('https://copilot.test/admin/pages');
    const button=name=>page.getByRole('button',{name,exact:true});
    const click=name=>button(name).click();
    const panel=page.locator('.copilot-panel');
    const tools=()=>page.evaluate(async()=> (await document.modelContext.getTools()).map(t=>t.name));
    const shot=async name=>{
        if(process.env.COPILOT_SHOTS)await page.screenshot({path:resolve(process.env.COPILOT_SHOTS,name+'.png')});
    };
    await click('Toggle Agent Chat');
    await click('Chart');
    await click('Send message');
    const chart=panel.getByRole('list',{name:'Bar chart'});
    await chart.waitFor();
    await page.getByText('Homepage',{exact:true}).first().waitFor();
    await shot('chart');
    await click('Float Copilot');
    assert.equal((await page.locator('.copilot-surface').boundingBox()).width,1366);
    await click('Dock Copilot');
    await click('Check window');
    await click('Dismiss check');

    // Use a real trusted click and Chromium's native tool inspection hooks.
    await panel.getByText('WebMCP',{exact:true}).click();
    assert.deepEqual(await tools(),[]);
    const share=async()=>{
        await click('Share with WebMCP');
        await button('Stop sharing').waitFor();
        assert.deepEqual(await tools(),['frontbase_screen_check']);
    };
    await share();
    const handle=await page.evaluateHandle(connectScreenInspector,page.url());
    assert.deepEqual(await handle.evaluate(h=>h.listCapabilities()),['frontbase_screen_check']);
    assert.deepEqual(await handle.evaluate(h=>h.check()),{screen:'pages',width:1366,height:828,horizontalOverflow:false});
    await click('Stop sharing');
    assert.deepEqual(await tools(),[]);
    await share();
    await assert.rejects(handle.evaluate(h=>h.check()),/Browser check unavailable/);
    await handle.dispose();
    const fresh=await page.evaluateHandle(connectScreenInspector,page.url());
    await assert.rejects(fresh.evaluate(h=>h.requestTools()),/Browser check unavailable/);
    await fresh.dispose();
    await click('Close workspace chat');
    assert.deepEqual(await tools(),[]);
    await click('Toggle Agent Chat');
    await chart.waitFor();
    await panel.getByText('WebMCP',{exact:true}).click();
    await share();
    await page.getByText('Edit',{exact:true}).first().click();
    await page.locator('.builder-toolbar').waitFor();
    await chart.waitFor();
    assert.deepEqual(await tools(),[]);
    assert.equal(await button('Toggle Agent Chat').count(),1);
    for (const width of [1366,1024,1600]){
        await page.setViewportSize({width,height:828});
        await page.waitForFunction(()=>document.querySelector('.copilot-frame').dataset.docked==='true');
        const toolbar=await page.locator('.builder-toolbar').boundingBox();
        const side=await panel.boundingBox();
        assert(toolbar.x+toolbar.width<=side.x+1,'Builder and Copilot overlap');
        const actions=await page.locator('.builder-toolbar-actions').boundingBox();
        assert(await page.locator('.builder-toolbar-actions').evaluate(el=>el.scrollWidth<=el.clientWidth),'Clipped actions');
        assert(actions.x+actions.width<=side.x+1,'Actions extend underneath Copilot');
        const canvas=await page.locator('.builder-toolbar-tools').boundingBox();
        assert(canvas.y>=actions.y+actions.height || canvas.x+canvas.width<=actions.x,'Builder controls overlap');
        await shot('builder-'+width);
    }
    await click('Draft card');
    await click('Send message');
    await click('Cancel');
    await page.setViewportSize({width:390,height:740});
    await page.locator('.copilot-surface[inert]').waitFor();
    assert.equal((await panel.boundingBox()).width,390);
    await shot('mobile');
    await page.keyboard.press('Escape');
    await page.locator('.copilot-surface:not([inert])').waitFor();
    assert(!calls.some(p=>p.startsWith('/api/agent/')));
    assert.deepEqual(errors,[]);
    console.log('PASS Copilot in Pages and Builder, private views, native WebMCP registration, stop, close, navigation and compact layout.');
} finally {
    await browser.close();
}
