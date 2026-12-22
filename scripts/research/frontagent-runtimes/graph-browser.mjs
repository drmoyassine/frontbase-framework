// Exercise actual React Flow handles and the simple editor in an isolated page.
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const root=resolve('packages/console');
const pkg=createRequire(join(root,'package.json'));
const {build}=await import(pathToFileURL(pkg.resolve('vite')));
const {chromium}=createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const entry=join(root,'src','graph-fixture.jsx').replaceAll('\\','/');
const {output}=await build({root,configFile:false,publicDir:false,logLevel:'error',
    resolve:{alias:{'@':join(root,'src')}},
    esbuild:{jsx:'automatic'},
    plugins:[{name:'fixture',resolveId(id){if(id===entry)return entry;},load(id){
        if(id===entry)return [
            "import React,{useState} from 'react';",
            "import {createRoot} from 'react-dom/client';",
            "import {WorkspaceLoopEditor} from './components/agent/WorkspaceLoopEditor';",
            "function Fixture(){const [loop,set]=useState({mode:'smart'});",
            "return <WorkspaceLoopEditor loop={loop} updateLoop={patch=>set({...loop,...patch})} toolCount={2} openTools={()=>{}} openSettings={()=>{}}/>}",
            "createRoot(document.querySelector('main')).render(<Fixture/>);"
        ].join('\n');
    }}],
    build:{write:false,minify:false,cssCodeSplit:false,rollupOptions:{input:entry,output:{inlineDynamicImports:true,format:'iife'}}}});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXE});
try{
    const page=await browser.newPage({viewport:{width:850,height:960}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.setContent('<main class="p-4"></main>');
    const assets=join(root,'dist/assets');
    const css=readdirSync(assets).find(name=>/^index-.*\.css$/.test(name));
    await page.addStyleTag({content:readFileSync(join(assets,css),'utf8')});
    for(const part of output)if(part.fileName.endsWith('.css'))await page.addStyleTag({content:part.source});
    await page.addScriptTag({content:output.find(item=>item.isEntry).code});
    const button=name=>page.getByRole('button',{name,exact:true});
    await button('Visual loop').click();
    await page.locator('.react-flow__edge').first().waitFor({state:'attached'});
    await page.locator('[data-id="action"]').click();
    await page.getByLabel('Read only').check();
    const rule=page.getByLabel('Skip tools when');
    const handle=page.locator('[data-id="choice"] [data-handleid="followup"]');
    const destination=page.locator('[data-id="context"] .target:not([data-handleid])');
    await handle.dragTo(destination);
    assert.equal(await rule.inputValue(),'followup');
    await button('Steps').click();
    assert.equal(await rule.inputValue(),'followup');
    await rule.selectOption('image');
    await button('Visual loop').click();
    assert.equal(await rule.inputValue(),'image');
    await page.locator('[data-id="action"]').click();
    assert(await page.getByLabel('Read only').isChecked());
    if(process.env.GRAPH_SNAPSHOT)await page.screenshot({path:process.env.GRAPH_SNAPSHOT});
    await page.setViewportSize({width:375,height:812});
    await page.getByLabel('Edit step').selectOption('reply');
    await page.getByLabel('Allow visual replies').check();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log('Graph drag, steps, read-only policy and mobile controls passed');
}finally{await browser.close();}
