import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import {fileURLToPath} from 'node:url';

const source = fileURLToPath(new URL('./worker.mjs',import.meta.url));
const bundle = await build({entryPoints:[source], bundle:true, format:'esm', write:false});
const {serve} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const read = (path, binding, init) => serve(new Request('https://'+path, init), binding);

test('registration entry fixed to the console, no open redirects',async()=>{
    for (const host of ['frontbase.app','www.frontbase.app']) {
        for (const path of ['/','/signup','/signup/?next=https://example.org']) {
            const r=await read(host+path);
            assert.equal(r.status,302);
            assert.equal(r.headers.get('location'),'https://app.frontbase.dev/admin/signup');
        }
        assert.equal((await read(host+'/admin')).status,404);
    }
});

test('exact tenant host over binding only, no inherited identity, no query or cookies',async()=>{
    for (const slug of ['abc','acme','hello','shop-42','a'.repeat(50)]) {
        const calls=[];
        const r=await read(slug+'.frontbase.app/ar/info?secret=private',{fetch(req){
            calls.push(req);
            return new Response(slug, {headers:{'set-cookie':'example=blocked'}});
        }},{headers:{cookie:'private=a',authorization:'Bearer private',host:'other.frontbase.app',
            'x-forwarded-host':'other.frontbase.dev',accept:'text/html'}});
        assert.equal(await r.text(),slug);
        assert.equal(calls.length,1);
        assert.equal(calls[0].url,'https://'+slug+'.frontbase.dev/ar/info');
        assert.equal(calls[0].redirect,'manual');
        assert.deepEqual(Object.fromEntries(calls[0].headers),{accept:'text/html',host:slug+'.frontbase.dev'});
        assert.equal(r.headers.has('set-cookie'),false);
        assert.match(r.headers.get('cache-control'),/no-store/);
    }
});

test('fail closed for protected routes, malformed hosts, encoded paths and writes',async()=>{
    let calls=0;
    const origin={fetch(){calls++;return new Response('unexpected')}};
    for (const host of ['aa','app','www','frontbase','demo','a.b','-slug','slug-','a'.repeat(51)]) {
        assert.equal((await read(host+'.frontbase.app/admin',origin)).status,404);
        if (host!=='www') assert.equal((await read(host+'.frontbase.app/',origin)).status,404);
    }
    for (const url of ['http://acme.frontbase.app/','https://acme.frontbase.dev/','https://acme.frontbase.site/',
        'https://acme.frontbase.app.example.org/','https://acme.frontbase.app:8443/']) {
        assert.equal((await serve(new Request(url),origin)).status,404);
    }
    for (const p of ['admin','api','api/pages/','%61dmin','%2561dmin','frontbase-admin','console',
        'API/auth/login','builder','setup','frontbase-setup','__probe','health','a%2fb','a%5cb','%00','%zz','/other']) {
        assert.equal((await read('acme.frontbase.app/'+p,origin)).status,404,p);
    }
    for(const method of ['POST','PUT','PATCH','DELETE','OPTIONS']) {
        assert.equal((await read('acme.frontbase.app/',origin,{method})).status,404);
    }
    assert.equal(calls,0);
});

test('only tenant-local redirects survive, HEAD has no body, failures are opaque',async()=>{
    const call=(fetch,init)=>read('acme.frontbase.app/',{fetch},init);
    for(const location of ['//other.frontbase.dev/','/admin','/api/','https://app.frontbase.dev/']) {
        assert.equal((await call(()=>new Response(null,{status:302,headers:{location}}))).status,404);
    }
    const moved=await call(()=>Response.redirect('https://acme.frontbase.dev/ar/'));
    assert.equal(moved.headers.get('location'),'https://acme.frontbase.app/ar/');
    assert.equal((await call(()=>new Response('body'),{method:'HEAD'})).body,null);
    for(const status of [404,500,502]) {
        const r=await call(()=>new Response('private failure',{status}));
        assert.equal(r.status,status===404?404:503);
        assert.doesNotMatch(await r.text(),/private/);
    }
    assert.equal((await call(()=>{throw Error('unavailable')})).status,503);
});

test('an unpublished homepage must never fall back to demo HTML',async()=>{
    const removed = [];
    class Rewrite {
        on(selector,handler) {
            handler.element({remove:()=>removed.push(selector),setAttribute:(name,value)=>assert.equal(value,'https://app.frontbase.dev/admin')});
            return this;
        }
        transform(response){return response}
    }
    for (const method of ['GET','HEAD']) {
        const request = new Request('https://acme.frontbase.app/',{method});
        const demo = await serve(request,{fetch:()=>new Response('demo',{headers:{'content-type':'text/html; charset=UTF-8'}})});
        assert.equal(demo.status,404);
        const r = await serve(request,{fetch(inner){
            assert.equal(inner.method,'GET');
            return new Response('real',{headers:{'Content-Type':'text/html','X-Frontbase-Published-Page':'public'}});
        }},Rewrite);
        assert.equal(r.status,200);
        assert.equal(await r.text(),method==='GET'?'real':'');
    }
    assert.deepEqual(removed,['script[src="/api/frontend-edit/script.js"]']);
});
