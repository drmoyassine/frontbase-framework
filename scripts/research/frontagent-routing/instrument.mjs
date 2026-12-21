// Lab only. Load with node --import ... scripts/test-frontagent-profiles.mjs ... --catalog --system1.
// The fixture and controller are the same as the browser regression suite.
import {registerHooks} from 'node:module';
import {readFileSync,createReadStream} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {freemem} from 'node:os';
const main=pathToFileURL(resolve('scripts/test-frontagent-profiles.mjs')).href;
const catalog=new URL('./frontagent-catalog-benchmark.mjs',main).href;
const compare=new URL('./compare.mjs',import.meta.url).href;
assert.equal(pathToFileURL(resolve(process.argv[1])).href,main);
assert(process.argv.includes('--system1')&&process.argv.includes('--catalog'));
if(process.argv.includes('qwen')){
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(process.env.FB_QWEN_FILE)) hash.update(chunk);
    assert.equal(hash.digest('hex'),'003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f');
}
if(!process.send){
    let ok=0;
    for(let n=0;n<240 && ok<6;n++){
        ok=freemem()>4600*1048576?ok+1:0;
        await new Promise(r=>setTimeout(r,1000));
    }
    assert.equal(ok,6,'Insufficient headroom');
}
function change(src,before,after){
    assert.equal(src.split(before).length,2,'Trace marker changed '+before);
    return src.replace(before,()=>after);
}
registerHooks({load(url,context,next){
    if(url!==main && url!==catalog)return next(url,context);
    let src=readFileSync(new URL(url),'utf8');
    if(url===main){
        src=change(src,'await catalog.benchmark(page, active, registry, free, system1, policy);',
            'await (await import('+JSON.stringify(compare)+')).measure(page,active,registry,free,catalog);');
        src=change(src,'minimumAvailable < 2220','minimumAvailable < 2700');
        src=change(src,'}, 500);','}, 100);');
        src=change(src,"const minimum = ids.includes('qwen') ? 4250 : catalog ? (discovery ? 3690 : 3500) : 4100;","const minimum = 4600;");
    }else{
        // Include the fixture's second, UUID-bearing page without expanding the historic 31 prompts.
        src=change(src,'const match = reads.some(', 'const match = readCases(true).some(');
        src=change(src,'const cases = [','export const cases = [');
        src=change(src,'window.recordAdvice(advice); ',
          'window.recordAdvice(advice); if(window.route3A){const plan=window.route3A(query,candidates,advice,profile); if(plan.instruction){messages=[{...latest,content:query+String.fromCharCode(10)+plan.instruction}];} if(plan.defer){return;} if(plan.text){render(plan.text);return;} if(plan.read){const text=await tryWorkspaceRead(plan.read,profile,signal); if(text!==undefined){render(text);return;} throw Error("Read declined by Smart");} } ');
        src=change(src,'const traced = source.replace(marker,', 'const traced = source.replace("const routing = advice ?", "if(window.plan3A?.direct){offered=[];clarify=false;} const routing = advice ?").replace(marker,');
        src=change(src,"let routingStart;" ,"let routingStart; window.savePlan = p => { row.plan=p; row.routeMs=elapsed(); };");
        // Record what was actually sent to the fixture, independently of model stream and status.
        src=change(src,'const began = elapsed();','if (String(input).endsWith("/profile/tool")) (row.sent??=[]).push(JSON.parse(init.body)); const began = elapsed();');
        src=change(src,'delete window.recordAdvice;', 'delete window.recordAdvice;delete window.savePlan;');
    }
    return {format:'module',source:src,shortCircuit:true};
}});
