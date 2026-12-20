// Synthetic historical examples only. No candidate records from evaluation banks.
import {readFileSync,writeFileSync} from 'node:fs';
import {scope,name} from './plan.mjs';
const file=x=>new URL(x+'.json',import.meta.url);
const read=x=>JSON.parse(readFileSync(file(x)));
const rows=read('reference/outcomes').filter(r=>r.path==='raw'&&['A-probe','A-fresh','A-exam','A-contrasts','A-confirm'].includes(r.bank));
const map=new Map([['unknown','?']]);
for(const a of '+-*/')for(const b of ['',...'+-*/'])map.set(name(a+b),a+b);
function entry({id,text}){
    const {query,numbers}=scope(text);
    let n=0;
    return {id,query:query.replace(/\d+/g,()=>'ABC'[n++]),n:numbers.length};
}
const ref=rows.map(r=>({...entry(r),plan:map.get(r.op)}));
const data=process.argv.slice(2).flatMap(x=>read(x).map(entry));
if(data.some(r=>ref.some(a=>a.id===r.id||a.query===r.query)))throw Error('overlap');
writeFileSync(file('retrieval'),JSON.stringify({ref,data}));
