import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'node:http';
import {freemem} from 'node:os';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const {chromium}=createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const server=createServer((req,res)=>res.end('<!doctype html>')).listen(0,'127.0.0.1');
await once(server,'listening');
let browser, floor=freemem();
const timer=setInterval(()=>{floor=Math.min(floor,freemem());if(floor<2190*1048576)void browser?.close();},100);
try{
    assert(freemem()>2530*1048576,'Insufficient RAM for GPU probe');
    browser=await chromium.launch({executablePath:process.env.CHROME_EXE,args:['--disable-sync','--disable-extensions','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+server.address().port);
    const result=await page.evaluate(async()=>{
        const start=performance.now();
        const adapter=await navigator.gpu?.requestAdapter();
        if(!adapter)return {hardware:false,reason:'No WebGPU adapter'};
        const {vendor,architecture,isFallbackAdapter}=adapter.info;
        const {maxStorageBufferBindingSize,maxBufferSize}=adapter.limits;
        const device=await adapter.requestDevice();
        try{
            const ready=performance.now();
            const src=device.createBuffer({size:1048576,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
            const dest=device.createBuffer({size:src.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
            const bytes=new Uint8Array(src.size);bytes[0]=73;bytes[src.size-1]=91;
            device.queue.writeBuffer(src,0,bytes);
            const cmd=device.createCommandEncoder();
            cmd.copyBufferToBuffer(src,0,dest,0,src.size);
            device.queue.submit([cmd.finish()]);
            await dest.mapAsync(GPUMapMode.READ);
            const data=new Uint8Array(dest.getMappedRange());
            const verified=data[0]===73&&data[src.size-1]===91;
            return {vendor,architecture,isFallbackAdapter,readyMs:ready-start,roundtrip1MiB:performance.now()-ready,maxStorageBufferBindingSize,maxBufferSize,verified};
        }finally{device.destroy();}
    });
    console.log(JSON.stringify({version:browser.version(),result,freeMiB:Math.floor(floor/1048576)}));
}finally{clearInterval(timer);await browser?.close();server.close();}
