// Run inside the FrontAgent worktree. No change to product files or server model registry.
import {registerHooks} from 'node:module';
import {readFileSync,statSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,dirname} from 'node:path';
const dir=dirname(fileURLToPath(import.meta.url));
const main=pathToFileURL(resolve('scripts/frontagent-context-4k.mjs')).href;
const [file,bank='validation',mode='baseline']=process.argv.slice(2);
const bytes=statSync(file).size;
const models=process.env.WSP_MODELS||resolve(dir,'../frontagent-suite/models');
process.argv=[process.execPath,fileURLToPath(main),models,'--mini','--reasoning','--semantic','--selection','--'+bank];
process.env.WSP_BANK=bank;process.env.WSP_MODE=mode;
registerHooks({load(url,ctx,next){
 if(url!==main)return next(url,ctx);
 let src=readFileSync(new URL(main),'utf8').replace("const model=resolve(process.argv[2],profile===miniModel?'lfm350.gguf':'lfm230.gguf');", 'const model='+JSON.stringify(resolve(file))+';')
 .replace('const profile=selection&&process.argv.includes(\'--mini\')?miniModel:nanoModel;', 'const profile={...miniModel,bytes:'+bytes+'};');
 if (mode!=='baseline')src=src.replace("'./frontagent-selection.mjs'",JSON.stringify(new URL('extra.mjs',import.meta.url).href));
 src=src.replace("...(semantic?[","...(false?[").replace("let browser;","globalThis.gc?.();let browser;");
 if(!src.includes('const profile={...miniModel,bytes:'))throw Error('unexpected runner revision');
 return {format:'module',source:src,shortCircuit:true};
}});
await import(main);
