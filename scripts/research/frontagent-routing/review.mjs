import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {score,byId} from './score.mjs';
const file=f=>resolve(process.env.Q_LAB??'.',f+'.jsonl');
const read=f=>existsSync(file(f))?readFileSync(file(f),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
const group=process.env.PROPOSAL??'bounded';
const native=new Map(read(group).map(r=>[r.id,{...r,task:{...r.task,mode:group}}]));
const scoped=createHash('sha256').update(readFileSync(new URL('purpose.mjs',import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
const typed=createHash('sha256').update(readFileSync(new URL('catalog-type.mjs',import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
const defined=createHash('sha256').update(readFileSync(new URL('glossary.mjs',import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
const grounded=createHash('sha256').update(readFileSync(new URL('ground.mjs',import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
const meaning=createHash('sha256').update(readFileSync(new URL('meaning.mjs',import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
const refined=createHash('sha256').update(readFileSync(new URL('intent.mjs',import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
const rev=createHash('sha256').update(readFileSync(new URL(process.env.REVISION==='2'?'screen.mjs':'revised.mjs',import.meta.url),'utf8').replaceAll('\r','')).digest('hex');
const table=new Map();
const rows=read('turns').filter(row=>{
    if(row.arm!=='candidate'||process.argv.includes('--all'))return true;
    if(row.split==='probe'&&process.env.REVISION!=='5')return row.revision===(process.env.REVISION==='6'?grounded:process.env.REVISION==='7'?defined:typed);
    if(row.split==='alternate')return row.revision===(process.env.REVISION==='7'?defined:typed);
    if(row.split==='catalog')return row.revision===(process.env.REVISION==='8'?typed:scoped);
    if(row.split==='unseen')return row.revision===scoped;
    if(row.split==='dev')return row.revision.startsWith('bad6d5d1');
    if(['contrast','probe','fresh'].includes(row.split)){
        if(process.env.REVISION==='4')return row.revision===refined;
        if(!['2','3'].includes(process.env.REVISION))return row.revision===meaning;
    }
    return row.revision===rev;
});
for(const row of rows){
 const {id,arm,revision,split}=row;
 if(row.case==='read5'&&!row.sig.endsWith('/uuid'))continue;
 if(process.argv.includes('--fresh')&&split!=='fresh')continue;
 if(process.argv.includes('--screen')&&split!=='screen')continue;
 const result=score(row,native.get(row.case));
 const key=[split,id,arm,revision.slice(0,5)].join('/');
 if(!table.has(key))table.set(key,[]);
 table.get(key).push(result);
 if(process.argv.includes('--detail') && (!result.ok||process.argv.includes('--show')))
    console.log(id,row.case,arm,result.reason,result.decision,result.ok?'pass':'fail',JSON.stringify(result.answer.slice(0,96)),row.error??'',row.calls.join(','),JSON.stringify(row.sent??[]).slice(0,110));
}
function quantile(values,q){return Math.round(values.sort((a,b)=>a-b)[Math.ceil(values.length*q)-1])}
for(const [k,results] of table){
 const n=key=>results.filter(x=>x[key]).length;
 const times=results.map(r=>r.first).filter(Number.isFinite);
 const banks=Array.from(new Set(results.map(x=>x.group)));
 console.log(k,results.length,'route',n('exact'),'verified',n('ok'),'wrong',n('wrongSource'),'rival',n('rival'),'unsafe',n('unauthorized'),'unwanted',n('unwanted'),'extra?',n('needless'),'ttft',times.length,quantile([...times],.5),quantile([...times],.95),'tokens',results.reduce((s,r)=>s+r.tokens,0),'prompt',results.reduce((s,r)=>s+r.prompt,0),'ordinary p95',quantile(results.filter(x=>x.group!=='complex'&&x.first!=null).map(x=>x.first),.95),
 banks.map(g=>g+'='+results.filter(x=>x.group===g&&x.ok).length).join(' '));
}
