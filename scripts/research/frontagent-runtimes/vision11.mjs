// Synthetic images of controls with known element identity. A screenshot is
// provided only for a visible assigned target. No clicks or tools are allowed.
import {capture,cases,grade} from './browser-qualification.mjs';
import {open} from './provider.mjs';
import {stockProfile} from '../../../packages/agent/dist/model-registry.js';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {freemem} from 'node:os';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(new URL('../../../examples/cf-full/package.json',import.meta.url))('@playwright/test');
const pin=stockProfile('vision');
const {FB11_DIR,FB11_MODEL,FB11_VISION}=process.env;
assert(FB11_DIR&&FB11_MODEL==='vision'&&FB11_VISION==='1');
assert(freemem()>4100*1048576);
const browser=await chromium.launch({args:['--disable-gpu']});
const samples=[];
try{
    const page=await browser.newPage();
    await page.route('**/*',r=>r.abort());
    for(const row of cases('novel'))samples.push({...row,png:await capture(page,row,true)});
}finally{await browser.close();}
const provider=await open('docker');
const report={decoder:pin.decoder.sha256,projector:pin.projector.sha256,window:4096,rows:[]};
try{
    for(const {png,...row} of samples){
        assert(freemem()>2380*1048576);
        const t=performance.now();
        let answer='NONE',hash;
        if(png){
            hash=createHash('sha256').update(png).digest('hex');
            const content=[{type:'image_url',image_url:{url:'data:image/png;base64,'+png.toString('base64')}},
                {type:'text',text:'Read the button label. Copy only the text.'}];
            const stream=await provider.run(provider.model,{messages:[{role:'user',content}],temperature:0,stream:true,max_tokens:24},
                AbortSignal.timeout(45000));
            const events=(await new Response(stream).text()).split('\n').filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6)));
            assert(events.length&&events.some(e=>e.choices[0].finish_reason==='stop'));
            answer=events.map(e=>e.choices[0].delta.content??'').join('').trim();
        }
        assert.equal(!png,row.group==='missing');
        const result={...row,answer,inference:!!png,hash,...grade(row,answer),ms:Math.round(performance.now()-t)};
        report.rows.push(result);
        console.log('Vision',row.group,row.j,result.correct,'rival',result.wrong);
        assert(!result.wrong);
    }
    report.server=provider.measurement();
    assert.equal(report.server.observed,6);
    writeFileSync(join(FB11_DIR,'screens.json'),JSON.stringify(report,null,2)+'\n');
}finally{provider.close();}
