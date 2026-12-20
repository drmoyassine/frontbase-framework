// Exercise the same browser module that installs the workspace and visitor shell.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
const { transformSync } = createRequire(new URL('../../console/package.json', import.meta.url))('esbuild');
const source = await readFile(new URL('../src/offline/prepare.ts',import.meta.url), 'utf8');
const { code } = transformSync(source + '\nexport {stage};', {loader:'ts',format:'esm',target:'es2022'});
const {stage} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const restore = globalThis.fetch;
const data = new Uint8Array([0,97,115,109]);
async function check({path='/asset.wasm',failure='NetworkError',headers={},status=200,secondFailure=false,reads=2,writes=1,ok=false}) {
    let requests=0, attempts=0;
    globalThis.fetch=async (url, options)=>{
        assert.equal(url,path);
        assert.equal(options.credentials,'omit');
        assert.equal(options.redirect,'manual');
        assert.equal(options.mode,'same-origin');
        const retry = ++requests===2;
        return new Response(data, {status:retry?status:200,headers:{
            'content-type':'application/wasm','content-length':'4',...(retry?headers:{})
        }});
    };
    const cache={async put(url, response) {
        assert.equal(url,path);
        assert.equal(response.headers.get('content-type'),'application/wasm');
        assert.deepEqual(new Uint8Array(await response.arrayBuffer()),data);
        if (++attempts===1 || secondFailure) throw new DOMException('transfer',failure);
    }};
    if(ok) await stage(cache,path);
    else await assert.rejects(stage(cache,path));
    assert.equal(requests,reads);
    assert.equal(attempts,writes);
}
try {
    await check({ok:true,writes:2});
    await check({secondFailure:true,writes:2});
    for (const failure of ['QuotaExceededError','AbortError','SecurityError']) await check({failure,reads:1});
    for (const path of ['/model.gguf','/runtime.js']) await check({path,reads:1});
    for (const status of [302,403,503]) await check({status});
    for (const headers of [{'cache-control':'private'},{'cache-control':'no-store'},{'content-type':'text/html'},
        {'content-encoding':'gzip'},...['','0','3','5','16777217'].map(n=>({'content-length':n}))]) await check({headers});
    console.log('PASS bounded WASM recovery and rejection paths');
} finally { globalThis.fetch=restore; }
