import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const fields=['fresh','login','list','create','publish','render','total','restart','read','renderAgain','resumeTotal'];
const med=x=>{const v=x.toSorted((a,b)=>a-b);return (v[2]+v[3])/2;};
for(const file of process.argv.slice(2)){
 const rows=readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse);
 const groups=Object.groupBy(rows,r=>r.arm);
 const keys=Object.keys(groups).sort();
 for(const key of keys){
  const r=groups[key];
  assert.deepEqual(r.map(x=>x.round),[1,2,3,4,5,6]);
  for(const x of r){
   x.feature=x.total-x.fresh;
   x.resumedFeature=x.resumeTotal-x.restart;
  }
 }
 console.log(file,keys);
 for(const field of [...fields,'feature','resumedFeature']){
  const values=keys.map(k=>groups[k].map(row=>row[field]));
  const stats=values.map(v=>[med(v),Math.min(...v),Math.max(...v)].map(x=>x.toFixed(1)).join('/'));
  const wins=values.slice(1).map((v,i)=>v.filter((x,j)=>x<values[i][j]).length);
  console.log(field,...stats,wins);
 }
}
