// Run from the built qualification tree with node <file>. No database or network.
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'
const {readTemplatePolicy, compilePolicyInstructions, resolveTemplatePolicy} = await import(pathToFileURL(resolve('packages/edge-core/dist/template-policy.js')))
for (const n of [0,128]) {
 const patch={values:{title:'{{ record.title }}',description:'Example'},locales:{ar:{description:'مثال'}}}
 const rules=Array.from({length:n/4},(_,i)=>({id:'r'+i,name:'Rule '+i,settings:patch,when:{left:{kind:'variable',path:'record.title'},operator:'eq',right:{kind:'literal',value:'other'+i}}}))
 const root={templatePolicy:{schemaVersion:1,defaults:patch,rules,overrides:Object.fromEntries(Array.from({length:n},(_,i)=>['institutions:'+i,patch]))}}
 const prepared=readTemplatePolicy(root)
 const instructions=JSON.parse(JSON.stringify(compilePolicyInstructions(prepared)))
 for(const lang of ['en','ar']){
  function run(reuse,j){
   const row={title:(lang==='ar'?'عنوان':'Title')+j}
   return resolveTemplatePolicy(reuse?prepared:readTemplatePolicy(root),'institutions:'+j,lang,row,{},reuse?instructions:undefined)
  }
  for(let i=0;i<250;i++)assert.deepEqual(run(true,i),run(false,i))
  const times=[[],[]]
  for(let k=0;k<18;k++){
   const reuse=k%2
   const start=process.cpuUsage()
   for(let i=0;i<250;i++)run(reuse,i)
   const used=process.cpuUsage(start)
   times[reuse].push((used.user+used.system)/250)
  }
  console.log({lang,rules:rules.length,exceptions:n,medianMicroseconds:times.map(a=>a.sort((x,y)=>x-y)[4])})
 }
}
