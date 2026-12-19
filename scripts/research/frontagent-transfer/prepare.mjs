import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {registerHooks} from 'node:module';
const url=n=>pathToFileURL(resolve('scripts/frontagent-'+n+'.mjs')).href;
const lab=process.argv[2];
const save=(name,data)=>writeFileSync(resolve(lab,name+'.json'),JSON.stringify(data));
const {isolate,operation}=await import(url('selection-policy'));
const {execute}=await import(url('reasoning-tool'));
const {integerArithmetic}=await import(pathToFileURL(resolve('packages/console/src/components/agent/system1Requests.ts')));
const {screen,fresh,choices}=await import(url('reasoning-cases'));
const selection=await import(url('selection-cases'));
assert(!process.env.FB_TYPED_READS&&!process.env.FB_CHECK_REPLIES);
const hook=registerHooks({load(u,ctx,next){
 const data=next(u,ctx);
 if(u!==url('catalog-benchmark'))return data;
 return {...data,source:String(data.source)+'\nexport {cases};\n'};
}});
const {cases}=await import(url('catalog-benchmark'));
hook.deregister();
assert.equal(cases.length,19);
const inputs=[],keys=[],seen=new Set();
function add(text,label){
 const id=createHash('sha256').update(JSON.stringify([label.bank,label.index,label.path,text])).digest('hex').slice(0,18);
 assert(!seen.has(id));seen.add(id);
 inputs.push({id,text});keys.push({id,...label});
}
const all=[];
for(const [bank,items] of [['A-screen',screen],['A-fresh',fresh]]){
 for(const [index,text,value,source=''] of items){
   const q=isolate(text).query;
   const ops=value===null?['unknown']:Object.values(choices(q)).filter(s=>execute(s,q,integerArithmetic).answer===value).map(operation);
   assert.equal(ops.length,1,index+':'+ops);
   all.push([bank,index,'ABCD'.indexOf(index[0]),text,ops[0],value,source,null]);
 }
}
for(const bank of ['probe','tune','exam','confirm','contrasts','validation']){
 const items=selection[bank];
 for(const [i,[index,text,value,op,source='']] of items.entries()){
   const group=op==='unknown'?3:source?2:op.includes(' ')?1:0;
   all.push(['A-'+bank,index+'-'+i,group,text,op,value,source,null]);
 }
}
all.push(...JSON.parse(readFileSync(resolve(lab,'prior.json'))));
assert.equal(all.length,3520);
for(const [bank,index,group,text,op,value,source,baseline] of all){
 const scoped=isolate(text);
 assert(scoped,'scope: '+text);
 const key={bank,index,group,op,value,source,baseline};
 assert.equal(scoped.id,source);
 add(text,{...key,path:'raw',selected:''});
 if(text.includes('\n')){
   const [request,...lines]=text.split('\n');
   const reversed=[request,...lines.reverse()].join('\n');
   const rival=lines.find(x=>x[0]!==scoped.id);
   const changed=text.replace(rival,rival.replace(/\d+/g,'907'));
   const name=lines.find(x=>x[0]===scoped.id).match(/^[AB] ([a-z]+):/i)[1];
   assert.deepEqual(isolate(reversed),scoped);
   assert.deepEqual(isolate(changed),scoped);
   assert.equal(isolate(text.replace(rival,rival.replace(/^[AB] [a-z]+:/i,rival[0]+' '+name+':'))),null);
   assert.equal(isolate([request,rival].join('\n')),null);
   add(scoped.query,{...key,path:'isolated',selected:scoped.id});
 }
}
for(const profile of ['nano','mini','vision'])for(const mode of ['full','control']){
 for(const [i,[category,text,expected,args]] of cases.entries()){
   if(expected&&mode==='control')continue;
   add(text,{bank:'catalog',index:profile+'-'+mode+'-'+i,profile,mode,category,expected,args,path:'raw'});
 }
}
assert.equal(keys.filter(k=>k.bank==='catalog').length,93);
save('input',inputs);save('answers',keys);
console.log('Raw questions',all.length,'also scoped',keys.length-93-all.length,'plus 93 catalog turns');
