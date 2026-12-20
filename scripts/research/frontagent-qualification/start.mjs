// Load the existing 3B lab hooks. Change only the trial driver, instrumentation and fixture stub.
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const local=pathToFileURL(resolve('scripts/research/frontagent-clarification/instrument.mjs')).href;
const trial=new URL('trial.mjs',local).href;
const custom=new URL('run.mjs',import.meta.url).href;
registerHooks({load(url,ctx,next){
    if(url===trial)return {format:'module',shortCircuit:true,source:readFileSync(new URL(url),'utf8')+'\nexport { install };'};
    if(url!==local)return next(url,ctx);
    let code=readFileSync(new URL(url),'utf8');
    const edit=(a,b)=>{
        assert.equal(code.split(a).length,2,a);
        code=code.replace(a,b);
    };
    edit("new URL('./trial.mjs',import.meta.url).href",JSON.stringify(custom));
    edit('.fixture(JSON.parse(body))','.fixture(JSON.parse(body),req.headers[\'x-fixture-direct\'] === \'1\')');
    return {format:'module',source:code,shortCircuit:true};
}});
await import(local);
