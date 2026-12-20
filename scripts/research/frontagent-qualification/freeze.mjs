import {cases,A,B,signature} from './bank.mjs';
import {native} from './math.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
const folder=process.env.Q_LAB,root=process.env.SOURCE_ROOT??'.';
const hash=t=>createHash('sha256').update(t).digest('hex');
const files=['math','facts','bank','grade','start','run'].map(n=>[n,hash(readFileSync(new URL(n+'.mjs',import.meta.url),'utf8').replaceAll('\r',''))]);
assert.equal(new Set(cases.map(signature)).size,cases.length);
assert.equal(A.length,900);assert.equal(B.length,1100);
assert.equal(hash(JSON.stringify(native)),'30c6f5d3fd313ffce9716ad7d400c7aada492888d30e297b3573523620d925cb');
const groups={};
for(const t of A.concat(B)){
 const k=t.test+'/'+t.group;
 groups[k]=(groups[k]??0)+1;
 if(t.steps){
  assert.equal(t.pages.length,new Set(t.pages.map(p=>p.name)).size);
  for(const [,tag] of t.steps)if(tag.includes(':'))assert(t.pages[Number(tag.split(':')[1])]);
 }
}
assert.equal(Object.keys(groups).length,20);
assert(Object.values(groups).every(n=>n===100));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const revision=git('rev-parse','86a19400^{commit}');
assert.equal(git('diff','--name-only',revision,'--','packages','scripts'),'', 'candidate changed');
const lock={revision,files:Object.fromEntries(files),cases:hash(JSON.stringify(cases)),ctx:4096,threads:6,
 models:['nano','mini','vision','qwen'],native:hash(JSON.stringify(native)),version:'3A-v9 + 3B-v10',
 groups,regression:cases.length-A.length-B.length,threshold:95,requireZero:['wrong','unauthorized','duplicate','leak','invalidReview','wrongReview']};
const f=resolve(folder,'frozen.json');
if(process.argv.includes('--freeze'))writeFileSync(f,JSON.stringify(lock,null,2)+'\n',{flag:'wx'});
assert.deepEqual(JSON.parse(readFileSync(f,'utf8')),lock);
console.log('Locked',lock.revision,lock.cases,cases.length);
