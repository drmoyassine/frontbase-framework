// Only restore the subject of the single isolated source. Never reveal a competing row.
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {isolate}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT,'scripts/frontagent-selection-policy.mjs')));
const screen=JSON.parse(readFileSync('screen.json'));
const tasks=JSON.parse(readFileSync('screen.tasks'));
export function selected(text,original){
  const scoped=isolate(text);
  assert(scoped && scoped.id===original.source && original.prompt.startsWith(scoped.query));
  if(!scoped.id)return original;
  const [question,...rows]=text.split('\n');
  const matches=rows.filter(r=>r.startsWith(scoped.id+' '));
  assert.equal(matches.length,1);
  const [name,fields]=matches[0].slice(2).split(': ');
  assert(name && fields);
  assert.equal(scoped.query,fields+'. '+question);
  return {...original,prompt:name+': '+original.prompt};
}
const data=screen.map((r,i)=>{
  assert.equal(tasks[i].id,r.id);
  return selected(r.text,tasks[i]);
});
writeFileSync('named.tasks',JSON.stringify(data));
