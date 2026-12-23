// Sprint 3E. Reuse the isolated Chrome smoke, Vite, SW and same-origin asset server.
// Only disposable localhost has the research model. Never alias the stock Qwen URL.
import {registerHooks} from 'node:module';
import {readFileSync,createReadStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const main=pathToFileURL(resolve('scripts/test-frontagent-profiles.mjs')).href;
const suite=JSON.stringify(new URL('suite.mjs',import.meta.url).href);
assert.equal(pathToFileURL(process.argv[1]).href,main);
assert.deepEqual(process.argv.slice(3),['--offline-image','nano']);
const file=join(process.env.LAB4,'horizon.gguf');
const hash=createHash('sha256');
for await(const block of createReadStream(file))hash.update(block);
assert.equal(hash.digest('hex'),'003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f');
registerHooks({load(url,ctx,next){
    if(url!==main)return next(url,ctx);
    let src=readFileSync(new URL(url),'utf8');
    function change(a,b){
        assert.equal(src.split(a).length,2,a);
        src=src.replace(a,()=>b);
    }
    for(const [id,name] of Object.entries({'lfm230':'LFM2.5-230M-Q4_K_M','lfm350':'LFM2.5-350M-Q4_K_M','vl':'LFM2.5-VL-450M-Q4_K_M'}))
        change("'"+id+".gguf'","'"+name+".gguf'");
    change('const files = new Map([',"const files = new Map([['/lab/horizon.gguf',"+JSON.stringify(file)+"],");
    change("if (id.endsWith('smoke.tsx') && catalog)", "if (id.endsWith('smoke.tsx')) return "+JSON.stringify(
        'import {prepareOfflineShell} from "../frontagent/src/offline/prepare";'+
        'window.install=()=>prepareOfflineShell({surface:"workspace",assets:[]});'+
        'import "../../scripts/research/frontagent-switching/device.mjs";'
    )+"; if (id.endsWith('smoke.tsx') && catalog)");
    change("if (catalog && p === api + '/profile/tool')", "if (p === api + '/profile/tool')");
    change("return json(catalog.fixtureResult(JSON.parse(body), req.headers['x-fixture-direct'] === '1'));",
        'return json(await (await import('+suite+')).dispatch(JSON.parse(body),req.headers));');
    change('minimumAvailable < 2220','minimumAvailable < 2650');
    change('}, 500);','}, 100);');
    change("if(noteOption==='--note-policy=scale-sync'){",
        'await (await import('+suite+')).run(browser,page,downloads,free); continue;'+
        "if(noteOption==='--note-policy=scale-sync'){");
    return {format:'module',source:src,shortCircuit:true};
}});
