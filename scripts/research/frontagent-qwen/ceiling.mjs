// How often could a perfect choice among recorded Mini responses have succeeded?
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const base=resolve(process.env.SOURCE_ROOT,'scripts/research/frontagent-strategies');
const lab=process.cwd();process.chdir(process.env.SOURCE_ROOT);
const {decode,task}=await import(pathToFileURL(resolve(base,'strategies.mjs')));
const {digest}=await import(pathToFileURL(resolve(base,'extra.mjs')));
const items=JSON.parse(readFileSync(resolve(lab,'freshD.json')));
const keys=JSON.parse(readFileSync(resolve(lab,'freshD-key.json')));
for(const [bank,count,want] of [['freshD',4,26],['browserD',2,20]]){
  const rows=readFileSync(resolve(base,bank+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  const groups={};
  for(const item of items){
    const attempts=rows.filter(r=>r.id===item.id);
    assert.equal(attempts.length,count);
    assert.equal(new Set(attempts.map(r=>r.phase)).size,count);
    const success=attempts.map(({pick,phase,hash})=>{
      assert.equal(hash,digest(task(item,phase)));
      const {answer,source}=decode(item,phase,pick);
      assert.equal(source,keys[item.id].source);
      return answer===keys[item.id].expected;
    }).some(Boolean);
    groups[item.kind]=(groups[item.kind]||0)+Number(success);
  }
  const wins=Object.values(groups).reduce((a,b)=>a+b,0);
  console.log(bank,'oracle',wins,JSON.stringify(groups));
  assert.equal(wins,want);
  assert(Math.max(...Object.values(groups))<=4);
}
