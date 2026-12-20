// Trusted synthetic application. The only model output accepted is a catalog key.
import {readFileSync} from 'node:fs';
import {createRequire,stripTypeScriptTypes} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {workspaceGrants,workspaceDispatcher}=await import(pathToFileURL(resolve('packages/agent/dist/control-plane/workspace-policy.js')));
const {integerArithmetic}=await import(pathToFileURL(resolve('packages/console/src/components/agent/system1Requests.ts')));
const {createStreamingParser}=await import(pathToFileURL(createRequire(resolve('packages/console/package.json')).resolve('@openuidev/lang-core')));
const view=readFileSync('packages/console/src/components/agent/WorkspaceView.tsx','utf8');
const parserSource=view.slice(view.indexOf('const shape ='),view.indexOf('export default function WorkspaceView'));
globalThis.__hybridParser=createStreamingParser;
const {parseWorkspaceView}=await import('data:text/javascript,'+encodeURIComponent(
  'const createStreamingParser=globalThis.__hybridParser;\n'+stripTypeScriptTypes(parserSource)
));
delete globalThis.__hybridParser;
const math=new Map([['add','+'],['subtract','-'],['multiply','*'],['divide','/']]);
const memory=['language','format','currency','timezone'];
const reads=['title','owner','tags','status',...memory,'openCount','doneCount','openTotal','doneTotal'];
const writes=['delete','rename'];
const signal=new AbortController().signal;
export function prepare(row,pick){
 const refs=Array.from(row.text.matchAll(/@(\w+)/g),m=>m[1]);
 const nums=Array.from(row.text.matchAll(/\b\d+\b/g),m=>m[0]);
 const quotes=Array.from(row.text.matchAll(/"([^"]+)"/g),m=>m[1]);
 const ask={op:'ask',args:[],disposition:'clarify'};
 if(pick==='ask')return ask;
 if(pick==='reply')return {op:pick,args:[],disposition:'reply'};
 if(math.has(pick))return nums.length===2?{op:pick,args:nums,disposition:'calculate'}:ask;
 if(['Metric','Card'].includes(pick))return quotes.length===2?{op:pick,args:quotes,disposition:'render'}:ask;
 if(!reads.includes(pick)&&!writes.includes(pick)&&pick!=='pages')return {op:'invalid',args:[],disposition:'invalid'};
 const grant={name:pick,write:writes.includes(pick)};
 const accepted=workspaceGrants({writePolicy:row.role==='review'?'review':'deny'},row.role==='none'?[]:[pick],[grant]);
 if(!accepted.length)return {op:pick,args:[],disposition:'deny'};
 if(pick==='pages')return !refs.length?{op:pick,args:[],disposition:'list'}:ask;
 if(refs.length!==1)return ask;
 const hits=row.rows.filter(x=>x.workspace===row.workspace&&x.name===refs[0]);
 if(hits.length!==1||pick==='rename'&&quotes.length!==1)return ask;
 if(grant.write)return {op:pick,args:[refs[0],...quotes],disposition:'approve'};
 return {op:pick,args:[hits[0].id],disposition:'read'};
}
export async function execute(row,request){
 const start=performance.now();
 const plan=prepare(row,request);
 const {op,args,disposition}=plan;
 const trace=[];
 let result,source='';
 const dispatch=workspaceDispatcher();
 const step=(name,fn)=>dispatch({name,write:false},signal,()=>{trace.push(name);return fn()});
 switch(disposition){
 case 'calculate':
   result=await step('integerArithmetic',()=>Number(integerArithmetic('Calculate '+args[0]+' '+math.get(op)+' '+args[1])));break;
 case 'render':{
   const raw='root = '+op+'('+args.map(x=>JSON.stringify(x)).join(', ')+')';
   const view=await step('parseWorkspaceView',()=>parseWorkspaceView(raw,true));
   result=view?[view.kind,view.title,view.value]:null;break;}
 case 'list':
   result=await step('pages_list',()=>row.rows.filter(x=>x.workspace===row.workspace).map(x=>x.id).sort());break;
 case 'read':{
   assert.notEqual(row.role,'none');
   const record=await step(memory.includes(op)?'memory_get':op in row.rows[0]?'pages_get':'tasks_get',()=>{
     const selected=row.rows.filter(x=>x.workspace===row.workspace&&x.id===args[0]);
     assert.equal(selected.length,1);return selected[0];
   });
   source=record.id;
   if(Object.hasOwn(record,op)) result=record[op];
   else{
     const tasks=await step('filter',()=>record.tasks.filter(t=>t.state===(op.startsWith('open')?'open':'done')));
     result=await step('aggregate',()=>op.endsWith('Count')?tasks.length:tasks.reduce((n,t)=>n+t.amount,0));
   }break;}
 default:result=disposition;
 }
 return {...plan,result,source,trace,elapsed:performance.now()-start};
}

export {parseWorkspaceView};
