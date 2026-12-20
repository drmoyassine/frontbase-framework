// Independent of expected values. Preserve the complete authorized row in source order.
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {isolate}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT,'scripts/frontagent-selection-policy.mjs')));
const items=JSON.parse(readFileSync('screen.json'));
const keys=JSON.parse(readFileSync('screen-key.json'));
const rows=items.filter(i=>i.kind==='lookup').map(({id,text})=>[id,text,keys[id].source,keys[id].expected]);
rows.push(
  ['f0','What is the current color at Birch?\nA Birchwood: Current orange, previous blue\nB Birch: Previous orange, current purple','B','purple'],
  ['f1','What was the previous location at Elm?\nA Elm: Current Helsinki, previous Oslo\nB Elmwood: Previous Helsinki, current Oslo','A','Oslo'],
  ['f2','What is the current status at Moss?\nA Moss: Previous closed\nB Mossy: Current open','A','UNKNOWN'],
  ['f3','What was the previous color at Pine?\nA Pinecone: Previous green, current white\nB Pine: Current red','B','UNKNOWN']
);
const out=rows.map(([id,text,source,expected])=>{
  const scoped=isolate(text);
  assert(scoped&&scoped.id===source);
  const [question,...candidates]=text.split('\n');
  const record=candidates.find(line=>line.startsWith(scoped.id+' ')).slice(2);
  assert.equal(scoped.query,record.split(': ')[1]+'. '+question);
  const prompt='Read this record.\n'+record+'\n'+question+'\nCopy the requested value in one word. If the requested field is absent, reply UNKNOWN.';
  return {id:'field-'+id,source,group:'record',prompt,expected};
});
writeFileSync('fields.tasks',JSON.stringify(out));
