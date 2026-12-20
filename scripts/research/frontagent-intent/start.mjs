// Overlay the existing instrument and qualification driver. Keep their source and old evidence intact.
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {patch} from './bridge.mjs';
const here=f=>new URL(f,import.meta.url).href;
const local=pathToFileURL(resolve('scripts/research/frontagent-clarification/instrument.mjs')).href;
const trial=new URL('trial.mjs',local).href;
const runner=new URL('../frontagent-qualification/run.mjs',local).href;
const source=url=>readFileSync(new URL(url),'utf8');
const use=source=>({format:'module',shortCircuit:true,source});
registerHooks({load(url,ctx,next){
    if(url===trial)return use(source(url)+'\nexport { install };');
    if(url===runner){
        let s=patch(source(url),"from './bank.mjs'","from "+JSON.stringify(here('bank.mjs')));
        s=patch(s,'await page.evaluate(install);','await page.evaluate(routing(install));');
        s=patch(s,"installCandidate(page,'v10')","installCandidate(guarded(page),'v10')");
        return use('import {guarded,routing} from '+JSON.stringify(here('bridge.mjs'))+';\n'+s);
    }
    if(url!==local)return next(url,ctx);
    let code=patch(source(url),"new URL('./trial.mjs',import.meta.url).href",JSON.stringify(runner));
    code=patch(code,'.fixture(JSON.parse(body))',".fixture(JSON.parse(body),req.headers['x-fixture-direct'] === '1')");
    code=patch(code,'src=change(src,"[{ role:',"src=change(src,'const match = reads.some(', 'const match = readCases(true).some(');\n        "+'src=change(src,"[{ role:');
    // Capture the active frame before the first await. This check applies to
    // the built-in direct path, the coordinator, and the read-only fallback.
    code=patch(code,".replace('const reply = profile",
        ".replace('const query = latest.content;', 'const query = latest.content; const verifyIntent = window.intentFence?.(window.frame,profile,signal) ?? (()=>{}); verifyIntent();')"+
        ".replace('render(reply);', 'verifyIntent();render(reply);')"+
        ".replace('const reply = profile");
    code=patch(code,'const plan=await window.route3A','verifyIntent();const plan=await window.route3A');
    code=patch(code,'if(plan.newTopic)','verifyIntent();if(plan.newTopic)');
    code=patch(code,'if(text!==undefined){render(text);','if(text!==undefined){verifyIntent();render(text);');
    return use(code);
}});
await import(local);
