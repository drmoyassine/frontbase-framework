// Reuse the existing local Chrome launcher and wllama instrumentation.
// Change only the test input, service fixture and requested system message.
import {registerHooks} from 'node:module';
import {readFileSync,createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const main=pathToFileURL(resolve('scripts/test-frontagent-profiles.mjs')).href;
const catalog=new URL('./frontagent-catalog-benchmark.mjs',main).href;
const runner=JSON.stringify(new URL('browser.mjs',import.meta.url).href);
if(process.argv.includes('qwen')){
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(process.env.FB_QWEN_FILE))hash.update(chunk);
    assert.equal(hash.digest('hex'),process.env.PHASE4==='product'?'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517':'003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f');
}
registerHooks({load(url,ctx,next){
    if(url!==main&&url!==catalog)return next(url,ctx);
    let text=readFileSync(new URL(url),'utf8');
    const replace=(marker,code)=>{
        assert.equal(text.split(marker).length,2,marker);
        text=text.replace(marker,()=>code);
    };
    if(url===main){
        // To reproduce the raw model study after adding literal extraction,
        // disable only that shortcut for the four experimental conditions.
        if(process.env.PHASE4!=='product')replace('...(system1 ? [catalog.traceRouting] : []),', `
            ...(system1 ? [catalog.traceRouting] : []),
            { name:'measure-unassisted-word-answers', enforce:'pre', transform(src,id) {
                if(id.endsWith('/control-plane/workspace-routing.js')&&src.includes('literalWord')){
                    const code=src.replace(/const word\\s*=\\s*literalWord\\(query\\);/,'const word=undefined;');
                    if(src===code)throw Error('Unassisted control was not applied');
                    return code;
                }
            }},
        `);
        replace('await catalog.benchmark(page, active, registry, free, system1, policy);',
            'await (await import('+runner+')).measure(page,active,free,catalog);');
        replace("return json(catalog.fixtureResult(JSON.parse(body), req.headers['x-fixture-direct'] === '1'));",
            'return json(await (await import('+runner+')).dispatch(JSON.parse(body),req.headers));');
        replace('minimumAvailable < 2220','minimumAvailable < 2700');
        replace('}, 500);','}, 150);');
    }else{
        replace('const completion = args[8];',`const completion = args[8];
            completion.tuning={...completion.tuning,reusePrefix:false,browserThreads:6};
            completion.generation={temperature:0,topP:null,maxOutputTokens:48};
            if(window.experimentPrompt) {
                const system=completion.messages.find(m=>m.role==='system');
                if(!system)throw Error('Missing system instruction');
                system.content=window.experimentPrompt;
            }`);
        replace("[{ role: 'user', content: q }]", "[...(window.history4??[]),{role:'user',content:q}]");
        replace("'wllama', false, registry, model, system1, source);","'wllama', false, registry, model, system1, source,window.dialogue4);");
        replace("if (s.startsWith('Finding relevant'))", "if(s.startsWith('Workspace · '))row.route=s.slice(12);if (s.startsWith('Finding relevant'))");
    }
    return {format:'module',source:text,shortCircuit:true};
}});
