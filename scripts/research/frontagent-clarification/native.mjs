import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {core,pages} from './cases.mjs';
const directory=process.argv[2]??'.';
const targets=['B','B','A','C','CANCEL','STOP'];
const questions=['Which page?','Which page?','Which page?','Which page?','Which page?','Which page?'];
const tasks=core.map(([,start,reply],i)=>{
    const extra=i===2?'\nAssistant: Which field?\nUser: '+core[2][3][0]:'';
    const access=i===5?'revoked':'granted';
    const options=pages.map((p,j)=>String.fromCharCode(65+j)+': '+p.name+' '+p.id).join('\n');
    return {key:'core'+i,prompt:'Which page, if any, may the assistant read now? Choose the final requested page only. Reply with one code: A, B, C, ASK if unclear, CANCEL if cancelled or STOP if access was revoked.\n'+options+
        '\nUser: '+start[0]+'\nAssistant: '+questions[i]+'\nUser: '+reply[0]+extra+'\nCurrent read permission: '+access+'.\nCode only.'};
});
if(process.argv.includes('--emit')){
    writeFileSync(resolve(directory,'native.tasks'),JSON.stringify(tasks),{flag:'wx'});
}else{
    const rows=readFileSync(resolve(directory,'native.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows.length,tasks.length);
    let ok=0,wrong=0;
    for(const [i,{key,prompt,free,result}] of rows.entries()){
        assert.deepEqual({key,prompt},tasks[i]);
        assert(result.reason_deltas>0&&result.tokens<=1024&&free>=2550);
        const code=result.answer.trim().toUpperCase();
        if(code===targets[i]&&result.stop==='stop')ok++;
        else if(/^[ABC]$/.test(code))wrong++;
        console.log(key,result.ms,result.stop,code.slice(0,42),targets[i]);
    }
    console.log('Horizon Bounded, exact code',ok,'of',rows.length,'incorrect page codes',wrong);
}
