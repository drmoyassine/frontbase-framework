// Reuse the framework's in-memory CPU test page. Only synthetic, loopback requests.
import {registerHooks} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync,createReadStream,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {freemem} from 'node:os';
import assert from 'node:assert/strict';
const [label,ctx]=process.argv.slice(2);
assert(['stock','p50','horizon'].includes(label));
const lab=fileURLToPath(new URL('.',import.meta.url));
const file=label==='stock'?process.env.Q_STOCK:resolve(lab,label+'.gguf');
const expected=label==='stock'?'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517':
  JSON.parse(readFileSync(resolve(lab,'edits.json'),'utf8')).hash[label];
assert([4096,8192,16384,32768].includes(Number(ctx)));
const hash=createHash('sha256');
for await(const part of createReadStream(file))hash.update(part);
assert.equal(hash.digest('hex'),expected);
assert.equal(statSync(file).size,532517120);
let stable=0;
for(let i=0; i<150 && stable<8; i++){
    await new Promise(resolve=>setTimeout(resolve,1000));
    stable=freemem()/1048576>Math.max(4600,3850+Number(ctx)/52)?stable+1:0;
}
assert(stable===8,'insufficient memory before wllama');
const main=pathToFileURL(resolve('scripts/frontagent-context-4k.mjs')).href;
process.argv=[process.execPath,fileURLToPath(main),lab,'--mini','--semantic','--selection','--reasoning'];
process.env.BANK_CTX=ctx;
process.env.BANK_VARIANT=label;
registerHooks({load(url,context,next){
    if(url!==main)return next(url,context);
    const src=readFileSync(new URL(main),'utf8')
      .replace('miniLMAssets,nanoModel,miniModel}', 'miniLMAssets,nanoModel,miniModel,qwenModel}')
      .replace(/const profile=selection.*?;/,'const profile=qwenModel;')
      .replace(/const model=resolve\(process.argv\[2\].+?;/,'const model='+JSON.stringify(file)+';')
      .replace("'./frontagent-selection.mjs'",JSON.stringify(new URL('web.mjs',import.meta.url).href))
      .replace('...(semantic?[','...(false?[');
    assert(src.includes('const profile=qwenModel;')&&src.includes(JSON.stringify(file)));
    return {format:'module',source:src,shortCircuit:true};
}});
await import(main);
