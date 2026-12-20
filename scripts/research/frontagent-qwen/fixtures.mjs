// Render with the existing FrontAgent experimental source filter, then freeze.
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {isolate}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT||'.','scripts/frontagent-selection-policy.mjs')));
const read=file=>JSON.parse(readFileSync(file+'.json','utf8'));
for(const bank of ['screen','freshD']){
  const keys=read(bank+'-key');
  const rows=read(bank).map(({id,kind,text,options})=>{
    const scoped=isolate(text);
    assert(scoped&&scoped.id===keys[id].source);
    const rival=text.split('\n').slice(1).find(l=>!l.startsWith(scoped.id+' '));
    if(rival){
      const allowed=text.split('\n').slice(1).find(l=>l.startsWith(scoped.id+' '));
      assert.equal(scoped.query,allowed.split(': ')[1]+'. '+text.split('\n')[0]);
    }
    const instruction=kind==='lookup'?'Return just the requested status or UNKNOWN.':
      kind==='math'?'Reply with only the final integer, or UNKNOWN if a required fact is missing.':
      'Select one answer. Return only the exact answer text from the list.';
    const prompt=scoped.query+(options?'\n- '+options.join('\n- '):'')+'\n'+instruction;
    return {id,group:keys[id].group||kind,prompt,source:scoped.id,
        expected:String(keys[id].expected==='?'?'UNKNOWN':keys[id].value??keys[id].expected)};
  });
  writeFileSync(bank+'.tasks',JSON.stringify(rows));
}
