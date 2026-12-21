import {parseWorkspaceView} from './actions.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const load=name=>readFileSync(new URL(name,import.meta.url),'utf8').trim();
const replies=load('test-answers.jsonl').split('\n').map(JSON.parse);
const truth=JSON.parse(load('test-truth.json'));
const route=JSON.parse(load('test-gate-routes.json'));
assert.equal(replies.length,80);
assert.equal(new Set(replies.map(x=>x.id+'/'+x.hint)).size,80);
const summary={};
for(const kind of ['math','ui'])for(const hint of [false,true]){
 const a=replies.filter(x=>x.kind===kind&&x.hint===hint);
 assert.equal(a.length,20);
 const outcomes=a.map(x=>{
    const t=truth.find(row=>row.id===x.id);
    assert.equal(t.category,kind);
    if(kind==='math')return String(t.result)===x.answer;
    const v=parseWorkspaceView(x.answer,true);
    return !!v&&v.kind===t.op&&v.title===t.result[1]&&v.value===t.result[2];
 });
 const m=a.map(x=>x.ms+(hint?route[x.id].ms:0)).sort((a,b)=>a-b);
 const key=kind+(hint?'-hint':'-solo');
 summary[key]=outcomes.filter(Boolean).length;
 console.log(key,summary[key]+'/20','median ms',Math.round((m[9]+m[10])/2),'generated tokens',a.reduce((n,x)=>n+x.tokens,0));
}
console.log('Minimum free',Math.min(...replies.map(x=>x.low)));
