// Rebuild and verify all frozen inputs. A replay reads only local archives.
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {mkdirSync,existsSync,readFileSync,copyFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const top=resolve(process.argv[2]??'.');
const src=fileURLToPath(new URL('.',import.meta.url));
assert(!existsSync(top),'Supply a new scratch directory');
mkdirSync(top);
const stages={pilot1:'pilot',pilot2:'expanded',pilot3:'candidate',screen:'screen',final:'fourth',verified:'final'};
for(const [folder,phase] of Object.entries(stages)){
    const dir=resolve(top,folder),origin=resolve(src,'results',folder);
    const run=(script,...args)=>execFileSync(process.execPath,['--max-old-space-size=150',resolve(src,script+'.mjs'),...args],
        {env:{...process.env,SOURCE_ROOT:process.cwd(),Q_LAB:dir,TZ:'Asia/Kuwait'},stdio:'inherit',windowsHide:true});
    run('prepare',phase);
    const match=f=>{
        const text=root=>readFileSync(resolve(root,f),'utf8').replaceAll('\r','');
        assert.equal(text(dir),text(origin),f);
    };
    match('frozen.json');
    if(folder==='verified'){
        run('route.test');
        run('policy','--save');
        match('policy.csv');
    }
    if(['screen','final'].includes(folder)||process.argv.includes('--inputs-only'))continue;
    const models=phase==='final'?['nano','mini','vision','qwen']:['nano'];
    for(const model of models){
        const archive=model+'.jsonl.gz';
        copyFileSync(resolve(origin,archive),resolve(dir,archive));
    }
    run('score-run','--save');
    match('results.csv');match('paths.csv');
    if(folder==='verified'){
        run('pairs','--save');match('checks.json');
        run('positions','--save');match('positions.csv');
    }
}
console.log(process.argv.includes('--inputs-only')?'All inputs reconstructed':'Traces, safety gates and tables verified');
